/**
 * Turn on HyperEVM big blocks for the keeper (and deployer) address. HyperEVM's fast blocks fit only a few million
 * gas; flash-loan + router transactions (guards, liquidator, migrator deploys) need the big blocks (30M gas, ~1/min),
 * and an address opts in with a HyperCore `evmUserModify` action it signs itself. The address must exist on
 * HyperCore (hold or have held any balance there).
 *   KEY=0x… npx tsx scripts/bigBlocks.mts           (enable)
 *   KEY=0x… npx tsx scripts/bigBlocks.mts --off     (back to fast blocks)
 */
import { ExchangeClient, HttpTransport } from "@nktkas/hyperliquid";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const key = process.env.KEY as Hex | undefined;
if (!key) throw new Error("Set KEY=0x… (the keeper or deployer key)");
const wallet = privateKeyToAccount(key);
const ex = new ExchangeClient({ transport: new HttpTransport(), wallet });
const on = !process.argv.includes("--off");
const r = await ex.evmUserModify({ usingBigBlocks: on });
console.log(wallet.address, on ? "uses big blocks" : "uses fast blocks", JSON.stringify(r));
