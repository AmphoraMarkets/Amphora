// Fork only: mainnet Morpho stablecoin markets are sometimes lent out to the last dollar, which makes every fork test
// that borrows from them revert with "insufficient liquidity". Top each thin USDC / USD₮0 market up from HyperLend's
// aToken (which holds millions) so the flows have room. Best effort: never fails the job.
// Usage: npx tsx scripts/ci/seedMorpho.mts   (fork on :8545, app on :3100)
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address } from "viem";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const API = process.env.API ?? "http://localhost:3100";
const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD" as Address;
const HL_DATA = "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326" as Address;
const SEED = 25_000_000000n; // 25k of a 6-decimal stablecoin
const chain = { id: 31337, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 120_000 }) });
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const abi = parseAbi([
  "function market(bytes32) view returns (uint128,uint128,uint128,uint128,uint128,uint128)",
  "function supply((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv),uint256,uint256,address,bytes) returns (uint256,uint256)",
  "function approve(address,uint256) returns (bool)",
  "function getReserveTokensAddresses(address) view returns (address,address,address)"
]);

type M = { id: `0x${string}`; lltv: string; loan: { symbol: string; address: Address; decimals: number }; collateral: { symbol: string }; params?: { loanToken: Address; collateralToken: Address; oracle: Address; irm: Address; lltv: string } };

try {
  const d = (await fetch(`${API}/api/morpho`).then((r) => r.json())) as { markets: M[] };
  const stable = d.markets.filter((m) => m.params && m.loan.decimals === 6 && /^(USDC|USD₮0|USDT0)$/.test(m.loan.symbol));
  const holders = new Map<Address, Address>();
  let n = 0;
  for (const m of stable) {
    try {
      const k = await pub.readContract({ address: MORPHO, abi, functionName: "market", args: [m.id] });
      if (k[0] - k[2] >= SEED) continue;
      const token = m.params!.loanToken;
      if (!holders.has(token)) holders.set(token, (await pub.readContract({ address: HL_DATA, abi, functionName: "getReserveTokensAddresses", args: [token] }))[0]);
      const holder = holders.get(token)!;
      await test.setBalance({ address: holder, value: parseEther("100") });
      await test.impersonateAccount({ address: holder });
      const w = createWalletClient({ chain, transport: http(RPC, { timeout: 120_000 }), account: holder });
      const p = { ...m.params!, lltv: BigInt(m.params!.lltv) };
      await pub.waitForTransactionReceipt({ hash: await w.sendTransaction({ to: token, data: encodeFunctionData({ abi, functionName: "approve", args: [MORPHO, SEED] }) }) });
      await pub.waitForTransactionReceipt({ hash: await w.sendTransaction({ to: MORPHO, data: encodeFunctionData({ abi, functionName: "supply", args: [p, SEED, 0n, holder, "0x"] }) }) });
      n++;
      console.log(`seeded ${m.collateral.symbol}/${m.loan.symbol} (LLTV ${Number(m.lltv) * 100}%) with 25k`);
    } catch (e) { console.log(`seed skipped for ${m.collateral.symbol}/${m.loan.symbol}: ${(e as Error).message.split("\n")[0]}`); }
  }
  console.log(`seedMorpho: ${n} of ${stable.length} stablecoin markets topped up`);
} catch (e) { console.log("seedMorpho: skipped:", (e as Error).message.split("\n")[0]); }
