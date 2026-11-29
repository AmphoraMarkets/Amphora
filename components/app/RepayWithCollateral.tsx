"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { formatUnits, parseUnits, type Address, type PublicClient } from "viem";
import { AAVE_MARKETS, dataProviderAbi, erc20Abi, poolAbi, priceOf, userReserveAbi, type LenderPosition } from "@/lib/aave";
import { MORPHO, morphoAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { swapTx } from "./kyber";

const MAX_ROUNDS = 6;
const KEEP_HF = 1.1; // a round's withdrawal never takes health below this before its repay lands
const FEE_PAD = 1.012; // swap fee + 0.5% slippage headroom when sizing collateral for a repay

type Tok = { address: Address; symbol: string; decimals: number };
/** One loan, seen the same way whether it lives on an Aave-style pool or a Morpho market. */
type Adapter = {
  title: string;
  colls: (Tok & { amount: number; price: number })[];
  debts: (Tok & { amount: number })[];
  /** How many units of `coll` can leave right now while health stays ≥ KEEP_HF. */
  room: (client: PublicClient, user: Address, coll: Tok & { price: number }) => Promise<bigint>;
  /** Current debt in token units (wei). */
  debtOf: (client: PublicClient, user: Address, debt: Tok) => Promise<bigint>;
  withdraw: (coll: Tok, wei: bigint, user: Address) => Record<string, unknown>;
  spender: Address;
  repay: (debt: Tok, wei: bigint, user: Address, full: boolean, client: PublicClient) => Promise<Record<string, unknown>>;
};

export function aaveAdapter(p: LenderPosition, mids: Record<string, number>): Adapter {
  const m = AAVE_MARKETS[p.id];
  return {
    title: m.name,
    colls: p.supplied.filter((s) => s.collateral && !/USD/.test(s.symbol)).map((s) => ({ ...s, price: priceOf(s.symbol, mids) })),
    debts: p.borrowed,
    spender: m.pool,
    async room(client, user, coll) {
      const [acct, cfg] = await Promise.all([
        client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [user] }),
        client.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [coll.address] })
      ]);
      const collUsd = Number(acct[0]) / 1e8, debtUsd = Number(acct[1]) / 1e8, lt = Number(acct[3]) / 1e4, ltC = Number(cfg[2]) / 1e4;
      const usd = Math.max(0, (collUsd * lt - debtUsd * KEEP_HF) / ltC) * 0.95;
      return parseUnits((usd / coll.price).toFixed(Math.min(8, coll.decimals)), coll.decimals);
    },
    async debtOf(client, user, debt) {
      const r = await client.readContract({ address: m.dataProvider, abi: userReserveAbi, functionName: "getUserReserveData", args: [debt.address, user] });
      return r[2];
    },
    withdraw: (coll, wei, user) => ({ address: m.pool, abi: poolAbi, functionName: "withdraw", args: [coll.address, wei, user] }),
    // Aave caps a repay at the debt, so sending what the swap returned is safe; leftovers stay in the wallet.
    repay: async (debt, wei, user) => ({ address: m.pool, abi: poolAbi, functionName: "repay", args: [debt.address, wei, 2n, user] })
  };
}

