# AmphoraMarket — audit readiness pack

This document is written for an independent security reviewer. It describes what is in scope,
what the contract must guarantee, who can do what, and what has already been checked.

## Scope

| File | nSLOC (approx.) | Notes |
|---|---|---|
| `src/AmphoraMarket.sol` | ~270 | Isolated lending market. |
| `src/HyperCorePriceFeed.sol` | ~70 | `HyperCorePriceFeed` (HyperCore oracle precompile) and `LstPriceFeed` (kHYPE = HYPE x redemption rate). |
| `src/AmphoraMorphoSwap.sol` | ~150 | One-transaction Morpho Blue tools via Morpho flash loan + KyberSwap router: collateral swap between markets, leverage, and close-with-collateral. Users grant it Morpho authorization for the duration of the swap. Key properties: every Morpho action is on behalf of the `swapCollateral` caller only; the flash-loan callback only runs while that call is active; no balances persist; the router target is immutable. Fork test: `scripts/forkMorphoSwap.js`. |
| `src/mocks/Mocks.sol` | — | Test-only token and price feed. Out of scope. |

Compiler `0.8.24` (cancun), OpenZeppelin Contracts 5.x (`SafeERC20`, `ReentrancyGuard`, `Math`).
No proxies, no upgradeability, no external calls other than the two ERC-20 tokens and the price feed.

### Price feeds

`HyperCorePriceFeed` reads HyperCore's oracle price (precompile `0x…0807`) and mark price (`0x…0806`) for one perp
index. Prices carry `6 − szDecimals` decimals; the feed scales them to raw loan-token units × 1e18, assuming the
loan token is a $1 stablecoin. If oracle and mark differ by more than `maxDeviationBps`, or either is zero, it returns
`updatedAt = 0`, which AmphoraMarket treats as stale: borrows, collateral withdrawals with debt and liquidations pause
until they agree. Verified against mainnet precompiles via `eth_call` (HYPE index 159, BTC index 0).

`LstPriceFeed` prices kHYPE as the HYPE feed × Kinetiq's `kHYPEToHYPE` redemption rate, with a sanity range. It does
**not** see a DEX depeg of kHYPE; the kHYPE market must use a conservative LTV (Amphora's engine applies a 0.9 haircut).

## What the market does

One loan token (e.g. USDC) and one collateral token (e.g. WHYPE). Lenders supply the loan token
for shares; borrowers post collateral and borrow up to `ltvBps`. Positions above
`liqThresholdBps` can be liquidated up to 50% of the debt per call with a 5% bonus. Interest
follows a kinked curve (8% APR at 80% utilization, 100% at full) and 10% goes to `reserves`.

`ltvBps` comes from Amphora's off-chain risk engine, which sets limits from live HyperCore
order-book depth. On-chain, that engine can only make the market **safer** instantly.

## Roles and powers

| Role | Can | Cannot |
|---|---|---|
| `owner` | Queue LTV/threshold increases (24 h timelock), set supply cap, set guardian/keeper, withdraw `reserves`, propose a new owner | Touch user balances, change the price feed, skip the timelock, raise LTV above 70% |
| `pendingOwner` | Accept ownership | — |
| `guardian` | Pause / unpause new supply, collateral deposits and borrows | Block `withdraw`, `repay`, `withdrawCollateral` or `liquidate` |
| `riskKeeper` | Lower LTV and threshold instantly (also cancels a queued increase) | Raise anything |
| Anyone | `accrue`, `liquidate` unhealthy positions, `repay` for any user | — |

The price feed and both tokens are `immutable`. Ownership moves in two steps.

## Invariants

These are asserted after **every** step of the stateful fuzzing suite (`test/Invariants.test.js`):

1. Sum of `supplyShares[u]` equals `totalSupplyShares`.
2. Sum of `borrowShares[u]` equals `totalBorrowShares`.
3. Collateral token balance of the market equals the sum of `collateral[u]`.
4. Loan-token cash ≥ `totalSupplyAssets + reserves − totalBorrowAssets`.
5. |Σ `debtOf(u)` − `totalBorrowAssets`| ≤ number of users + 1 (rounding only).
6. Σ `supplyBalanceOf(u)` ≤ `totalSupplyAssets`.
7. `ltvBps < liqThresholdBps` and `ltvBps ≤ 7000` at all times.

Properties checked on the action that just ran:

- A successful `borrow` or `withdrawCollateral` never leaves the account above `ltvBps`.
- `liquidate` only succeeds on an account that was unhealthy, and always reduces its debt.
- While paused, `supply` reverts and `repay` still succeeds.
- The risk keeper can never raise LTV.

## What has been run

| Check | Result |
|---|---|
| Unit tests (`test/AmphoraMarket.test.js`, `test/PriceFeed.test.js`) | 19 passing |
| Stateful fuzzing, 10 seeds × 500 random actions (`FUZZ_SEEDS=1..10 FUZZ_STEPS=500`) | All invariants hold; 30 successful liquidations exercised |
| Slither 0.11 (all detectors, dependencies excluded) | No findings in `AmphoraMarket.sol` after fixes below. Remaining results are inside OpenZeppelin `Math` |

Fixed during self-review:

- Ownership moved to a two-step `proposeOwner` / `acceptOwnership`.
- A price stamped in the future is now treated as stale instead of reverting with a panic.
- Zero addresses are rejected for tokens, feed and owner at deployment.
- `priceFeed` made immutable; `withdrawReserves` emits an event; `RolesSet` indexes the owner.

## Known risks and design choices for the reviewer

- **Oracle.** The market trusts `IPriceFeed.latestPrice()` (price of one whole collateral token in
  raw loan-token units × 1e18). A stale feed (>1 h, or the deviation guard tripping) blocks borrows,
  collateral withdrawals with debt, and liquidations; repay and lender withdrawals keep working.
  Pausing liquidations during an oracle/mark dislocation is a deliberate trade-off for review.
- **Stablecoin peg.** The feeds price collateral in USD and assume the loan token is worth $1.
- **Bad debt** is socialized across lenders only when a liquidation exhausts the collateral.
  There is no insurance fund; `reserves` are not used automatically.
- **Liquidation incentives at small sizes.** No minimum position size; dust positions may not be
  worth liquidating. A minimum borrow is a candidate change.
- **Token assumptions.** Standard ERC-20s only. Fee-on-transfer, rebasing and ERC-777 tokens are
  not supported and must not be listed.
- **Interest accrues while paused.** Borrowers can always repay to stop it.
- **Rounding** favours the protocol: supply shares round down on deposit and up on withdrawal;
  debt shares round up on borrow and down on partial repay. Virtual shares (1e6) and a virtual
  asset (1) blunt first-depositor inflation.

## Run it yourself

```bash
cd contracts
npm install --legacy-peer-deps
npx hardhat test                                   # unit + default fuzz (4 seeds x 200 steps)
FUZZ_SEEDS=1,2,3,4,5,6,7,8,9,10 FUZZ_STEPS=500 npx hardhat test test/Invariants.test.js
pip install slither-analyzer solc-select && solc-select install 0.8.24 && solc-select use 0.8.24
slither src/AmphoraMarket.sol --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/" --exclude-dependencies
```

## Deployment gate

`scripts/deploy.js` refuses to run unless `I_HAVE_A_SECURITY_REVIEW=yes` is set. That flag is to be
set only after an independent review of the market and price feed contracts.
