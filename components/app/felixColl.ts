import { formatUnits, parseUnits, type Address, type Hash, type PublicClient } from "viem";
import { FELIX, FEUBTC, wrapperAbi, type FelixBranch } from "@/lib/felix";
import { WHYPE, erc20Abi, wethAbi } from "@/lib/aave";

type Ctx = { send: (key: string, req: Record<string, unknown>) => Promise<Hash>; skip: (key: string) => void; client: PublicClient };

/** Plan entries for getting `branch` collateral into BorrowerOperations. */
export const collSteps = (branch: FelixBranch) => [
  ...(branch === "HYPE" ? [{ key: "wrap", label: "Wrap HYPE to WHYPE" }] : branch === "BTC" ? [{ key: "a0", label: "Approve UBTC" }, { key: "wrap", label: "Wrap UBTC for Felix" }] : []),
  { key: "approve", label: `Approve ${branch === "BTC" ? "feUBTC" : branch === "HYPE" ? "WHYPE" : "kHYPE"} for Felix` }
];

/** Wraps and approves collateral from the user's wallet; returns the 18-decimal amount the trove receives. */
export async function prepareColl(branch: FelixBranch, amount: number, user: Address, { send, skip, client }: Ctx): Promise<bigint> {
  const b = FELIX.branches[branch];
  let coll: bigint;
  if (branch === "HYPE") {
    coll = parseUnits(amount.toFixed(8), 18);
    const have = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [user] });
    if (have >= coll) skip("wrap");
    else {
      const native = await client.getBalance({ address: user });
      if (native < coll - have) throw new Error(`Not enough HYPE on HyperEVM. Need ${formatUnits(coll - have, 18)} more.`);
      await send("wrap", { address: WHYPE, abi: wethAbi, functionName: "deposit", value: coll - have });
    }
  } else if (branch === "BTC") {
    const sats = parseUnits(amount.toFixed(8), 8);
    coll = sats * FEUBTC.scale;
    const wrapped = await client.readContract({ address: FEUBTC.address, abi: erc20Abi, functionName: "balanceOf", args: [user] });
    if (wrapped >= coll) { skip("a0"); skip("wrap"); }
    else {
      const need = sats - wrapped / FEUBTC.scale;
      const ubtc = await client.readContract({ address: FEUBTC.ubtc, abi: erc20Abi, functionName: "balanceOf", args: [user] });
      if (ubtc < need) throw new Error(`Not enough UBTC on HyperEVM. You have ${formatUnits(ubtc, 8)}.`);
      const al = await client.readContract({ address: FEUBTC.ubtc, abi: erc20Abi, functionName: "allowance", args: [user, FEUBTC.address] });
      if (al >= need) skip("a0"); else await send("a0", { address: FEUBTC.ubtc, abi: erc20Abi, functionName: "approve", args: [FEUBTC.address, need] });
      await send("wrap", { address: FEUBTC.address, abi: wrapperAbi, functionName: "deposit", args: [need] });
    }
  } else {
    coll = parseUnits(amount.toFixed(8), 18);
    const have = await client.readContract({ address: b.coll, abi: erc20Abi, functionName: "balanceOf", args: [user] });
    if (have < coll) throw new Error(`Not enough kHYPE on HyperEVM. You have ${formatUnits(have, 18)}.`);
  }
  const token = branch === "BTC" ? FEUBTC.address : b.coll;
  const al = await client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [user, b.bo] });
  if (al >= coll) skip("approve"); else await send("approve", { address: token, abi: erc20Abi, functionName: "approve", args: [b.bo, coll] });
  return coll;
}

/** After withdrawing collateral, turn the wrapper token back into what the user deposited. */
export const unwrapSteps = (branch: FelixBranch) => (branch === "HYPE" ? [{ key: "unwrap", label: "Unwrap to HYPE" }] : branch === "BTC" ? [{ key: "unwrap", label: "Unwrap to UBTC" }] : []);
export async function unwrapColl(branch: FelixBranch, before: bigint, user: Address, { send, client }: Ctx) {
  if (branch === "kHYPE") return;
  const token = branch === "BTC" ? FEUBTC.address : WHYPE;
  const after = await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [user] });
  let got = after - before;
  if (branch === "BTC") got -= got % FEUBTC.scale; // wrapper only redeems whole UBTC units
  if (got <= 0n) return;
  await send("unwrap", branch === "BTC" ? { address: FEUBTC.address, abi: wrapperAbi, functionName: "withdraw", args: [got] } : { address: WHYPE, abi: wethAbi, functionName: "withdraw", args: [got] });
}
export const balanceToken = (branch: FelixBranch) => (branch === "BTC" ? FEUBTC.address : FELIX.branches[branch].coll);
