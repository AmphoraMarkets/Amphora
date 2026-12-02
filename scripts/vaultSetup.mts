/**
 * Creates the Amphora USDC vault through Morpho's MetaMorpho V1.1 factory and sets it up from the published rules
 * (lib/curator): roles, 10% fee, caps for today's eligible markets, supply queue, then a 3-day timelock.
 *  Mainnet: DEPLOYER_KEY=0x… KEEPER=0x… SAFE=0x… npx tsx scripts/vaultSetup.mts --rpc https://rpc.hyperliquid.xyz/evm
 *  Fork test: npx tsx scripts/vaultSetup.mts --fork   (hardhat node on :8545; deposits, runs one curator pass, checks)
 */
import { createPublicClient, createTestClient, createWalletClient, decodeEventLog, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { METAMORPHO_FACTORY, USDC, metaMorphoAbi, runCurator, vaultPlan } from "../lib/curator";
import { toParams } from "../lib/morpho";
import { PUBLIC_ALLOCATOR, publicAllocatorAbi, reallocationPlan } from "../lib/publicAllocator";

const fork = process.argv.includes("--fork");
const RPC = fork ? "http://127.0.0.1:8545" : process.argv[process.argv.indexOf("--rpc") + 1];
if (!RPC) throw new Error("--rpc <url> or --fork");
const KEY = (fork ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" : process.env.DEPLOYER_KEY) as Hex;
if (!KEY) throw new Error("DEPLOYER_KEY missing");
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
if (!fork && chainId !== 999) throw new Error(`Expected HyperEVM (999), got ${chainId}`);
const chain = { id: chainId, name: "hyperevm", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const me = privateKeyToAccount(KEY);
const w = createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: me });
const keeper = (process.env.KEEPER as Address | undefined) ?? me.address;

const factoryAbi = parseAbi([
  "function createMetaMorpho(address initialOwner, uint256 initialTimelock, address asset, string name, string symbol, bytes32 salt) returns (address)",
  "event CreateMetaMorpho(address indexed metaMorpho, address indexed caller, address initialOwner, uint256 initialTimelock, address indexed asset, string name, string symbol, bytes32 salt)"
]);
const adminAbi = parseAbi(["function setCurator(address)", "function setIsAllocator(address,bool)", "function setFeeRecipient(address)", "function setFee(uint256)", "function submitTimelock(uint256)", "function deposit(uint256,address) returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)", "function transferOwnership(address)", "function acceptOwnership()", "function owner() view returns (address)"]);
const safeAbi = parseAbi(["function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)"]);
async function tx(to: Address, data: Hex, label: string) {
  const hash = await w.sendTransaction({ to, data, chain });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} reverted`);
  console.log("✓", label);
  return r;
}

if (fork) {
  const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
  await test.setBalance({ address: me.address, value: parseEther("10") });
}
const plan = await vaultPlan(1_000_000);
if (!plan.rows.length) throw new Error("No eligible markets today");
console.log("eligible markets:", plan.rows.map((r) => `${r.market.collateral.symbol}@${Math.round(r.market.lltv * 1000) / 10}% cap $${Math.round(r.capUsd)}`).join(", "));

const rc = await tx(METAMORPHO_FACTORY, encodeFunctionData({ abi: factoryAbi, functionName: "createMetaMorpho", args: [me.address, 0n, USDC, "Amphora USDC", "amUSDC", `0x${Date.now().toString(16).padStart(64, "0")}` as Hex] }), "create vault");
const ev = rc.logs.map((l) => { try { return decodeEventLog({ abi: factoryAbi, data: l.data, topics: l.topics }); } catch { return null; } }).find((e) => e?.eventName === "CreateMetaMorpho");
const vault = (ev!.args as { metaMorpho: Address }).metaMorpho;
console.log("Amphora USDC vault", vault);

await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "setCurator", args: [keeper] }), "curator → keeper");
await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "setIsAllocator", args: [keeper, true] }), "allocator → keeper");
// Fees go to the Amphora Safe on mainnet (the deployer on a fork).
const SAFE = (process.env.SAFE as Address | undefined) ?? (fork ? me.address : undefined);
if (!SAFE) throw new Error("SAFE missing");
await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "setFeeRecipient", args: [SAFE] }), "fee recipient → Safe");
await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "setFee", args: [10n ** 17n] }), "fee 10%");
for (const r of plan.rows) {
  const p = toParams(r.market.params), cap = BigInt(Math.floor(r.capUsd)) * 1_000_000n;
  await tx(vault, encodeFunctionData({ abi: metaMorphoAbi, functionName: "submitCap", args: [p, cap] }), `cap ${r.market.collateral.symbol} $${Math.round(r.capUsd)}`);
  await tx(vault, encodeFunctionData({ abi: metaMorphoAbi, functionName: "acceptCap", args: [p] }), `accept ${r.market.collateral.symbol}`);
}
// Morpho Public Allocator: let borrowers pull up to a quarter of each market's cap in or out when a market runs dry.
await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "setIsAllocator", args: [PUBLIC_ALLOCATOR, true] }), "allocator → Public Allocator");
await tx(PUBLIC_ALLOCATOR, encodeFunctionData({ abi: publicAllocatorAbi, functionName: "setFlowCaps", args: [vault, plan.rows.map((r) => { const c = (BigInt(Math.floor(r.capUsd)) * 1_000_000n) / 4n; return { id: r.market.id as Hex, caps: { maxIn: c, maxOut: c } }; })] }), "Public Allocator flow caps (25% of each cap)");
const queue = [...plan.rows].sort((a, b) => b.supplyApy - a.supplyApy).map((r) => r.market.id as Hex);
await tx(vault, encodeFunctionData({ abi: metaMorphoAbi, functionName: "setSupplyQueue", args: [queue] }), "supply queue");
await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "submitTimelock", args: [3n * 86_400n] }), "timelock 3 days");
if (!fork) {
  // A small deposit nobody can withdraw keeps the share price from being skewed while the vault is nearly empty.
  const DEAD = "0x000000000000000000000000000000000000dEaD" as Address;
  await tx(USDC, encodeFunctionData({ abi: adminAbi, functionName: "approve", args: [vault, 1_000_000n] }), "approve 1 USDC");
  await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "deposit", args: [1_000_000n, DEAD] }), "dead deposit 1 USDC");
  // Ownership to the Safe (two steps): the deployer proposes, the Safe accepts.
  await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "transferOwnership", args: [SAFE] }), "propose owner → Safe");
  const sig = `0x${me.address.slice(2).toLowerCase().padStart(64, "0")}${"0".repeat(64)}01` as Hex;
  await tx(SAFE, encodeFunctionData({ abi: safeAbi, functionName: "execTransaction", args: [vault, 0n, encodeFunctionData({ abi: adminAbi, functionName: "acceptOwnership" }), 0, 0n, 0n, 0n, "0x0000000000000000000000000000000000000000", "0x0000000000000000000000000000000000000000", sig] }), "Safe accepts ownership");
  const owner = await pub.readContract({ address: vault, abi: adminAbi, functionName: "owner" });
  if (owner.toLowerCase() !== SAFE.toLowerCase()) throw new Error(`owner is ${owner}`);
}
console.log(`\nSet NEXT_PUBLIC_AMPHORA_VAULT=${vault} in Vercel.`);

if (fork) {
  // Deposit $30K through the supply queue, then let the curator rebalance to the plan.
  const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
  const whale = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD" as Address;
  await test.impersonateAccount({ address: whale }); await test.setBalance({ address: whale, value: parseEther("10") });
  const ww = createWalletClient({ chain, transport: http(RPC), account: whale });
  await pub.waitForTransactionReceipt({ hash: await ww.sendTransaction({ to: USDC, data: encodeFunctionData({ abi: adminAbi, functionName: "transfer", args: [me.address, 30_000_000_000n] }), chain }) });
  await tx(USDC, encodeFunctionData({ abi: adminAbi, functionName: "approve", args: [vault, 30_000_000_000n] }), "approve USDC");
  await tx(vault, encodeFunctionData({ abi: adminAbi, functionName: "deposit", args: [30_000_000_000n, me.address] }), "deposit $30K (under the launch limit)");
  const r = await runCurator({ client: pub, send: true, vault, key: KEY });
  console.log(JSON.stringify(r));
  const total = Number(await pub.readContract({ address: vault, abi: metaMorphoAbi, functionName: "totalAssets" })) / 1e6;
  console.log("vault total", total);
  if (!(total > 29_900)) { console.error("FAIL"); process.exit(1); }
  // Public Allocator: move liquidity into one of the vault's markets the way a borrower's batch would.
  const morphoAbi2 = parseAbi(["function position(bytes32,address) view returns (uint256,uint128,uint128)"]);
  let moved = false;
  for (const row of plan.rows) {
    const p = await reallocationPlan(row.market.id as Hex, 10n ** 15n, pub, [{ address: vault, name: "Amphora USDC" }]);
    const mine = p.reallocations.find((x) => x.vault.toLowerCase() === vault.toLowerCase());
    if (!mine) continue;
    const before = (await pub.readContract({ address: "0x68e37dE8d93d3496ae143F2E900490f6280C57cD", abi: morphoAbi2, functionName: "position", args: [row.market.id as Hex, vault] }))[0];
    await tx(PUBLIC_ALLOCATOR, encodeFunctionData({ abi: publicAllocatorAbi, functionName: "reallocateTo", args: [vault, mine.withdrawals.map((w) => ({ marketParams: { ...w.marketParams, lltv: BigInt(w.marketParams.lltv) }, amount: BigInt(w.amount) })), toParams(row.market.params)] }), `Public Allocator → ${row.market.collateral.symbol}: ${Number(mine.amount) / 1e6} USDC`);
    const after = (await pub.readContract({ address: "0x68e37dE8d93d3496ae143F2E900490f6280C57cD", abi: morphoAbi2, functionName: "position", args: [row.market.id as Hex, vault] }))[0];
    if (!(after > before)) { console.error("FAIL public allocator"); process.exit(1); }
    moved = true;
    break;
  }
  if (!moved) { console.error("FAIL: no Public Allocator move possible"); process.exit(1); }
  console.log("OK: vault created, configured, funded and curated on the fork; Public Allocator moved liquidity");
}
