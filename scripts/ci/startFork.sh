#!/usr/bin/env bash
# Start a HyperEVM fork on :8545, trying each upstream RPC until one answers (a private one first when the
# HYPEREVM_FORK_RPC secret is set, then the public ones), then step the fork clock forward so interest accrual never
# sees time go backwards. Fails only when no upstream works.
set -u
RPCS=()
[ -n "${HYPEREVM_FORK_RPC:-}" ] && RPCS+=("$HYPEREVM_FORK_RPC")
# hypurrscan first: the official endpoint rate-limits forks hard (seen 2026-12-01).
RPCS+=("https://rpc.hypurrscan.io" "https://hyperliquid.drpc.org" "https://rpc.hyperliquid.xyz/evm")
rpc() { curl -s -m 10 localhost:8545 -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}"; }
for u in "${RPCS[@]}"; do
  echo "fork: trying ${u%%\?*}"
  # Pin the fork to a block a few behind the head: Hardhat then keeps upstream reads on disk, so retries and repeated
  # reads in the same run hit its cache instead of the rate-limited RPC.
  head=$(curl -s -m 10 "$u" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' | sed -n 's/.*"result":"\(0x[0-9a-fA-F]*\)".*/\1/p')
  pin=()
  [ -n "$head" ] && pin=(--fork-block-number $(( head - 3 ))) && echo "fork: pinned at block $(( head - 3 ))"
  (cd contracts && nohup npx hardhat node --fork "$u" "${pin[@]}" --port 8545 > ../hardhat.log 2>&1 &)
  for i in $(seq 1 45); do
    if rpc eth_blockNumber '[]' | grep -q '"result"'; then
      # A real read through the fork proves the upstream serves state, not just that the node started.
      if rpc eth_getBalance '["0x68e37dE8d93d3496ae143F2E900490f6280C57cD","latest"]' | grep -q '"result"'; then
        rpc evm_increaseTime '[120]' > /dev/null; rpc evm_mine '[]' > /dev/null
        echo "fork: up on ${u%%\?*}"; exit 0
      fi
    fi
    sleep 2
  done
  echo "fork: ${u%%\?*} did not answer"; pkill -f "hardhat node" || true; sleep 2
done
echo "fork: no upstream RPC worked"; tail -n 40 hardhat.log; exit 1
