"use client";
import { useState } from "react";
import { useAccount, useChainId, useConfig, usePublicClient, useSendTransaction, useSwitchChain, useWriteContract } from "wagmi";
import { getCapabilities, sendCalls, waitForCallsStatus } from "@wagmi/core";
import { logActivity } from "./activity";
import { track } from "./track";
import { encodeFunctionData, type Abi, type Hash } from "viem";
import { hyperEvm } from "@/lib/chains";

export type StepState = "idle" | "active" | "done" | "skip" | "error";
export type Step = { key: string; label: string; state: StepState; hash?: Hash; preview?: string };

const fmt = (n: number) => { const a = Math.abs(n); return `${n > 0 ? "+" : "−"}${a >= 1000 ? a.toLocaleString(undefined, { maximumFractionDigits: 0 }) : a >= 1 ? a.toLocaleString(undefined, { maximumFractionDigits: 4 }) : a.toPrecision(3)}`; };

/** Dry-run on HyperEVM before the wallet opens: a summary of balance changes, or an error if it would revert. */
async function preview(from: string, to: string, data: string, value?: bigint): Promise<{ text?: string; fail?: string }> {
  try {
    const r = await fetch("/api/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, to, data, value: (value ?? 0n).toString() }), signal: AbortSignal.timeout(9000) });
    const j = (await r.json()) as { ok: boolean | null; error?: string; changes?: { symbol: string; amount: number }[] };
    if (j.ok === false) return { fail: j.error };
    if (j.ok && j.changes) return { text: j.changes.length ? `Preview: ${j.changes.map((c) => `${fmt(c.amount)} ${c.symbol}`).join(", ")}` : "Preview: no token balance change in your wallet" };
  } catch { /* simulator unavailable: never block */ }
  return {};
}

type Call = { key: string; to: `0x${string}`; data: `0x${string}`; value?: bigint };

/** Dry-run of a whole bundle in one simulated block: later calls see earlier ones (an approve, then the action). */
async function previewBatch(from: string, calls: Call[]): Promise<{ text?: string; fail?: string }> {
  try {
    const r = await fetch("/api/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, calls: calls.map((c) => ({ to: c.to, data: c.data, value: (c.value ?? 0n).toString() })) }), signal: AbortSignal.timeout(9000) });
    const j = (await r.json()) as { ok: boolean | null; error?: string; changes?: { symbol: string; amount: number }[] };
    if (j.ok === false) return { fail: j.error };
    if (j.ok && j.changes) return { text: j.changes.length ? `Preview of all steps: ${j.changes.map((c) => `${fmt(c.amount)} ${c.symbol}`).join(", ")}` : "Preview: no token balance change in your wallet" };
  } catch { /* never block */ }
  return {};
}

/** EIP-5792: true when the connected wallet can run several calls atomically on this chain (smart accounts, 7702). */
async function canBatch(config: ReturnType<typeof useConfig>, chainId: number) {
  try {
    const c = (await getCapabilities(config, { chainId })) as { atomic?: { status?: string }; atomicBatch?: { supported?: boolean } } | undefined;
    return c?.atomic?.status === "supported" || c?.atomic?.status === "ready" || c?.atomicBatch?.supported === true;
  } catch { return false; }
}

/** Runs a list of wallet transactions on HyperEVM one by one, tracking each step for the UI. */
export function useSteps(chain: number = hyperEvm.id, feature = "other") {
  const chainId = useChainId();
  const { address } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const config = useConfig();
  const [batched, setBatched] = useState(false);
  const client = usePublicClient({ chainId: chain });
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const set = (key: string, patch: Partial<Step>) => setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  /**
   * `opts.batch`: the body only reads chain state that its own earlier steps do not change, so its steps may be
   * queued and signed together. When the wallet supports EIP-5792 atomic batches, they go out as one prompt with one
   * simulation of the whole bundle; otherwise (or if the wallet refuses the bundle) they run one by one as before.
   */
  async function run(plan: { key: string; label: string }[], body: (ctx: { send: (key: string, req: Record<string, unknown>) => Promise<Hash>; sendRaw: (key: string, tx: { to: `0x${string}`; data: `0x${string}`; value?: bigint }) => Promise<Hash>; skip: (key: string) => void; client: NonNullable<typeof client> }) => Promise<void>, usdOf?: () => number | undefined, opts?: { batch?: boolean }) {
    if (!client) return false;
    setError(null); setRunning(true); setBatched(false);
    let sentAny = false;
    setSteps(plan.map((p) => ({ ...p, state: "idle" })));
    let current = plan[0]?.key;
    // Block a step only when it fails before anything was sent in this run. Right after an earlier step, the
    // simulator can still be a block behind (e.g. an approval just landed), so then it only warns.
    const check = async (key: string, from: string, to: string, data: string, value?: bigint) => {
      let pv = await preview(from, to, data, value);
      if (pv.fail && sentAny) { await new Promise((r) => setTimeout(r, 2500)); pv = await preview(from, to, data, value); }
      if (pv.fail && !sentAny) throw new Error(`Simulation says this step would fail (${pv.fail}). Nothing was sent.`);
      set(key, { preview: pv.fail ? `Simulation warning: ${pv.fail}` : pv.text });
    };
    const label = (key: string) => plan.find((p) => p.key === key)?.label ?? key;
    const queue: Call[] = [];
    try {
      if (chainId !== chain) await switchChainAsync({ chainId: chain });
      const defer = !!opts?.batch && !!address && plan.length > 1 && (await canBatch(config, chain));
      const sendOne = async (key: string, t: { to: `0x${string}`; data: `0x${string}`; value?: bigint }) => {
        current = key; set(key, { state: "active" });
        if (chain === hyperEvm.id && address) await check(key, address, t.to, t.data, t.value);
        const hash = await sendTransactionAsync({ to: t.to, data: t.data, value: t.value ?? 0n, chainId: chain });
        set(key, { hash }); sentAny = true;
        logActivity(address, { hash, chainId: chain, label: label(key), time: Date.now() });
        const rc = await client.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("Transaction reverted");
        set(key, { state: "done" });
        return hash;
      };
      const enqueue = (key: string, t: { to: `0x${string}`; data: `0x${string}`; value?: bigint }) => {
        queue.push({ key, ...t });
        set(key, { state: "idle", preview: "Signed together with the other steps" });
        return Promise.resolve("0x" as Hash);
      };
      await body({
        client,
        skip: (key) => { current = key; set(key, { state: "skip" }); },
        ...(defer ? {
          sendRaw: (key: string, t: { to: `0x${string}`; data: `0x${string}`; value?: bigint }) => enqueue(key, t),
          send: (key: string, req: Record<string, unknown>) => enqueue(key, { to: req.address as `0x${string}`, data: encodeFunctionData({ abi: req.abi as Abi, functionName: req.functionName as string, args: (req.args as unknown[]) ?? [] }), value: req.value as bigint | undefined })
        } : {}),
        ...(defer ? {} : { sendRaw: async (key: string, t: { to: `0x${string}`; data: `0x${string}`; value?: bigint }) => {
          current = key; set(key, { state: "active" });
          if (chain === hyperEvm.id && address) {
            await check(key, address, t.to, t.data, t.value);
          }
          const hash = await sendTransactionAsync({ to: t.to, data: t.data, value: t.value ?? 0n, chainId: chain });
          set(key, { hash }); sentAny = true;
          logActivity(address, { hash, chainId: chain, label: plan.find((p) => p.key === key)?.label ?? key, time: Date.now() });
          const rc = await client.waitForTransactionReceipt({ hash });
          if (rc.status !== "success") throw new Error("Transaction reverted");
          set(key, { state: "done" });
          return hash;
        },
        send: async (key, req) => {
          current = key; set(key, { state: "active" });
          if (chain === hyperEvm.id && address) {
            let data: `0x${string}` | null = null;
            try { data = encodeFunctionData({ abi: req.abi as Abi, functionName: req.functionName as string, args: (req.args as unknown[]) ?? [] }); } catch { data = null; }
            if (data) {
              await check(key, address, req.address as string, data, req.value as bigint | undefined);
            }
          }
          const hash = await writeContractAsync({ ...req, chainId: chain } as unknown as Parameters<typeof writeContractAsync>[0]);
          set(key, { hash }); sentAny = true;
          logActivity(address, { hash, chainId: chain, label: plan.find((p) => p.key === key)?.label ?? key, time: Date.now() });
          const rc = await client.waitForTransactionReceipt({ hash });
          if (rc.status !== "success") throw new Error("Transaction reverted");
          set(key, { state: "done" });
          return hash;
        } })
      } as Parameters<typeof body>[0]);
      // Flush the queue: one wallet prompt for the whole bundle.
      if (queue.length === 1) await sendOne(queue[0].key, queue[0]);
      else if (queue.length > 1 && address) {
        current = queue[0].key;
        for (const c of queue) set(c.key, { state: "active" });
        const pv = await previewBatch(address, queue);
        if (pv.fail) throw new Error(`Simulation says this step would fail (${pv.fail}). Nothing was sent.`);
        if (pv.text) set(queue.at(-1)!.key, { preview: pv.text });
        let id: string | null = null;
        try {
          id = (await sendCalls(config, { chainId: chain, forceAtomic: true, calls: queue.map((c) => ({ to: c.to, data: c.data, value: c.value ?? 0n })) })).id;
        } catch (e) {
          if (/reject|denied/i.test(String((e as Error).message))) throw e;
          id = null; // wallet refused the bundle itself: fall back to one by one
        }
        if (id) {
          setBatched(true); sentAny = true;
          const st = await waitForCallsStatus(config, { id, timeout: 180_000 });
          const hashes = (st.receipts ?? []).map((r) => r.transactionHash);
          queue.forEach((c, i) => {
            const hash = hashes[i] ?? hashes[0];
            set(c.key, { hash, state: st.status === "success" ? "done" : "error" });
            if (hash && i === 0) logActivity(address, { hash, chainId: chain, label: queue.map((q) => label(q.key)).join(" + "), time: Date.now() });
          });
          if (st.status !== "success") throw new Error("Transaction reverted");
        } else {
          for (const c of queue) await sendOne(c.key, c);
        }
      }
      if (sentAny) track({ type: "tx", address, feature, usd: usdOf?.() });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/rejected|denied/i.test(msg) ? "You rejected the request in your wallet." : msg.split("\n")[0].slice(0, 220));
      if (current) set(current, { state: "error" });
      return false;
    } finally {
      setRunning(false);
    }
  }
  const done = steps.length > 0 && steps.every((s) => s.state === "done" || s.state === "skip");
  return { steps, error, running, done, batched, run, reset: () => { setSteps([]); setError(null); setBatched(false); } };
}
