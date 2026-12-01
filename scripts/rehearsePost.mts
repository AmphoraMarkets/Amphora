/**
 * Deploy rehearsal, last step: post today's risk rows to the AmphoraRiskOracle just deployed on an Elysium fork and
 * read them back. Run by scripts/ci/rehearse.sh; needs NEXT_PUBLIC_RISK_ORACLE, ELYSIUM_RPC and ORACLE_UPDATER_KEY.
 */
import { createPublicClient, http, type Address } from "viem";
import { loadRisk } from "../lib/riskdata";
import { postRisk, riskOracleAbi, RISK_ORACLE } from "../lib/riskOracle";
import { elysium } from "../lib/chains";

const fail = (m: string) => { console.error("FAIL", m); process.exit(1); };
const rows = await loadRisk(14);
const r = await postRisk(rows);
if (!("hash" in r) || !r.hash) fail(`post skipped: ${JSON.stringify(r)}`);
const pub = createPublicClient({ chain: elysium, transport: http(process.env.ELYSIUM_RPC) });
if ((await pub.waitForTransactionReceipt({ hash: (r as { hash: `0x${string}` }).hash })).status !== "success") fail("post reverted");
let read = 0;
for (const s of rows.slice(0, 3).map((x) => x.coin)) {
  const id = await pub.readContract({ address: RISK_ORACLE as Address, abi: riskOracleAbi, functionName: "key", args: [s] });
  const bps = await pub.readContract({ address: RISK_ORACLE as Address, abi: riskOracleAbi, functionName: "safeLtvBps", args: [id, 3600n] });
  console.log(s, "safe LTV", Number(bps) / 100 + "%");
  if (bps > 0) read++;
}
if (!read) fail("no safe LTV readable after the post");
console.log(`OK: ${(r as { posted: number }).posted} risk rows posted to the rehearsal oracle and read back`);
