import { createPublicClient, http, parseAbi, encodeFunctionData } from "viem";
const c = createPublicClient({ transport: http("https://rpc.hyperliquid.xyz/evm") });
const BO = "0x5b271dc20ba7beb8eee276eb4f1644b6a217f0a3";
const cands = ["function addManagerOf(uint256) view returns (address)", "function removeManagerReceiverOf(uint256) view returns (address,address)", "function repayBold(uint256,uint256)", "function repayFeUSD(uint256,uint256)", "function withdrawColl(uint256,uint256)", "function closeTrove(uint256)", "function setAddManager(uint256,address)", "function setRemoveManagerWithReceiver(uint256,address,address)", "function setRemoveManager(uint256,address)", "function withdrawBold(uint256,uint256,uint256)", "function withdrawFeUSD(uint256,uint256,uint256)", "function MCR() view returns (uint256)", "function CCR() view returns (uint256)", "function getEntireBranchDebt() view returns (uint256)", "function boldToken() view returns (address)", "function troveNFT() view returns (address)", "function hasBeenShutDown() view returns (bool)"];
for (const s of cands) {
  const abi = parseAbi([s]); const fn = (abi[0] as any).name; const n = (abi[0] as any).inputs.length;
  const args = (abi[0] as any).inputs.map((i: any) => i.type === "address" ? "0x0000000000000000000000000000000000000001" : 1n);
  try { const r = await c.call({ to: BO, data: encodeFunctionData({ abi, functionName: fn, args } as any) }); console.log("OK  ", s, r.data?.slice(0, 66)); }
  catch (e: any) { const d = e?.cause?.data ?? e?.data ?? ""; console.log("REV ", s, String(e.shortMessage ?? e.message).slice(0, 60), JSON.stringify(d).slice(0, 20)); }
}
