/**
 * Fork test for the pre-liquidation keeper: deploys AmphoraPreLiquidator on a local HyperEVM fork (hardhat node on
 * :8545), opens a kHYPE/USDC Morpho loan above the soft-liquidation line with soft liquidation on, then runs one
 * keeper pass through lib/keeper and checks the loan got smaller and the beneficiary was paid.
 * Run: SWAP_EXCLUDED_SOURCES=uscore-prop,metric-propamm npx tsx scripts/forkKeeper.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { runKeeper } from "../lib/keeper";
import { PRE_LIQ_FACTORY, preLiqFactoryAbi, preLiquidation } from "../lib/preLiquidation";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex; // hardhat account #0
const keeper = privateKeyToAccount(KEY);
const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD" as Address, ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const KH = "0xfD739d4e423301CE9385c1fb8850539D657C296D" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const M = { id: "0x96c47d3797394dd25e33f814216793a89d2e6edcc54d1dac3ab4c2b2d82a73b9" as Hex, oracle: "0x3939328B1Ca39683eF2C5EFBbEd14798F58c5283" as Address, irm: "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483" as Address, lltv: 770000000000000000n };
const P = { loanToken: USDC, collateralToken: KH, oracle: M.oracle, irm: M.irm, lltv: M.lltv };
const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
const abi = parseAbi([`function supplyCollateral(${MP},uint256,address,bytes)`, `function borrow(${MP},uint256,uint256,address,address) returns (uint256,uint256)`, "function setAuthorization(address,bool)", "function position(bytes32,address) view returns (uint256,uint128,uint128)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function price() view returns (uint256)"]);

async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("10") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex) { const h = await w.sendTransaction({ to, data, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }

const borrower = `0x${"0b0b".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address, beneficiary = "0x00000000000000000000000000000000000bea01" as Address;
await test.setBalance({ address: keeper.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraPreLiquidator.sol/AmphoraPreLiquidator.json", "utf8"));
const kw = createWalletClient({ chain, transport: http(RPC), account: keeper });
const dh = await kw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [ROUTER, keeper.address, beneficiary], chain });
const liquidator = (await pub.waitForTransactionReceipt({ hash: dh })).contractAddress!;
console.log("AmphoraPreLiquidator", liquidator);

const wm = await as(MORPHO), wu = await as(borrower);
await send(wm, KH, encodeFunctionData({ abi, functionName: "transfer", args: [borrower, parseEther("100")] }));
const price = await pub.readContract({ address: M.oracle, abi, functionName: "price" });
const borrowAmt = (((parseEther("100") * price) / 10n ** 36n) * 755n) / 1000n; // 75.5% LTV: above the 72.7% soft line
await send(wu, KH, encodeFunctionData({ abi, functionName: "approve", args: [MORPHO, parseEther("100")] }));
await send(wu, MORPHO, encodeFunctionData({ abi, functionName: "supplyCollateral", args: [P, parseEther("100"), borrower, "0x"] }));
await send(wu, MORPHO, encodeFunctionData({ abi, functionName: "borrow", args: [P, borrowAmt, 0n, borrower, borrower] }));
const pl = preLiquidation(M.id, M.oracle, M.lltv)!;
if (!(await pub.readContract({ address: PRE_LIQ_FACTORY, abi: preLiqFactoryAbi, functionName: "isPreLiquidation", args: [pl.address] })))
  await send(wu, PRE_LIQ_FACTORY, encodeFunctionData({ abi: preLiqFactoryAbi, functionName: "createPreLiquidation", args: [M.id, pl.params] }));
await send(wu, MORPHO, encodeFunctionData({ abi, functionName: "setAuthorization", args: [pl.address, true] }));
const before = await pub.readContract({ address: MORPHO, abi, functionName: "position", args: [M.id, borrower] });
console.log("loan opened: borrow shares", before[1], "collateral", before[2]);

const r = await runKeeper({ client: pub, send: true, pairs: [{ id: M.id, user: borrower }], liquidator, key: KEY });
console.log(JSON.stringify(r, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
const after = await pub.readContract({ address: MORPHO, abi, functionName: "position", args: [M.id, borrower] });
const paid = await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [beneficiary] });
console.log("after: borrow shares", after[1], "collateral", after[2], "beneficiary USDC", Number(paid) / 1e6);
if (!(after[1] < before[1] && paid > 0n)) { console.error("FAIL"); process.exit(1); }
console.log("OK: soft liquidation executed by Amphora's keeper");
