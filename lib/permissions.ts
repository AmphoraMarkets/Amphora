import { maxUint256, type Address } from "viem";
import { evm } from "./onchain";
import { AAVE_GUARD, AAVE_MARKETS, COLLATERAL_TOKENS, BORROW_TOKENS, PORTFOLIO_TOKENS, erc20Abi, reserveTokensAbi } from "./aave";
import { YIELD_TO_HYPE } from "./yieldToHypeAbi";
import { AUTO_REFI, AUTO_YIELD, MIGRATOR, MORPHO, MORPHO_SWAP, PROTECTOR, RATE_ORDER, REFINANCER, STOPS, delegationAbi, morphoAbi } from "./morpho";
import { FELIX, FELIX_GUARD, managersAbi } from "./felix";
import { readFelixGuards } from "./felixGuard";

/**
 * Every standing permission a wallet has given to Amphora's contracts (and the swap router the app uses), read on-chain,
 * each with the exact call that takes it back.
 */
export type Revoke = { address: Address; fn: "setAuthorization" | "approve" | "approveDelegation" | "setAddManager" | "setRemoveManager"; args: (string | boolean)[] };
export type Grant = { id: string; kind: "Morpho authorization" | "Token approval" | "Credit delegation" | "Felix manager"; spender: Address; spenderName: string; what: string; amount?: string; revoke: Revoke[] };

const KYBER: Address = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
export function spenders(): { address: Address; name: string }[] {
  const pre = process.env.PRE_LIQUIDATOR as Address | undefined;
  const all: [string | undefined, string][] = [
    [PROTECTOR, "Auto-protect (Morpho)"], [STOPS, "Stop orders (Morpho)"], [REFINANCER, "Auto-refinance (Morpho)"], [MORPHO_SWAP, "Collateral / debt swap (Morpho)"],
    [MIGRATOR, "Loan mover"], [AUTO_REFI, "Auto-refinance across lenders"], [AUTO_YIELD, "Auto-yield"], [YIELD_TO_HYPE, "Interest to HYPE"], [RATE_ORDER, "Rate orders"],
    [AAVE_GUARD, "HyperLend / HypurrFi guard"], [FELIX_GUARD, "Felix guard"], [pre, "Soft liquidation"], [KYBER, "KyberSwap router"]
  ];
  const seen = new Set<string>();
  return all.filter(([a]) => a && /^0x[0-9a-fA-F]{40}$/.test(a) && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase())).map(([a, name]) => ({ address: a as Address, name }));
}
const fmt = (v: bigint, d: number) => (v >= maxUint256 / 2n ? "unlimited" : (Number(v) / 10 ** d).toLocaleString("en-US", { maximumFractionDigits: 4 }));

export async function permissionsOf(user: Address): Promise<Grant[]> {
  const sp = spenders();
  const out: Grant[] = [];
  const amph = sp.filter((s) => s.address !== KYBER);
  // Morpho authorizations.
  const auth = await evm.multicall({ allowFailure: true, contracts: amph.map((s) => ({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [user, s.address] }) as const) });
  auth.forEach((r, i) => { if (r.status === "success" && r.result) out.push({ id: `morpho:${amph[i].address}`, kind: "Morpho authorization", spender: amph[i].address, spenderName: amph[i].name, what: "Can manage your Morpho positions", revoke: [{ address: MORPHO, fn: "setAuthorization", args: [amph[i].address, false] }] }); });
  // Lender tokens: aTokens and variable debt tokens on HyperLend / HypurrFi.
  const assets = [...Object.values(COLLATERAL_TOKENS), ...Object.values(BORROW_TOKENS)];
  const mk = Object.values(AAVE_MARKETS);
  const toks = await evm.multicall({ allowFailure: true, contracts: mk.flatMap((m) => assets.map((a) => ({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [a.address] }) as const)) });
  const lenderToks: { token: Address; debt: boolean; label: string; decimals: number }[] = [];
  toks.forEach((r, i) => {
    if (r.status !== "success") return;
    const m = mk[Math.floor(i / assets.length)], a = assets[i % assets.length];
    const [aT, , vD] = r.result as readonly [Address, Address, Address];
    if (aT && !/^0x0+$/.test(aT)) lenderToks.push({ token: aT, debt: false, label: `${a.symbol} deposit on ${m.name}`, decimals: a.decimals });
    if (vD && !/^0x0+$/.test(vD)) lenderToks.push({ token: vD, debt: true, label: `${a.symbol} borrowing on ${m.name}`, decimals: a.decimals });
  });
  const plain = PORTFOLIO_TOKENS.map((t) => ({ token: t.address, debt: false, label: t.symbol, decimals: t.decimals }));
  const all = [...lenderToks, ...plain];
  const pairs = all.flatMap((t) => sp.filter((s) => !(t.debt && s.address === KYBER)).map((s) => ({ t, s })));
  const res = await evm.multicall({ allowFailure: true, contracts: pairs.map(({ t, s }) => ({ address: t.token, abi: t.debt ? delegationAbi : erc20Abi, functionName: t.debt ? "borrowAllowance" : "allowance", args: [user, s.address] }) as const) as never[] });
  res.forEach((r, i) => {
    if (r.status !== "success" || !(r.result as bigint)) return;
    const { t, s } = pairs[i], v = r.result as bigint;
    out.push(t.debt
      ? { id: `deleg:${t.token}:${s.address}`, kind: "Credit delegation", spender: s.address, spenderName: s.name, what: `Can borrow ${t.label.replace(" borrowing on ", " on ")} in your name`, amount: fmt(v, t.decimals), revoke: [{ address: t.token, fn: "approveDelegation", args: [s.address, "0"] }] }
      : { id: `appr:${t.token}:${s.address}`, kind: "Token approval", spender: s.address, spenderName: s.name, what: `Can move your ${t.label}`, amount: fmt(v, t.decimals), revoke: [{ address: t.token, fn: "approve", args: [s.address, "0"] }] });
  });
  // Felix: troves registered with the guard where it still holds a manager role.
  if (FELIX_GUARD) {
    const mine = (await readFelixGuards()).filter((x) => x.owner.toLowerCase() === user.toLowerCase());
    for (const x of mine) {
      const bo = FELIX.branches[x.branch].bo;
      const [add, rem] = await Promise.all([
        evm.readContract({ address: bo, abi: managersAbi, functionName: "addManagerOf", args: [BigInt(x.troveId)] }).catch(() => null),
        evm.readContract({ address: bo, abi: managersAbi, functionName: "removeManagerReceiverOf", args: [BigInt(x.troveId)] }).catch(() => null)
      ]);
      const g = FELIX_GUARD.toLowerCase();
      const revoke: Revoke[] = [];
      if (add && (add as string).toLowerCase() === g) revoke.push({ address: bo, fn: "setAddManager", args: [x.troveId, "0x0000000000000000000000000000000000000000"] });
      if (rem && (rem as readonly [string, string])[0].toLowerCase() === g) revoke.push({ address: bo, fn: "setRemoveManager", args: [x.troveId, "0x0000000000000000000000000000000000000000"] });
      if (revoke.length) out.push({ id: `felix:${x.branch}:${x.troveId}`, kind: "Felix manager", spender: FELIX_GUARD as Address, spenderName: "Felix guard", what: `Can repay or close your Felix ${x.branch} trove`, revoke });
    }
  }
  return out;
}