export function morphoAdapter(l: MorphoPosition): Adapter {
  const mk = l.market, params = toParams(mk.params);
  const px = l.collateral > 0 ? l.collateralUsd / l.collateral : mk.collateral.priceUsd;
  return {
    title: `Morpho ${mk.collateral.symbol}/${mk.loan.symbol}`,
    colls: [{ address: mk.collateral.address, symbol: mk.collateral.symbol, decimals: mk.collateral.decimals, amount: l.collateral, price: px }],
    debts: [{ address: mk.loan.address, symbol: mk.loan.symbol, decimals: mk.loan.decimals, amount: l.debt }],
    spender: MORPHO,
    async room(client, user, coll) {
      const pos = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [mk.id as `0x${string}`, user] });
      const collNow = Number(formatUnits(pos[2], coll.decimals));
      const debtNow = l.debt * (l.borrowShares === "0" ? 0 : Number(pos[1]) / Number(l.borrowShares));
      const keep = debtNow > 0 ? (debtNow * mk.loan.priceUsd * KEEP_HF) / (px * mk.lltv) : 0;
      const units = Math.max(0, collNow - keep) * 0.95;
      return parseUnits(units.toFixed(Math.min(8, coll.decimals)), coll.decimals);
    },
    async debtOf(client, user) {
      const pos = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [mk.id as `0x${string}`, user] });
      const debt = l.borrowShares === "0" ? 0 : l.debt * (Number(pos[1]) / Number(l.borrowShares));
      return parseUnits((debt * 1.0001).toFixed(mk.loan.decimals), mk.loan.decimals);
    },
    withdraw: (_c, wei, user) => ({ address: MORPHO, abi: morphoAbi, functionName: "withdrawCollateral", args: [params, wei, user, user] }),
    // Full repay goes by shares so no dust debt is left behind.
    repay: async (_d, wei, user, full, client) => {
      if (!full) return { address: MORPHO, abi: morphoAbi, functionName: "repay", args: [params, wei, 0n, user, "0x"] };
      const pos = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [mk.id as `0x${string}`, user] });
      return { address: MORPHO, abi: morphoAbi, functionName: "repay", args: [params, 0n, pos[1], user, "0x"] };
    }
  };
}

/**
 * Pay a loan down with its own collateral, no stablecoins needed: withdraw a health-safe slice, swap it to the
 * debt token through KyberSwap, repay, and repeat. Works on HyperLend, HypurrFi and Morpho.
 */
