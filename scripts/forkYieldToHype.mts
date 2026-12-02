/**
 * Fork test for AmphoraYieldToHype on a real Morpho USDC vault: a lender deposits USDC, enrols with a baseline equal to
 * the deposit, time passes so the vault accrues interest, and the keeper swaps only that interest to HYPE through the
 * real router (live quote), paid to the lender as native HYPE. The deposit must stay at its baseline.
 * Run: npx tsx scripts/forkYieldToHype.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MORPHO } from "../lib/morpho";
import { morphoVaults } from "../lib/morphoApi";
import { runYieldToHype, yieldToHypeAbi } from "../lib/yieldToHype";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const dep = privateKeyToAccount(KEY);
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address, WHYPE = "0x5555555555555555555555555555555555555555" as Address;
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const abi = parseAbi(["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)", "function deposit(uint256,address) returns (uint256)", "function convertToAssets(uint256) view returns (uint256)"]);
async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("1000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const fail = (m: string) => { console.error("FAIL", m); process.exit(1); };
const deploy = async (name: string, args: unknown[]) => {
  const art = JSON.parse(readFileSync(`contracts/out/src/${name}.sol/${name}.json`, "utf8"));
  const dw = createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: dep });
  return (await pub.waitForTransactionReceipt({ hash: await dw.deployContract({ abi: art.abi, bytecode: art.bytecode, args, chain }) })).contractAddress!;
};

await test.setBalance({ address: dep.address, value: parseEther("10") });
// A Hardhat fork has no HyperCore precompiles: stand in for the oracle and mark price ones with today's HYPE price.
const mid = Number((await (await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }) })).json()).HYPE);
const pre = JSON.parse(readFileSync("contracts/out/src/mocks/Mocks.sol/MockPrecompile.json", "utf8"));
for (const a of ["0x0000000000000000000000000000000000000806", "0x0000000000000000000000000000000000000807"] as Address[]) {
  await test.setCode({ address: a, bytecode: pre.deployedBytecode });
  const w = await as(a);
  await send(w, a, encodeFunctionData({ abi: parseAbi(["function set(uint32,uint64)"]), functionName: "set", args: [159, BigInt(Math.round(mid * 1e4))] }));
}
console.log("HYPE price set to", mid);
const feed = await deploy("HyperCorePriceFeed", [159, 2, 6, 200]);
const y2h = await deploy("AmphoraYieldToHype", [ROUTER, feed, WHYPE, dep.address, 25_000_000_000n]);
console.log("AmphoraYieldToHype", y2h, "feed", feed);

// A USDC vault with free liquidity, so the interest can be withdrawn.
const vaults = (await morphoVaults()).filter((v) => v.asset.address.toLowerCase() === USDC.toLowerCase() && (v.liquidShare ?? 0) > 0.05 && v.roomUsd !== 0).sort((a, b) => (b.liquidShare ?? 0) - (a.liquidShare ?? 0));
const vault = vaults[0]; if (!vault) fail("no liquid USDC vault");
console.log("vault", vault.name);
const ow = await as(dep.address);
await send(ow, y2h, encodeFunctionData({ abi: yieldToHypeAbi.concat(parseAbi(["function allowVault(address,bool)"])) as never, functionName: "allowVault" as never, args: [vault.address, true] as never }));

const user = `0x${"7a7a".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
const wu = await as(user), whale = await as(MORPHO);
await send(whale, USDC, encodeFunctionData({ abi, functionName: "transfer", args: [user, 20_000_000_000n] }));
await send(wu, USDC, encodeFunctionData({ abi, functionName: "approve", args: [vault.address, 20_000_000_000n] }));
await send(wu, vault.address, encodeFunctionData({ abi, functionName: "deposit", args: [20_000_000_000n, user] }));
await send(wu, vault.address, encodeFunctionData({ abi, functionName: "approve", args: [y2h, 2n ** 256n - 1n] }));
const v0 = await pub.readContract({ address: y2h, abi: yieldToHypeAbi, functionName: "valueOf", args: [user, vault.address] });
// Baseline 0 means "what I have now": the contract raises it to the position's value, so nothing is harvestable yet.
await send(wu, y2h, encodeFunctionData({ abi: yieldToHypeAbi, functionName: "setPlan", args: [vault.address, 0n, 100_000n, 86_400n] }));
const base = (await pub.readContract({ address: y2h, abi: yieldToHypeAbi, functionName: "plans", args: [user] }))[1];
if (base < v0) fail("baseline below the deposit");
console.log("enrolled with baseline", Number(base) / 1e6, "USDC");

// Let interest accrue: 30 days, then touch the vault so its share price updates.
await test.increaseTime({ seconds: 30 * 86_400 }); await test.mine({ blocks: 1 });
let y = await pub.readContract({ address: y2h, abi: yieldToHypeAbi, functionName: "harvestable", args: [user] });
if (y < 100_000n) {
  // Quiet vault on the fork: simulate interest by donating 25 USDC to it.
  await send(whale, USDC, encodeFunctionData({ abi, functionName: "transfer", args: [vault.address, 25_000_000n] }));
  y = await pub.readContract({ address: y2h, abi: yieldToHypeAbi, functionName: "harvestable", args: [user] });
}
console.log("interest available", Number(y) / 1e6, "USDC");
const before = await pub.getBalance({ address: user });
const r = await runYieldToHype({ client: pub, send: true, users: [user], contract: y2h, key: KEY });
console.log(JSON.stringify(r.results ?? r));
const got = (await pub.getBalance({ address: user })) - before;
const v1 = await pub.readContract({ address: y2h, abi: yieldToHypeAbi, functionName: "valueOf", args: [user, vault.address] });
console.log("HYPE received", Number(got) / 1e18, "deposit now", Number(v1) / 1e6, "USDC");
if (got <= 0n) fail("no HYPE received");
if (v1 + 2n < base) fail("principal went below the baseline");
if ((await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [y2h] })) !== 0n) fail("contract kept USDC");
console.log("OK: only the interest became HYPE; the deposit stayed at its baseline");
