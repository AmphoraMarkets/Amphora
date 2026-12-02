// Create Amphora's own Morpho Blue market on HyperEVM: lend USDC against USOL (Unit's SOL), priced by
// AmphoraMorphoOracle (HyperCore's SOL perp oracle price), AdaptiveCurveIRM, 62.5% LLTV.
// Every parameter of a Morpho market is permanent, so the script checks the oracle against Hyperliquid's live mid
// before creating anything. The oracle has no owner; the market has no admin.
// DEPLOYER_KEY=0x… npx hardhat run scripts/deployMorphoMarket.js --network hyperevm
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const IRM = "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483"; // AdaptiveCurveIrm on HyperEVM
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const USOL = "0x068f321Fa8Fb9f0D135f290Ef6a3e2813e1c8A29";
const LLTV = ethers.parseUnits("0.625", 18);
const SOL_PERP = 5, SZ_DECIMALS = 2; // checked against Hyperliquid's meta below

const morphoAbi = [
  "function createMarket((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams)",
  "function isIrmEnabled(address) view returns (bool)",
  "function isLltvEnabled(uint256) view returns (bool)",
  "function idToMarketParams(bytes32) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)"
];

async function hl(type) {
  const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type }) });
  return r.json();
}

async function main() {
  if (network.config.chainId !== 999) throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const morpho = new ethers.Contract(MORPHO, morphoAbi, d);
  const meta = await hl("meta");
  const u = meta.universe[SOL_PERP];
  if (u?.name !== "SOL" || u.szDecimals !== SZ_DECIMALS) throw new Error(`perp ${SOL_PERP} is ${u?.name}/${u?.szDecimals}`);
  const usol = new ethers.Contract(USOL, ["function symbol() view returns (string)", "function decimals() view returns (uint8)"], d);
  if ((await usol.symbol()) !== "USOL" || Number(await usol.decimals()) !== 9) throw new Error("USOL token mismatch");
  if (!(await morpho.isIrmEnabled(IRM)) || !(await morpho.isLltvEnabled(LLTV))) throw new Error("IRM or LLTV not enabled on Morpho");

  const args = [SOL_PERP, SZ_DECIMALS, 9, 6];
  const o = await (await ethers.getContractFactory("AmphoraMorphoOracle")).deploy(...args);
  await o.waitForDeployment(); await record("AmphoraMorphoOracle", o, args);
  const oracle = await o.getAddress();
  // 1 USOL in USDC according to the oracle, against Hyperliquid's SOL mid.
  const onchain = Number((10n ** 9n * (await o.price())) / 10n ** 36n) / 1e6;
  const mid = Number((await hl("allMids")).SOL);
  console.log(`oracle ${oracle}: 1 USOL = $${onchain.toFixed(3)} · Hyperliquid mid $${mid.toFixed(3)}`);
  if (!(Math.abs(onchain / mid - 1) < 0.02)) throw new Error("oracle is more than 2% from the Hyperliquid mid; not creating the market");

  const params = { loanToken: USDC, collateralToken: USOL, oracle, irm: IRM, lltv: LLTV };
  const id = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "address", "address", "uint256"], [USDC, USOL, oracle, IRM, LLTV]));
  await (await morpho.createMarket(params)).wait();
  const back = await morpho.idToMarketParams(id);
  if (back.oracle.toLowerCase() !== oracle.toLowerCase()) throw new Error("market not found after createMarket");
  console.log("Morpho market USDC / USOL · 62.5% created:", id);
}
main().catch((e) => { console.error(e); process.exit(1); });