export default function RepayWithCollateral({ adapter: a, initialAmount, onClose, onDone }: { adapter: Adapter; initialAmount?: number; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const [ci, setCi] = useState(0);
  const [di, setDi] = useState(0);
  const coll = a.colls[ci], debt = a.debts[di];
  const [amount, setAmount] = useState(initialAmount ? (Math.ceil(initialAmount * 100) / 100).toString() : "");
  const qty = Number(amount) || 0;
  const full = !!debt && qty >= debt.amount * 0.9999;
  const needColl = coll && debt ? (qty * FEE_PAD) / coll.price : 0;
  const blocked = !coll || !debt ? "Nothing to repay with" : qty <= 0 ? "Enter an amount" : qty > debt.amount * 1.0001 ? "More than you owe" : needColl > coll.amount ? `Needs ~${needColl.toFixed(4)} ${coll.symbol}, more than your collateral` : null;

  const plan = useMemo(() => Array.from({ length: MAX_ROUNDS }, (_, i) => [
    { key: `w${i}`, label: `Round ${i + 1}: withdraw ${coll?.symbol ?? ""}` },
    { key: `a${i}`, label: `Round ${i + 1}: approve swap` },
    { key: `s${i}`, label: `Round ${i + 1}: swap to ${debt?.symbol ?? ""}` },
    { key: `ra${i}`, label: `Round ${i + 1}: approve ${debt?.symbol ?? ""}` },
    { key: `r${i}`, label: `Round ${i + 1}: repay ${debt?.symbol ?? ""}` }
  ]).flat(), [coll, debt]);

  async function go() {
    if (!address || !coll || !debt) return;
    const ok = await tx.run(plan, async ({ client, send, sendRaw, skip }) => {
      let left = parseUnits(qty.toFixed(Math.min(6, debt.decimals)), debt.decimals); // debt still to clear in this run
      for (let i = 0; i < MAX_ROUNDS; i++) {
        if (left <= 0n) { for (const k of ["w", "a", "s", "ra", "r"]) skip(`${k}${i}`); continue; }
        const owed = await a.debtOf(client, address, debt);
        if (owed === 0n) { left = 0n; for (const k of ["w", "a", "s", "ra", "r"]) skip(`${k}${i}`); continue; }
        if (full || left > owed) left = owed;
        const room = await a.room(client, address, coll);
        const wantUnits = (Number(formatUnits(left, debt.decimals)) * FEE_PAD) / coll.price;
        const want = parseUnits(wantUnits.toFixed(Math.min(8, coll.decimals)), coll.decimals);
        const slice = want < room ? want : room;
        if (slice <= 0n) throw new Error(`Health is too low to free collateral safely. Repay a little from your wallet first; what was repaid so far stays repaid.`);
        const b0 = await client.readContract({ address: coll.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await send(`w${i}`, a.withdraw(coll, slice, address));
        const got = (await client.readContract({ address: coll.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - b0;
        const sw = await swapTx(coll.address, debt.address, got, address);
        const al = await client.readContract({ address: coll.address, abi: erc20Abi, functionName: "allowance", args: [address, sw.to] });
        if (al >= got) skip(`a${i}`); else await send(`a${i}`, { address: coll.address, abi: erc20Abi, functionName: "approve", args: [sw.to, got] });
        const d0 = await client.readContract({ address: debt.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await sendRaw(`s${i}`, { to: sw.to, data: sw.data, value: BigInt(sw.value || "0") });
        const out = (await client.readContract({ address: debt.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - d0;
        const owedNow = await a.debtOf(client, address, debt);
        const clears = out >= owedNow;
        const pay = clears ? out : out < left ? out : left;
        const al2 = await client.readContract({ address: debt.address, abi: erc20Abi, functionName: "allowance", args: [address, a.spender] });
        if (al2 >= pay) skip(`ra${i}`); else await send(`ra${i}`, { address: debt.address, abi: erc20Abi, functionName: "approve", args: [a.spender, pay] });
        await send(`r${i}`, await a.repay(debt, pay, address, clears, client as PublicClient));
        left = clears ? 0n : left - pay;
      }
      if (left > 0n) throw new Error(`Repaid part of it; about ${Number(formatUnits(left, debt.decimals)).toFixed(2)} ${debt.symbol} is left. Run it again to continue.`);
    }, () => qty);
    if (ok) onDone();
  }

  const sel: React.CSSProperties = { minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 10px", fontSize: 15, background: "var(--surface)", color: "var(--ink)", flexGrow: 1 };
  return (
    <Sheet title={`Repay with collateral · ${a.title}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <select aria-label="Pay with" value={ci} onChange={(e) => setCi(Number(e.target.value))} style={sel}>{a.colls.map((c, i) => <option key={c.address} value={i}>{c.symbol}</option>)}</select>
            <span aria-hidden>→</span>
            <select aria-label="Repay" value={di} onChange={(e) => { setDi(Number(e.target.value)); setAmount(""); }} style={sel}>{a.debts.map((d, i) => <option key={d.address} value={i}>{d.symbol}</option>)}</select>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
            <span>Owed {debt ? debt.amount.toLocaleString(undefined, { maximumFractionDigits: 2 }) : 0} {debt?.symbol}</span>
            <button onClick={() => debt && setAmount(String(debt.amount))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", minHeight: 32 }}>All</button>
          </div>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" aria-label="Amount to repay"
            className="num" style={{ width: "100%", minHeight: 52, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
          {coll && qty > 0 && <div className="num" style={{ fontSize: 13, color: "var(--ink-2)" }}>Uses about {needColl.toLocaleString(undefined, { maximumFractionDigits: 4 })} {coll.symbol} of {coll.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })}</div>}
          <Notice tone="warn">No stablecoins needed. Each round withdraws a slice that keeps health above {KEEP_HF}, swaps it on KyberSwap (fees and 0.5% slippage) and repays at once. Large repays can take up to {MAX_ROUNDS} rounds of signatures.</Notice>
        </>
      )}
      <StepList steps={tx.steps.filter((s) => s.state !== "skip" || !/^Round [2-9]/.test(s.label))} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Repaid with collateral. Any extra from the swap is in your wallet.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : full ? "Repay all with collateral" : "Repay with collateral")}</button>
      )}
    </Sheet>
  );
}
