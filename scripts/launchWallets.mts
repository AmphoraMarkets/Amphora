/**
 * Get the deployer and keeper wallets ready for launch, in one command.
 *
 *   Check only:   DEPLOYER=0x… KEEPER=0x… npx tsx scripts/launchWallets.mts
 *   Fix as well:  DEPLOYER_KEY=0x… KEEPER_KEY=0x… npx tsx scripts/launchWallets.mts --fix
 *
 * For each wallet it checks: the HyperCore account exists (needed to sign HyperCore actions), HYPE on HyperCore,
 * HYPE on HyperEVM for gas, and big blocks (HyperEVM fast blocks fit 2M gas; deploys and the keeper's flash-loan
 * transactions need the 30M big blocks). With --fix and the keys it moves HYPE from HyperCore to HyperEVM when gas is
 * low and turns big blocks on. It never prints a key.
 */
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { privateKeyToAccount } from "viem/accounts";
import { formatEther, getAddress, type Address, type Hex } from "viem";

const RPC = process.env.HYPEREVM_RPC ?? "https://rpc.hypurrscan.io";
const HYPE_TOKEN = "HYPE:0x0d01dc56dcaaca66ad901c959b4011ec";
const SYSTEM = "0x2222222222222222222222222222222222222222"; // sending HYPE here on HyperCore lands it on HyperEVM
const NEED = { DEPLOYER: 0.05, KEEPER: 0.1 } as const; // HYPE on HyperEVM: deploys + retries / weeks of keeper gas at 0.1 gwei
const fix = process.argv.includes("--fix");
const info = new InfoClient({ transport: new HttpTransport() });

const evm = async (method: string, params: unknown[]) => {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return ((await r.json()) as { result?: unknown }).result;
};
const mark = (ok: boolean) => (ok ? "✓" : "✗");

let allOk = true;
for (const role of ["DEPLOYER", "KEEPER"] as const) {
  const key = process.env[`${role}_KEY`] as Hex | undefined;
  const acct = key ? privateKeyToAccount(key) : null;
  const raw = acct?.address ?? process.env[role];
  if (!raw) { console.log(`\n${role}: set ${role}=0x… (check) or ${role}_KEY=0x… (fix)`); allOk = false; continue; }
  const addr = getAddress(raw) as Address;
  const check = async () => {
    const [roleRes, spot, bal, big] = await Promise.all([
      info.userRole({ user: addr }).catch(() => ({ role: "missing" })),
      info.spotClearinghouseState({ user: addr }).catch(() => ({ balances: [] as { coin: string; total: string }[] })),
      evm("eth_getBalance", [addr, "latest"]),
      evm("eth_usingBigBlocks", [addr])
    ]);
    return {
      exists: (roleRes as { role: string }).role !== "missing",
      coreHype: Number(spot.balances.find((b) => b.coin === "HYPE")?.total ?? 0),
      evmHype: Number(formatEther(BigInt((bal as string) ?? "0x0"))),
      big: big === true
    };
  };
  let s = await check();
  if (fix && acct) {
    const ex = new ExchangeClient({ transport: new HttpTransport(), wallet: acct });
    const short = NEED[role] - s.evmHype;
    if (s.exists && short > 0 && s.coreHype > 0) {
      const amount = Math.min(s.coreHype, short + 0.01).toFixed(6);
      await ex.spotSend({ destination: SYSTEM, token: HYPE_TOKEN, amount });
      console.log(`${role}: moved ${amount} HYPE from HyperCore to HyperEVM`);
    }
    if (s.exists && !s.big) { await ex.evmUserModify({ usingBigBlocks: true }); console.log(`${role}: big blocks turned on`); }
    await new Promise((r) => setTimeout(r, 4000));
    s = await check();
  }
  const ok = s.exists && s.evmHype >= NEED[role] && s.big;
  allOk &&= ok;
  console.log(`\n${role} ${addr}`);
  console.log(`  ${mark(s.exists)} HyperCore account${s.exists ? "" : ": send this address any small balance on HyperCore first"}`);
  console.log(`  ${mark(s.evmHype >= NEED[role])} ${s.evmHype.toFixed(4)} HYPE on HyperEVM (need ${NEED[role]})${s.coreHype ? ` · ${s.coreHype.toFixed(4)} HYPE on HyperCore${fix ? "" : " (--fix can move it)"}` : ""}`);
  console.log(`  ${mark(s.big)} big blocks${s.big ? "" : fix ? "" : " (--fix turns them on)"}`);
}
console.log(allOk ? "\nREADY: both wallets can deploy and run." : "\nNOT READY: fix the ✗ lines above.");
process.exit(allOk ? 0 : 1);
