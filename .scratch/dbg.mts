import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address } from "viem";
import { swapBuild, swapQuote } from "../lib/swap";
import { FELIX } from "../lib/felix";
const RPC = "http://127.0.0.1:8545";
const chain = { id: 31337, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 600_000 }) });
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address, WHYPE = "0x5555555555555555555555555555555555555555" as Address;
const me = "0x00000000000000000000000000000000000d3b07" as Address;
await test.setBalance({ address: me, value: parseEther("100000") }); await test.impersonateAccount({ address: me });
const w = createWalletClient({ chain, transport: http(RPC, { timeout: 600_000 }), account: me });
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const R = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
async function tryswap(tin: Address, tout: Address, amt: bigint) {
  const b = await swapBuild((await swapQuote(tin, tout, amt)).routeSummary, me, 300);
  await pub.waitForTransactionReceipt({ hash: await w.sendTransaction({ to: tin, data: encodeFunctionData({ abi, functionName: "approve", args: [R, amt] }), chain }) });
  try { const h = await w.sendTransaction({ to: R, data: b.data, chain, gas: 15_000_000n }); const r = await pub.waitForTransactionReceipt({ hash: h }); console.log(tin.slice(0, 6), "→", tout.slice(0, 6), r.status, "gas", r.gasUsed); } catch (e) { console.log("fail", String((e as Error).message).slice(0, 150)); }
}
const u = await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [me] }); console.log("usdc", Number(u) / 1e6);
await tryswap(USDC, FELIX.feUSD, u);
