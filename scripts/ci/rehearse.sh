#!/usr/bin/env bash
# Deploy rehearsal on local forks, as on deploy day but with nothing sent anywhere real:
#   1. HyperEVM fork (:8547): every HyperEVM contract via deployAll.js --rehearse
#   2. Elysium fork (:8546, real chain id 99901): the risk oracle, then one real post through lib/riskOracle.ts
# Uses Hardhat's public test account #0 as deployer and updater; it only ever exists on these forks.
set -euo pipefail
cd "$(dirname "$0")/../.."
TEST_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
up() { for i in $(seq 1 60); do curl -s -m 5 "localhost:$1" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' | grep -q result && return 0; sleep 2; done; echo "fork on :$1 did not start"; tail -20 "$2"; return 1; }

HE=${HYPEREVM_FORK_RPC:-https://rpc.hypurrscan.io}
(cd contracts && FORK_CHAIN_ID=999 nohup npx hardhat node --fork "$HE" --port 8547 > ../rehearse-hyperevm.log 2>&1 &)
(cd contracts && FORK_CHAIN_ID=99901 nohup npx hardhat node --fork "${ELYSIUM_FORK_RPC:-https://rpc.elysium.kinetiq.xyz}" --port 8546 > ../rehearse-elysium.log 2>&1 &)
up 8547 rehearse-hyperevm.log; up 8546 rehearse-elysium.log

echo "== HyperEVM rehearsal"
(cd contracts && LOCAL_RPC=http://127.0.0.1:8547 node scripts/deployAll.js --network localhost)
echo "== Elysium rehearsal"
(cd contracts && LOCAL_RPC=http://127.0.0.1:8546 node scripts/deployAll.js --network localhost --rehearse elysium)
ORACLE=$(node -e 'console.log(Object.values(require("./contracts/deployments/rehearsal-elysium.json"))[0].address)')
NEXT_PUBLIC_RISK_ORACLE=$ORACLE ELYSIUM_RPC=http://127.0.0.1:8546 ORACLE_UPDATER_KEY=$TEST_KEY npx tsx scripts/rehearsePost.mts
