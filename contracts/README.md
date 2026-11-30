# Amphora contracts

`AmphoraMarket` is an isolated lending market (one loan token, one collateral token) whose
loan-to-value comes from Amphora's depth-aware risk engine.

**Status: guarded, not deployed.** These contracts must pass an independent security review
before any deployment. The deploy script refuses to run without an explicit review flag.

## Design

- **Depth-aware limits.** `ltvBps` / `liqThresholdBps` mirror the risk engine. The risk keeper can
  only *lower* them, instantly. Raising them goes through a 24-hour timelock owned by `owner`.
- **Hard caps.** LTV can never exceed 70%. Supplies are capped by `supplyCap`.
- **Always exit.** `withdraw`, `repay`, `withdrawCollateral` and `liquidate` keep working while paused.
- **Liquidations.** Up to 50% of a position per call, 5% bonus. Debt left without collateral is
  socialized across lenders.
- **Oracle safety.** Prices older than 1 hour revert.
- **Share inflation.** Virtual shares/assets make first-depositor donation attacks unprofitable.
- **Interest.** Kinked model: 8% APR at 80% utilization, up to 100% APR at full utilization. 10% of
  interest goes to reserves.

## Security

See [`AUDIT.md`](./AUDIT.md) for roles, invariants, test results and known risks, and
[`../SECURITY.md`](../SECURITY.md) to report a vulnerability.

- **Two-step ownership.** `proposeOwner` then `acceptOwnership`. The price feed is immutable.

## Develop

```bash
npm install --legacy-peer-deps
npx hardhat test
# longer fuzz campaign
FUZZ_SEEDS=1,2,3,4,5,6,7,8,9,10 FUZZ_STEPS=500 npx hardhat test test/Invariants.test.js
```

## Deploy everything in one command

`scripts/deployAll.js` deploys every HyperEVM contract (or the risk oracle on Elysium), records addresses and constructor
arguments in `deployments/<network>.json`, verifies the source through the Etherscan v2 API and writes the addresses to
the Vercel project's environment. It is resumable: anything already recorded is skipped.

```bash
# Rehearsal on a fork, no real funds
npx hardhat node --fork https://rpc.hyperliquid.xyz/evm
node scripts/deployAll.js --network localhost

# Real deploy
DEPLOYER_KEY=0x… KEEPER=0x… BENEFICIARY=0x… CONFIRM=yes ETHERSCAN_API_KEY=… VERCEL_TOKEN=… \
  node scripts/deployAll.js --network hyperevm
DEPLOYER_KEY=0x… UPDATER=0x… node scripts/deployAll.js --network elysium
```

## Hand ownership to the Safe

```bash
# 1. Propose the Safe on every contract (checks it is a Safe with threshold ≥ 2)
DEPLOYER_KEY=0x… SAFE=0xYourSafe node scripts/handover.js --network hyperevm
# 2. In the Safe: Apps → Transaction Builder → load deployments/hyperevm-accept-ownership.json → sign the batch
# 3. Confirm
SAFE=0xYourSafe node scripts/handover.js --network hyperevm --check
```

Then set `EXPECTED_OWNER` to the Safe in Vercel so the role watcher on /status checks it. While a transfer is
pending, /status shows "ownership transfer pending" for each contract until the Safe accepts.
