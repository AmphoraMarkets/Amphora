import { parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { evm } from "./onchain";
import { MORPHO, morphoAbi, type MarketParams } from "./morpho";
import { morphoVaults } from "./morphoApi";

/**
 * Morpho Public Allocator on HyperEVM: anyone can move a MetaMorpho V1 vault's liquidity between its own markets,
 * within flow caps the curator set, by paying the vault's fee. Used so a borrow can go through on a market that is
 * short of liquidity: first pull from the vault's other markets into it, then borrow, in the same batch.
 */
export const PUBLIC_ALLOCATOR: Address = "0x517505be22D9068687334e69ae7a02fC77edf4Fc";
const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
export const publicAllocatorAbi = parseAbi([
  "function fee(address vault) view returns (uint256)",
  "function flowCaps(address vault, bytes32 id) view returns (uint128 maxIn, uint128 maxOut)",
  `function reallocateTo(address vault, (${MP} marketParams, uint128 amount)[] withdrawals, ${MP} supplyMarketParams) payable`,
  "function setFlowCaps(address vault, (bytes32 id, (uint128 maxIn, uint128 maxOut) caps)[] config)"
]);
const vaultAbi = parseAbi([
  "function withdrawQueueLength() view returns (uint256)",
  "function withdrawQueue(uint256) view returns (bytes32)",
  "function config(bytes32) view returns (uint184 cap, bool enabled, uint64 removableAt)",
  "function asset() view returns (address)"
]);
const idToParams = parseAbi([`function idToMarketParams(bytes32 id) view returns ${MP}`]);

export type Reallocation = { vault: Address; vaultName: string; fee: string; amount: string; withdrawals: { marketParams: MarketParams; amount: string }[] };
export type ReallocationPlan = { market: Hex; liquidity: string; reallocatable: string; reallocations: Reallocation[] };

const min = (...x: bigint[]) => x.reduce((a, b) => (b < a ? b : a));
const toAssets = (shares: bigint, ta: bigint, ts: bigint) => (shares * (ta + 1n)) / (ts + 1_000_000n);

/** How much liquidity the Public Allocator can bring into `market` now, vault by vault, up to `want` (loan units). */
export async function reallocationPlan(market: Hex, want: bigint, client: PublicClient = evm as unknown as PublicClient, extra: { address: Address; name: string }[] = []): Promise<ReallocationPlan> {
  const [target, state] = await Promise.all([
    client.readContract({ address: MORPHO, abi: idToParams, functionName: "idToMarketParams", args: [market] }),
    client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [market] })
  ]);
  const liquidity = BigInt(state[0]) - BigInt(state[2]);
  const out: Reallocation[] = [];
  let left = want > liquidity ? want - liquidity : 0n, total = 0n;
  const loan = (target[0] as string).toLowerCase();
  const own = (process.env.NEXT_PUBLIC_AMPHORA_VAULT || "") as Address | "";
  const listed = (await morphoVaults().catch(() => [])).filter((v) => v.asset.address.toLowerCase() === loan && v.alloc?.some((a) => a.marketId.toLowerCase() === market.toLowerCase()));
  const vaults = [...extra, ...(own ? [{ address: own, name: "Amphora USDC" }] : []), ...listed.map((v) => ({ address: v.address, name: v.name }))]
    .filter((v, i, a) => a.findIndex((x) => x.address.toLowerCase() === v.address.toLowerCase()) === i);

  for (const v of vaults) {
    try {
      const [fee, cap, cfg, n] = await Promise.all([
        client.readContract({ address: PUBLIC_ALLOCATOR, abi: publicAllocatorAbi, functionName: "fee", args: [v.address] }),
        client.readContract({ address: PUBLIC_ALLOCATOR, abi: publicAllocatorAbi, functionName: "flowCaps", args: [v.address, market] }),
        client.readContract({ address: v.address, abi: vaultAbi, functionName: "config", args: [market] }),
        client.readContract({ address: v.address, abi: vaultAbi, functionName: "withdrawQueueLength" })
      ]);
      const maxIn = BigInt(cap[0]);
      if (maxIn === 0n || !cfg[1]) continue;
      const ids = await Promise.all(Array.from({ length: Number(n) }, (_, i) => client.readContract({ address: v.address, abi: vaultAbi, functionName: "withdrawQueue", args: [BigInt(i)] })));
      // Room under the vault's own supply cap on the target market.
      const [tPos] = await Promise.all([client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [market, v.address] })]);
      const inTarget = toAssets(BigInt(tPos[0]), BigInt(state[0]), BigInt(state[1]));
      const capRoom = BigInt(cfg[0]) > inTarget ? BigInt(cfg[0]) - inTarget : 0n;
      let room = min(maxIn, capRoom);
      const withdrawals: { marketParams: MarketParams; amount: bigint; id: Hex }[] = [];
      for (const id of ids) {
        if (room === 0n || (left > 0n && total >= want)) break;
        if (id.toLowerCase() === market.toLowerCase()) continue;
        const [fc, pos, mk, p] = await Promise.all([
          client.readContract({ address: PUBLIC_ALLOCATOR, abi: publicAllocatorAbi, functionName: "flowCaps", args: [v.address, id] }),
          client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [id, v.address] }),
          client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [id] }),
          client.readContract({ address: MORPHO, abi: idToParams, functionName: "idToMarketParams", args: [id] })
        ]);
        const supplied = toAssets(BigInt(pos[0]), BigInt(mk[0]), BigInt(mk[1]));
        const free = BigInt(mk[0]) - BigInt(mk[2]);
        // Leave a little behind: interest accrues before the transaction lands.
        const can = (min(BigInt(fc[1]), supplied, free, room) * 999n) / 1000n;
        if (can <= 0n) continue;
        const take = left > 0n ? min(can, left) : can;
        withdrawals.push({ marketParams: { loanToken: p[0], collateralToken: p[1], oracle: p[2], irm: p[3], lltv: p[4] }, amount: take, id });
        room -= take;
        if (left > 0n) left -= take;
        total += take;
      }
      if (!withdrawals.length) continue;
      withdrawals.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)); // the allocator requires increasing market ids
      const amount = withdrawals.reduce((a, w) => a + w.amount, 0n);
      out.push({ vault: v.address, vaultName: v.name, fee: fee.toString(), amount: amount.toString(), withdrawals: withdrawals.map((w) => ({ marketParams: { ...w.marketParams, lltv: w.marketParams.lltv.toString() as unknown as bigint }, amount: w.amount.toString() })) });
      if (want > 0n && left === 0n) break;
    } catch { /* a vault that is not V1 or has no allocator config */ }
  }
  return { market, liquidity: liquidity.toString(), reallocatable: total.toString(), reallocations: out };
}
