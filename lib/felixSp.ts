import { parseAbi, type Address, type PublicClient } from "viem";
import { evm } from "./onchain";
import { FELIX, felixPrice, type FelixBranch } from "./felix";

/**
 * Felix Stability Pools (Liquity V2): feUSD deposited per branch absorbs that branch's liquidations, earning 75% of
 * the branch's borrow interest (paid in feUSD) plus the liquidated collateral, bought at a discount.
 * APY here is the interest part: average branch rate × branch debt × 75% ÷ pool deposits.
 */
export const SP: Record<FelixBranch, Address> = {
  HYPE: "0x576c9c501473e01aE23748de28415a74425eFD6b",
  BTC: "0xabF0369530205aE56dD4C49629474C65d1168924",
  kHYPE: "0x56a346E0730cb209A93964C41CD36098030779ab"
};
export const spAbi = parseAbi([
  "function provideToSP(uint256 _topUp, bool _doClaim)",
  "function withdrawFromSP(uint256 _amount, bool _doClaim)",
  "function claimAllCollGains()",
  "function getTotalfeUSDDeposits() view returns (uint256)",
  "function getCompoundedfeUSDDeposit(address) view returns (uint256)",
  "function getDepositorCollGain(address) view returns (uint256)",
  "function getDepositorYieldGainWithPending(address) view returns (uint256)",
  "function getCollBalance() view returns (uint256)"
]);
const tmAbi = parseAbi(["function activePool() view returns (address)"]);
const apAbi = parseAbi(["function aggWeightedDebtSum() view returns (uint256)", "function aggRecordedDebt() view returns (uint256)", "function SP_YIELD_SPLIT() view returns (uint256)"]);

export type SpPool = { branch: FelixBranch; address: Address; depositsUsd: number; debtUsd: number; avgRate: number; apy: number; collHeld: number; collUsd: number; priceUsd: number; coverage: number };
export type SpPosition = { branch: FelixBranch; deposit: number; collGain: number; collGainUsd: number; yieldGain: number };

let memo: { at: number; v: SpPool[] } | null = null;
export async function spPools(client: PublicClient = evm as unknown as PublicClient): Promise<SpPool[]> {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.v;
  const v = await Promise.all((Object.keys(SP) as FelixBranch[]).map(async (branch) => {
    const b = FELIX.branches[branch], sp = SP[branch];
    const ap = await client.readContract({ address: b.tm, abi: tmAbi, functionName: "activePool" });
    const [dep, coll, ws, rd, split, px] = await Promise.all([
      client.readContract({ address: sp, abi: spAbi, functionName: "getTotalfeUSDDeposits" }),
      client.readContract({ address: sp, abi: spAbi, functionName: "getCollBalance" }),
      client.readContract({ address: ap, abi: apAbi, functionName: "aggWeightedDebtSum" }),
      client.readContract({ address: ap, abi: apAbi, functionName: "aggRecordedDebt" }),
      client.readContract({ address: ap, abi: apAbi, functionName: "SP_YIELD_SPLIT" }).catch(() => 75n * 10n ** 16n),
      felixPrice(client as never, b.price).catch(() => 0n)
    ]);
    const deposits = Number(dep) / 1e18, debt = Number(rd) / 1e18;
    const avgRate = rd > 0n ? Number((ws * 10n ** 6n) / rd) / 1e24 : 0;
    const priceUsd = Number(px) / 1e18, collHeld = Number(coll) / 1e18;
    return { branch, address: sp, depositsUsd: deposits, debtUsd: debt, avgRate, apy: deposits > 0 ? (avgRate * debt * (Number(split) / 1e18)) / deposits : 0, collHeld, collUsd: collHeld * priceUsd, priceUsd, coverage: debt > 0 ? deposits / debt : 0 };
  }));
  memo = { at: Date.now(), v };
  return v;
}

export async function spPositions(user: Address, client: PublicClient = evm as unknown as PublicClient): Promise<SpPosition[]> {
  const pools = await spPools(client);
  return (await Promise.all(pools.map(async (p) => {
    const [d, c, y] = await Promise.all([
      client.readContract({ address: p.address, abi: spAbi, functionName: "getCompoundedfeUSDDeposit", args: [user] }),
      client.readContract({ address: p.address, abi: spAbi, functionName: "getDepositorCollGain", args: [user] }),
      client.readContract({ address: p.address, abi: spAbi, functionName: "getDepositorYieldGainWithPending", args: [user] }).catch(() => 0n)
    ]);
    return { branch: p.branch, deposit: Number(d) / 1e18, collGain: Number(c) / 1e18, collGainUsd: (Number(c) / 1e18) * p.priceUsd, yieldGain: Number(y) / 1e18 };
  }))).filter((x) => x.deposit > 0.001 || x.collGain > 0 || x.yieldGain > 0.001);
}
