import { createPublicClient, http, parseAbi } from "viem";
const c = createPublicClient({ transport: http("https://rpc.hyperliquid.xyz/evm") });
const feUSD = "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70";
const abi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
for (const [n, a] of [["Morpho", "0x68e37dE8d93d3496ae143F2E900490f6280C57cD"], ["HyperLend pool", "0x00A89d7a5A02160f20150EbEA7a2b5E4879A1A8b"], ["HypurrFi pool", "0xceCcE0EB9DD2Ef7996e01e25DD70e461F918A14b"]] as const) console.log(n, Number(await c.readContract({ address: feUSD, abi, functionName: "balanceOf", args: [a] })) / 1e18);
const dp = parseAbi(["function getReserveTokensAddresses(address) view returns (address,address,address)"]);
for (const [n, d] of [["HyperLend", "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326"], ["HypurrFi", "0x895C799a5bbdCb63B80bEE5BD94E7b9138D977d6"]] as const) { const r = await c.readContract({ address: d, abi: dp, functionName: "getReserveTokensAddresses", args: [feUSD] }); console.log(n, r[0]); if (r[0] !== "0x0000000000000000000000000000000000000000") console.log("  aToken holds", Number(await c.readContract({ address: feUSD, abi, functionName: "balanceOf", args: [r[0]] })) / 1e18); }
