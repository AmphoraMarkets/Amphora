import { createPublicClient, decodeEventLog, http, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { elysium, hyperEvm } from "./chains";

const evm = createPublicClient({ chain: hyperEvm, transport: http() });
const ely = createPublicClient({ chain: elysium, transport: http() });

export const ROLLUP = "0x508C173dFe5F737B3493195Bf785d71fA76fD217" as Address;
export const OUTBOX = "0xeC6B106DfA14428FE5Eec2a4065a7be599f02728" as Address;
const ARBSYS = "0x0000000000000000000000000000000000000064" as Address;
const NODE_INTERFACE = "0x00000000000000000000000000000000000000C8" as Address;

const rollupAbi = parseAbi([
  "struct GlobalState { bytes32[2] bytes32Vals; uint64[2] u64Vals; }",
  "struct AssertionState { GlobalState globalState; uint8 machineStatus; bytes32 endHistoryRoot; }",
  "struct ConfigData { bytes32 wasmModuleRoot; uint256 requiredStake; address challengeManager; uint64 confirmPeriodBlocks; uint64 nextInboxPosition; }",
  "struct BeforeStateData { bytes32 prevPrevAssertionHash; bytes32 sequencerBatchAcc; ConfigData configData; }",
  "struct AssertionInputs { BeforeStateData beforeStateData; AssertionState beforeState; AssertionState afterState; }",
  "event AssertionCreated(bytes32 indexed assertionHash, bytes32 indexed parentAssertionHash, AssertionInputs assertion, bytes32 afterInboxBatchAcc, uint256 inboxMaxCount, bytes32 wasmModuleRoot, uint256 requiredStake, address challengeManager, uint64 confirmPeriodBlocks)",
  "function latestConfirmed() view returns (bytes32)",
  "function getAssertionCreationBlockForLogLookup(bytes32) view returns (uint256)"
]);
export const outboxAbi = parseAbi([
  "function isSpent(uint256 index) view returns (bool)",
  "function executeTransaction(bytes32[] proof, uint256 index, address l2Sender, address to, uint256 l2Block, uint256 l1Block, uint256 l2Timestamp, uint256 value, bytes data)"
]);
const nodeAbi = parseAbi(["function constructOutboxProof(uint64 size, uint64 leaf) view returns (bytes32 send, bytes32 root, bytes32[] proof)"]);
const l2ToL1 = parseAbiItem("event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)");

/** The newest Elysium state that HyperEVM's Outbox will pay out against. */
export async function confirmedState() {
  const h = await evm.readContract({ address: ROLLUP, abi: rollupAbi, functionName: "latestConfirmed" });
  const at = await evm.readContract({ address: ROLLUP, abi: rollupAbi, functionName: "getAssertionCreationBlockForLogLookup", args: [h] });
  const logs = await evm.getLogs({ address: ROLLUP, fromBlock: at, toBlock: at });
  for (const l of logs) {
    try {
      const d = decodeEventLog({ abi: rollupAbi, data: l.data, topics: l.topics });
      if (d.eventName !== "AssertionCreated" || d.args.assertionHash !== h) continue;
      const blockHash = d.args.assertion.afterState.globalState.bytes32Vals[0];
      const b = (await ely.request({ method: "eth_getBlockByHash", params: [blockHash, false] })) as { sendCount: Hex; timestamp: Hex; number: Hex };
      return { sendCount: BigInt(b.sendCount), timestamp: Number(BigInt(b.timestamp)), block: BigInt(b.number) };
    } catch {}
  }
  throw new Error("Confirmed assertion not found");
}

export type Withdrawal = {
  position: string; caller: Address; destination: Address; arbBlockNum: string; ethBlockNum: string; timestamp: number; value: string; data: Hex;
  txHash: Hex; status: "pending" | "ready" | "claimed"; etaSec: number | null;
};

const CHUNK = 1_000_000n;
const LOOKBACK_CHUNKS = 9n; // ~10 days of 100 ms blocks

/** Native HYPE withdrawals from Elysium to `user`, with claim status on HyperEVM. */
export async function withdrawalsFor(user: Address): Promise<{ items: Withdrawal[]; confirmedAt: number }> {
  const [head, conf] = await Promise.all([ely.getBlockNumber(), confirmedState()]);
  const ranges = Array.from({ length: Number(LOOKBACK_CHUNKS) }, (_, i) => {
    const to = head - CHUNK * BigInt(i);
    return { from: to - CHUNK + 1n > 0n ? to - CHUNK + 1n : 0n, to };
  });
  const logs = (await Promise.all(ranges.map((r) => ely.getLogs({ address: ARBSYS, event: l2ToL1, args: { destination: user }, fromBlock: r.from, toBlock: r.to }).catch(() => [])))).flat();
  const lag = Math.max(0, Math.floor(Date.now() / 1000) - conf.timestamp);
  const items = await Promise.all(logs.filter((l) => l.args.callvalue && l.args.callvalue > 0n).map(async (l) => {
    const a = l.args;
    const ready = a.position! < conf.sendCount;
    const spent = ready ? await evm.readContract({ address: OUTBOX, abi: outboxAbi, functionName: "isSpent", args: [a.position!] }).catch(() => false) : false;
    const ts = Number(a.timestamp);
    return {
      position: a.position!.toString(), caller: a.caller!, destination: a.destination!, arbBlockNum: a.arbBlockNum!.toString(), ethBlockNum: a.ethBlockNum!.toString(),
      timestamp: ts, value: a.callvalue!.toString(), data: a.data!, txHash: l.transactionHash!,
      status: spent ? "claimed" : ready ? "ready" : "pending",
      etaSec: ready ? null : Math.max(0, ts + lag - Math.floor(Date.now() / 1000))
    } as Withdrawal;
  }));
  return { items: items.sort((x, y) => y.timestamp - x.timestamp), confirmedAt: conf.timestamp };
}

/** Merkle proof that lets the Outbox on HyperEVM release a confirmed withdrawal. */
export async function outboxProof(position: bigint) {
  const conf = await confirmedState();
  if (position >= conf.sendCount) throw new Error("Not confirmed yet");
  const [, , proof] = await ely.readContract({ address: NODE_INTERFACE, abi: nodeAbi, functionName: "constructOutboxProof", args: [conf.sendCount, position] });
  return proof;
}
