"use client";
import { GradeBadge, useGrades } from "./GradeBadge";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, useBalance, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, parseUnits } from "viem";
import { AAVE_MARKETS, erc20Abi, poolAbi, wethAbi, type LenderPosition } from "@/lib/aave";
import { BUSY_BELOW, LEND_ASSETS, type LendAsset, type LendOffer } from "@/lib/lend";
import { vaultAbi, type VaultPosition } from "@/lib/morpho";
import { RotateBanner, VaultWithdraw } from "./LendRotate";
import { hyperEvm } from "@/lib/chains";
import { pct, usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";
const RateHistory = dynamic(() => import("./RateHistory"), { ssr: false });

const ASSETS = Object.keys(LEND_ASSETS) as LendAsset[];
const POS_SYMBOL: Record<LendAsset, string> = { USDC: "USDC", USDT0: "USD₮0", HYPE: "HYPE", kHYPE: "kHYPE", BTC: "BTC", ETH: "ETH" };

function SupplySheet({ asset, offer, onClose }: { asset: LendAsset; offer: LendOffer; onClose: () => void }) {
  const a = LEND_ASSETS[asset];
  const isVault = offer.kind === "vault" && !!offer.vault;
  const m = isVault ? { name: offer.name, pool: offer.vault! } : AAVE_MARKETS[offer.lenderId];
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "lend");
  const [amount, setAmount] = useState("");
  const native = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address && a.native } });
  const erc = useQuery({ queryKey: ["bal", a.address, address, tx.done], enabled: !!address && !!client, queryFn: () => client!.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address!] }) });
  const have = Number(formatUnits(erc.data ?? 0n, a.decimals)) + (a.native ? Number(formatUnits(native.data?.value ?? 0n, 18)) : 0);
  const qty = Number(amount) || 0;
  // Vault caps: compare in USD when the asset is a dollar; for HYPE, the room check is left to the pre-sign simulation.
  const overRoom = offer.roomUsd != null && asset.startsWith("USD") && qty > offer.roomUsd;
  const blocked = qty <= 0 ? "Enter an amount" : qty > have - (a.native ? 0.02 : 0) ? `Not enough ${asset} on HyperEVM` : overRoom ? `Only ${usd(offer.roomUsd!, true)} of room left` : null;

  async function go() {
    if (!address) return;
    const wei = parseUnits(qty.toFixed(Math.min(a.decimals, 8)), a.decimals);
    await tx.run([...(a.native ? [{ key: "wrap", label: "Wrap HYPE" }] : []), { key: "approve", label: `Approve ${asset}` }, { key: "supply", label: `Supply ${qty} ${asset} to ${m.name}` }], async ({ send, skip, client }) => {
      if (a.native) {
        const w = await client.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        if (w >= wei) skip("wrap"); else await send("wrap", { address: a.address, abi: wethAbi, functionName: "deposit", value: wei - w });
      }
      const al = await client.readContract({ address: a.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
      if (al >= wei) skip("approve"); else await send("approve", { address: a.address, abi: erc20Abi, functionName: "approve", args: [m.pool, wei] });
      if (isVault) await send("supply", { address: m.pool, abi: vaultAbi, functionName: "deposit", args: [wei, address] });
      else await send("supply", { address: m.pool, abi: poolAbi, functionName: "supply", args: [a.address, wei, address, 0] });
    }, undefined, { batch: true });
  }

  return (
    <Sheet title={`Lend ${asset} on ${m.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", background: "var(--ok-bg)", borderRadius: 14, padding: "10px 12px" }}><span>Supply APY now</span><b className="num" style={{ color: "var(--ok-fg)" }}>{pct(offer.apy / 100, 2)}</b></div>
          <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
            <label htmlFor="lnd" style={{ position: "absolute", left: -9999 }}>Amount</label>
            <input id="lnd" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
            <button onClick={() => setAmount(Math.max(0, have - (a.native ? 0.05 : 0)).toFixed(Math.min(a.decimals, 6)))} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button>
            <span style={{ fontWeight: 600 }}>{asset}</span>
          </div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
            <span>Wallet {have.toLocaleString(undefined, { maximumFractionDigits: 6 })} {asset}</span>
            {qty > 0 && <span>≈ {(qty * offer.apy / 100).toLocaleString(undefined, { maximumFractionDigits: 4 })} {asset}/yr</span>}
          </div>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Supplied. It earns from now on; {isVault ? "withdraw any time from Earn" : "withdraw any time from the Dashboard"}.</Notice>}
      {!isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? "Supply"}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>{isVault
        ? <>Your deposit goes from your wallet straight to the {m.name} vault on Morpho. Its curator spreads it across Morpho lending markets; the APY is net of the vault fee and moves with demand. Withdrawals depend on available liquidity.</>
        : <>Your deposit goes from your wallet straight to {m.name} on HyperEVM. Rates move with utilization. Supplied assets can be lent out, so withdrawals depend on available liquidity.</>}</p>
    </Sheet>
  );
}

/** Lend an asset at the best open supply rate across HyperLend, HypurrFi and curated Morpho vaults, from the wallet. */
export default function LendPanel() {
  const { address } = useAccount();
  const [asset, setAsset] = useState<LendAsset>("USDC");
  useEffect(() => { const a = new URLSearchParams(window.location.search).get("asset"); if (a && a in LEND_ASSETS) setAsset(a as LendAsset); }, []);
  const [pick, setPick] = useState<LendOffer | null>(null);
  const q = useQuery({ queryKey: ["lend", asset], queryFn: async () => (await (await fetch(`/api/lend?asset=${asset}`)).json()) as { offers: LendOffer[] }, staleTime: 120_000 });
  const [out, setOut] = useState<VaultPosition | null>(null);
  const pos = useQuery({ queryKey: ["loans", address], enabled: !!address, queryFn: async () => (await (await fetch(`/api/lenders?user=${address}`)).json()) as { positions: LenderPosition[] } });
  const vpos = useQuery({ queryKey: ["vaultpos", address], enabled: !!address, queryFn: async () => ((await (await fetch(`/api/morpho?user=${address}`)).json()) as { vaults?: VaultPosition[] }).vaults ?? [] });
  const a = LEND_ASSETS[asset];
  const mine = (pos.data?.positions ?? []).flatMap((p) => p.supplied.filter((s) => s.symbol === POS_SYMBOL[asset]).map((s) => ({ lender: p.name, lenderId: p.id, amount: s.amount, free: p.debtUsd < 0.01 })));
  const myVaults = (vpos.data ?? []).filter((v) => v.vault.asset.address.toLowerCase() === a.address.toLowerCase());
  const offers = (q.data?.offers ?? []).slice().sort((x, y) => Number(y.open) - Number(x.open) || y.apy - x.apy);
  const grades = useGrades();
  const gradeOf = (o: LendOffer) => grades.data?.[o.vault ? `vault:${o.vault.toLowerCase()}` : o.lenderId];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="label">Lend from your wallet</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {ASSETS.map((a) => <button key={a} onClick={() => setAsset(a)} aria-pressed={asset === a} style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: asset === a ? "var(--navy)" : "var(--surface)", color: asset === a ? "var(--on-navy)" : "var(--ink)", boxShadow: asset === a ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{a}</button>)}
      </div>
      {q.isLoading && <div className="shim" style={{ height: 80, borderRadius: 18 }} />}
      {offers.map((o, i) => (
        <div key={o.vault ?? o.lenderId} className="card rise" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12, opacity: o.open ? 1 : 0.6, ...(i === 0 && o.open ? { boxShadow: "inset 0 0 0 2px var(--aqua), 0 10px 24px rgba(34,179,154,0.12)" } : {}) }}>
          <Logo name={o.logo ?? o.name} size={36} />
          <div style={{ flexGrow: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 16, fontWeight: 600 }}>{o.name}<GradeBadge g={gradeOf(o)} />{i === 0 && o.open && <span className="pill pill-deep">Best</span>}{!o.open && <span className="pill pill-none">{o.kind === "vault" ? "Full" : "Closed"}</span>}{o.open && o.liquidShare != null && o.liquidShare < BUSY_BELOW && <span className="pill pill-thin" title="Most of the money here is lent out: withdrawals may have to wait until borrowers repay.">Busy</span>}</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{o.open ? <>{o.kind === "vault" ? "Morpho vault · " : ""}{usd(o.tvlUsd, true)} supplied{o.roomUsd != null && o.roomUsd < 1_000_000 ? ` · room ${usd(o.roomUsd, true)}` : ""}{o.liquidShare != null ? ` · ${o.liquidShare < 0.995 ? `${Math.round(o.liquidShare * 100)}%` : "all"} withdrawable now` : ""}{o.vault && <> · <Link prefetch={false} href={`/vaults/${o.vault}`} style={{ color: "var(--aqua-deep)", fontWeight: 600 }}>X-ray</Link></>}</> : `Not accepting deposits: ${o.reason}`}</div>
          </div>
          <div className="num" style={{ fontSize: 18, fontWeight: 600, color: "var(--aqua-deep)" }}>{pct(o.apy / 100, 2)}</div>
          {o.open && <button onClick={() => setPick(o)} className={i === 0 ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 44, padding: "0 16px", fontSize: 14 }}>Lend</button>}
        </div>
      ))}
      {offers.length > 0 && <RateHistory supply={asset} live={offers.filter((o) => o.open).slice(0, 5).map((o) => ({ id: o.vault ?? o.lenderId, name: o.name, apy: o.apy }))} />}
      {address && <RotateBanner asset={asset} offers={offers} pools={mine} vaults={myVaults} onDone={() => { pos.refetch(); vpos.refetch(); }} />}
      {myVaults.map((v) => (
        <div key={v.vault.address} className="card" style={{ padding: 12, display: "flex", alignItems: "center", gap: 10 }}>
          <Logo name={/felix/i.test(v.vault.name) ? "Felix" : "Morpho"} size={30} />
          <div style={{ flexGrow: 1, fontSize: 13 }}><b>{v.assets.toLocaleString(undefined, { maximumFractionDigits: 4 })} {asset}</b> in {v.vault.name}<div style={{ fontSize: 12, color: "var(--muted)" }}>earning {pct(v.vault.apy / 100, 2)}</div></div>
          <button onClick={() => setOut(v)} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>Withdraw</button>
        </div>
      ))}
      {out && <VaultWithdraw pos={out} asset={asset} onClose={() => setOut(null)} onDone={() => vpos.refetch()} />}
      {mine.length > 0 && <div style={{ fontSize: 13, color: "var(--ink-2)" }}>You supply {mine.map((m) => `${m.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${asset} on ${m.lender}`).join(" and ")}. <Link prefetch={false} href="/app" style={{ color: "var(--aqua-deep)", fontWeight: 600 }}>Withdraw on the Dashboard</Link></div>}
      {pick && <SupplySheet asset={asset} offer={pick} onClose={() => setPick(null)} />}
    </div>
  );
}
