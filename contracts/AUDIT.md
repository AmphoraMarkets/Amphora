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

## AmphoraMorphoSwap self-review

Status: **unaudited, not deployed.** The UI for it stays behind `NEXT_PUBLIC_MORPHO_SWAP`.

### Checks run

| Check | Result |
|---|---|
| Unit + attack tests (`test/MorphoSwap.test.js`, mock Morpho with share accounting, LLTV check and authorization; hostile router modes) | 17 passing |
| Randomized campaign, 3 seeds × 400 runs of leverage / swapCollateral / close with random sizes, prices, interest drift and slippage (`FUZZ_RUNS=400 FUZZ_SEED=…`) | All invariants hold; ~50% of runs revert on purpose (unsafe inputs) and leave no state behind |
| Slither 0.11, all detectors | No high or medium findings left that apply; triage below |
| Mainnet-fork run against real Morpho + KyberSwap (`scripts/forkMorphoSwap.js`) | Swap, leverage and close succeed on HyperEVM state |

Invariants asserted after every fuzz step: the helper ends with zero balance of every token and zero
router allowance; the flash loan is always repaid (Morpho's loan-token cash moves only by real debt
change); no position other than the caller's changes; every position the helper touched passes the
LLTV check.

### Attack scenarios tested

| Scenario | Outcome |
|---|---|
| Anyone calls `onMorphoFlashLoan` directly | `NotMorpho` |
| Morpho calls the callback with no operation running | `NotActive` |
| Attacker calls `close` / `swapCollateral` / `leverage` while a victim has authorized the helper | Every Morpho action is on behalf of `msg.sender`; attacker gets `NoDebt` or Morpho's health revert, the victim's position is unchanged |
| Hostile router re-enters `close`, `leverage` or `swapCollateral` mid-swap | Blocked by the `user` lock (`Busy`), outer operation completes normally |
| Router tries to pull more than the swap amount | Allowance is exact, transfer fails, whole operation reverts (`SwapFailed`) |
| Swap reverts, or returns less than the minimum | `SwapFailed` / `TooLittleOut`, nothing changes |
| Close whose swap output does not cover the debt | Flash-loan repayment fails, whole transaction reverts |
| Swap into a collateral worth too little for the debt | Morpho's own health check on `borrow` reverts |
| Tokens donated to the helper | Swept to the next caller; never stuck, never usable against a user |
| USDT-style loan token (no return values, zero-first approvals) | Works: approvals go through `_approve`, which resets to zero and retries |

### Fixed during this review

- The lock (`user = msg.sender`) is now set before any external call in all three entry points
  (before, `swapCollateral` and `close` read Morpho state and `leverage` pulled tokens first).
- All `approve` calls go through `_approve`, which tolerates tokens that return nothing and
  tokens that refuse non-zero to non-zero allowance changes.
- Constructor rejects zero addresses for Morpho and the router.

### Slither triage (remaining results)

- `reentrancy-balance`, `reentrancy-no-eth`, `reentrancy-benign`, `reentrancy-events`: the external calls
  are to Morpho (trusted, the protocol the helper serves) and to the immutable router, while the
  `user` lock is held; balance deltas are taken around the router call by design. Accepted.
- `unused-return` on Morpho `repay` / `borrow` / `position` tuple members: the helper repays by
  shares and borrows exact assets, so the returned pair carries nothing it needs. Accepted.
- `low-level-calls`: the router call and the safe-token helpers are intentional.
- `incorrect-equality` (`b == 0` in `_sweep`): an early return, not a security check.
- `events-maths`, `naming-convention`: style.

### Known risks for the reviewer

- **Router trust.** The router address is immutable (KyberSwap MetaAggregationRouterV2), and the
  helper only gives it an exact allowance for the duration of one call. A compromised router could
  return bad output, which the `minOut` guard and Morpho's health check bound.
- **Authorization window.** Users must `setAuthorization(helper, true)`; the app bundles a revoke
  right after. While authorized, only the user themself can trigger actions on their position.
- **Leftover dust** of the source collateral or loan token is returned to the caller in the same call.
- **Not supported:** fee-on-transfer and rebasing tokens as collateral or loan token.

## AmphoraPreLiquidator self-review

Status: **unaudited, not deployed.** A keeper for Morpho pre-liquidations ("soft liquidation") that users opt into
per loan. It holds no user funds and no allowance from users; it only calls Morpho's audited PreLiquidation contracts.

| Check | Result |
|---|---|
| Unit + attack tests (`test/PreLiquidator.test.js`) | 9 passing: profit and sweep, keeper-only entry, unprofitable runs refused, swap shortfall reverts, callback only from the active PreLiquidation, failing and re-entering router, owner-only admin |
| Mainnet-fork run (`scripts/forkKeeper.mts`, in CI) | A kHYPE/USDC loan at 75.5% LTV (soft line 72.7%, LLTV 77%) is found by the keeper, simulated and pre-liquidated: debt −16%, collateral −13%, bonus paid to the beneficiary |
| Slither | No high or medium findings that apply (same reentrancy/low-level-call triage as the Morpho helper: trusted PreLiquidation and immutable router, lock held) |

Risks: the keeper key can only start runs that must end with `minProfit` in the loan token; a wrong swap reverts
the whole transaction. The owner can change keeper and beneficiary.

## AmphoraProtector self-review

Auto-protect for Morpho borrowers. The borrower stores, on-chain, a trigger LTV, a target LTV and a maximum slippage
for one market; the keeper may then deleverage that loan, and only within those settings.

- **Who can act:** only `keeper` calls `protect`; only the owner changes the keeper. Settings are written by the
  borrower alone (`configs[msg.sender]`), and `cancel` removes them. Morpho authorization of the contract is required
  and can be revoked at any time.
- **When:** `protect` reverts unless the loan's LTV, at the market's own oracle after `accrueInterest`, is at or
  above the trigger. Settings must keep the trigger below LLTV and at least 5 points above the target, target ≥ 10%,
  slippage 0 < s ≤ 5%.
- **How much:** after the run the LTV must be within ±2 points of the target (`OutsideTarget`), so the keeper can
  neither sell much more collateral than needed nor do a token run that leaves the loan exposed.
- **At what price:** swap proceeds must be ≥ oracle value of the collateral sold × (1 − slippage) and ≥ the flash
  loan (`TooLittleOut`). Only the fixed router is called; its approval is exactly the collateral withdrawn and reset
  to zero afterwards.
- **Funds:** the flash loan is repaid by Morpho pulling it back; any extra proceeds repay more debt (shares rounded
  down so the assets pulled never exceed the extra) and anything left is swept to the borrower. No balance stays.
- **Reentrancy:** `run_.user` is set before any external call and checked on entry; `onMorphoFlashLoan` accepts only
  Morpho and only while a run is active. A re-entering router cannot start another run (tested).
- **Tests:** 12 unit tests (`test/Protector.test.js`: target band, trigger, cancel, slippage, keeper-only, settings
  bounds, callback access, reentrancy, failing router, USDT-style token, admin) and a fork test
  (`scripts/forkProtector.mts`: a real kHYPE/USDC loan at 74% brought to 60.0% through KyberSwap). Slither: only the
  same accepted classes as AmphoraMorphoSwap (low-level calls for non-standard tokens, state cleared after the flash
  loan under the lock).
- **Residual risks:** the oracle defines "price"; a manipulated or stale oracle could trigger a sale, but only within
  the borrower's own slippage bound and only down to the borrower's own target. The keeper runs every 5 minutes, so a
  fast crash can still reach liquidation first.

## AmphoraRefinancer self-review

Auto-refinance between Morpho markets the borrower approved. No router and no swap: the same collateral moves.

- **Who can act:** only `keeper` calls `refinance`; borrowers alone write their rule and market set (`setRule`
  replaces the set; `cancel` clears it). Morpho authorization is required and revocable.
- **Which markets:** both source and destination must be in the borrower's approved set, differ, and share loan and
  collateral token (`NotApproved`, `Mismatch`).
- **Only when cheaper:** the destination's IRM rate *with this debt added* (`borrowRateView` on a copy of the market
  state with `totalBorrowAssets + debt`) plus the borrower's gap must not exceed the source's rate now
  (`NotCheaper`). Interest is accrued on both markets first.
- **Only within the borrower's risk limit:** after the move the LTV at the destination oracle must be ≤ `maxLtvBps`
  (`LtvTooHigh`), and Morpho's own LLTV check applies to the new borrow.
- **Whole position:** the old market must end with zero borrow shares and zero collateral; the flash loan is repaid
  by Morpho pulling it back from the new borrow; dust is swept to the borrower.
- **Reentrancy:** `user` is set before any external call; the callback accepts only Morpho during a run.
- **Tests:** 12 unit tests (`test/Refinancer.test.js`, including the rate-after-debt case and the LLTV case) and a
  fork test (`scripts/forkRefinancer.mts`: a real WHYPE/USDC loan moved from the 77% market at 5.15% APR to the
  62.5% market at 2.58% through Morpho's live AdaptiveCurveIrm). Slither: same accepted classes as the other helpers.
- **Residual risks:** a cheaper market can have a lower LLTV, leaving less room before liquidation; the borrower
  limits this with `maxLtvBps` and by which markets they approve. Rates can change right after a move; the gap
  avoids moving back and forth on noise.

## AmphoraLiquidator self-review

Amphora's own Morpho liquidator; the liquidation bonus is protocol revenue. Same shape as AmphoraPreLiquidator.

- **Who:** only `keeper` calls `run`; only the owner changes keeper, beneficiary or owner.
- **Capital:** none. Morpho sends the seized collateral, calls `onMorphoLiquidate`, then pulls the repayment; the
  swap through the fixed router must cover it or the whole transaction reverts.
- **Callback:** accepted only from Morpho and only while `active` (the run's collateral token, set before the
  external call) is non-zero; a re-entering router cannot start another run (tested).
- **Profit floor:** `minProfit` in loan token must remain after repayment (`TooLittleProfit`).
- **Allowances and balances:** router allowance is the seized balance and reset to zero; Morpho's allowance is reset
  to zero after the run; loan and collateral balances are swept to the beneficiary in the same transaction.
- **Morpho enforces** that the position is unhealthy and caps the repayment at the debt.
- **Tests:** 9 unit tests (`test/Liquidator.test.js`, with Morpho's liquidation incentive formula in the mock) and a
  fork test (`scripts/forkLiquidator.mts`: a real kHYPE/USDC loan pushed past 77% by interest, liquidated through
  KyberSwap, bonus paid to the treasury). Slither: same accepted classes as the other keepers.

## AmphoraStops self-review

Stop-loss and take-profit that close a Morpho position when the market oracle reaches the borrower's price.

- **Who:** only `keeper` calls `execute`; orders are written by the borrower for themselves only, `cancel` removes
  them, and each order is deleted when it runs (one use). Morpho authorization is required and revocable.
- **When:** the market's own oracle must be at or below the stop, or at or above the take-profit (`NotTriggered`);
  take must be above stop; slippage 0 < s ≤ 5%.
- **At what price:** the sale of all collateral must return at least oracle value × (1 − slippage) and at least the
  flash loan (`TooLittleOut`); only the fixed router is called and its allowance is reset.
- **Whole position:** debt repaid by shares, all collateral withdrawn and sold; whatever is left is sent to the
  borrower in the loan token, and any unsold collateral dust back to them.
- **Reentrancy:** `user` is set before any external call; the callback is Morpho-only during a run (tested with a
  re-entering router); a failing router reverts everything and the order survives.
- **Tests:** 13 unit tests (`test/Stops.test.js`) and a fork test (`scripts/forkStops.mts`: a real kHYPE/USDC loan at
  50% LTV closed by a hit stop, about 3,400 USDC returned to the borrower). Slither: same accepted classes as the other
  helpers, plus a conservative rounding (divide before multiply) in the slippage floor.
- **Residual risks:** the oracle can lag the market and the keeper runs every 5 minutes, so a gap can pass the stop;
  the order then still executes at the next check if the sale fits the slippage, otherwise it waits.

## AmphoraAaveGuard self-review

Auto-protect and stop-loss / take-profit for HyperLend and HypurrFi (Aave v3 forks), one collateral and one debt
asset per guard.

- **Access:** only `keeper` calls `protect` / `close`; guards are written by the borrower for themselves; only pools
  the owner whitelisted (with their data provider) are accepted. The borrower approves the guard on their collateral
  aToken; turning the guard off in the app also revokes that approval.
- **Flash loans:** from the pool itself (`flashLoanSimple`); the callback requires the pool of the active run as
  sender, this contract as initiator and the run's debt asset, and only while a run is active.
- **Protect:** only at or under `triggerHf` (pool's own health factor); after the run the health factor must be within
  ±0.1 of `targetHf` (`OutsideTarget`), so the keeper cannot over-sell.
- **Close:** only when the pool oracle price is at or below `stopPrice` or at or above `takePrice`; repays the whole
  variable debt in that asset, withdraws all of that collateral, one use.
- **Price:** the sale must return ≥ oracle value × (1 − slippage), converting with the pool oracle and token decimals,
  and ≥ flash amount + premium (`TooLittleOut`). Extra proceeds in a protect run repay more debt.
- **Funds:** router allowance reset; debt and collateral balances swept to the borrower; nothing held between runs.
- **Tests:** 14 unit tests (`test/AaveGuard.test.js` with an Aave pool mock incl. health factor and flash premium)
  and a fork test (`scripts/forkAaveGuard.mts`: a real HyperLend WHYPE→USDC loan at health 1.30 protected to 1.605,
  then closed by a stop with about 5,064 USDC returned). Slither: same accepted classes as the other helpers.
- **Limits:** the borrower's other debts still count toward health, so a close that would leave other debt
  under-collateralized reverts in the pool and the guard waits.

## Run it yourself

```bash
cd contracts
npm install --legacy-peer-deps
npx hardhat test                                   # unit + default fuzz (4 seeds x 200 steps)
FUZZ_SEEDS=1,2,3,4,5,6,7,8,9,10 FUZZ_STEPS=500 npx hardhat test test/Invariants.test.js
pip install slither-analyzer solc-select && solc-select install 0.8.24 && solc-select use 0.8.24
slither src/AmphoraMarket.sol --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/" --exclude-dependencies
FUZZ_RUNS=400 FUZZ_SEED=99 npx hardhat test test/MorphoSwap.test.js
slither src/AmphoraMorphoSwap.sol
```

## Deployment gate

`scripts/deploy.js` refuses to run unless `I_HAVE_A_SECURITY_REVIEW=yes` is set. That flag is to be
set only after an independent review of the market and price feed contracts.

## AmphoraMigrator self-review

- **What it does:** three one-transaction loan moves funded by Morpho's free flash loan: `morphoDebtSwap` (same
  collateral, new loan token on Morpho), `aaveDebtSwap` (repay one debt asset, borrow another in a whitelisted
  HyperLend / HypurrFi pool) and `aaveToMorpho` (carry one collateral and its debt from a whitelisted pool into a Morpho
  market with the same pair, no swap).
- **Who it acts for:** only `msg.sender`. Every Morpho call is `onBehalf = msg.sender` (needs their
  `setAuthorization`), the Aave borrow is `onBehalfOf = msg.sender` (needs their own `approveDelegation` for an exact
  amount) and the aToken pull is `transferFrom(msg.sender)`. A third party cannot move someone else's loan: it has no
  debt of its own (`NoDebt`), and the approvals belong to the owner of the loan.
- **Slippage:** the caller fixes the new debt (`maxBorrow`); the swap of exactly that amount must cover the whole old
  debt (`Shortfall`) or the transaction reverts. Surplus goes back to the caller in the old token.
- **Locking:** `run_.user` is set before any external call and cleared after; a reentering router cannot start a
  second operation (`Busy`, tested). The flash callback checks `msg.sender == MORPHO` and an active run.
- **Router:** calldata only ever goes to the fixed KyberSwap router; allowances to it are reset to zero after use.
- **Pools:** only owner-whitelisted Aave pools and their data providers (debt and aToken addresses come from there,
  never from the caller).
- **Balances:** `_end` sweeps every touched token back to the caller; tests check the contract ends empty.
- **Residual risks:** a user who leaves Morpho authorization or a large aToken approval on after use trusts this
  contract's code with that position (the UI revokes Morpho authorization in the last step). Interest accrued between
  the read and the transaction is covered by a 0.05% cushion in the sizing helper.
- **Felix moves (`morphoToFelix`, `aaveToFelix`):** the old loan is closed as above, its collateral opens a trove with
  `_owner = msg.sender` and the caller as add and remove manager and receiver; the borrowed feUSD (minted to this
  contract) is sold for the old debt and must cover it. Only owner-whitelisted branches whose collateral equals the
  loan's collateral. feUSD liquidity is thin, so the UI blocks a move when the swap costs over 3%.
- **Tests:** 19 unit tests (`test/Migrator.test.js`, incl. USDT-style tokens, delegation, reentrancy, short swaps, Felix
  moves against a Felix mock) and a fork test (`scripts/forkMigrator.mts`) on real HyperLend, Morpho and Felix: 4,700
  USDC → USD₮0 on HyperLend, moved to Morpho WHYPE/USD₮0, USD₮0 → USDC on Morpho, then into a Felix HYPE trove, each
  in one transaction with nothing left in the contract.

## AmphoraFelixGuard self-review

- **What it does:** auto-protect (partial deleverage to a target collateral ratio) and stop-loss / take-profit closes for
  Felix troves (Liquity V2 fork), HYPE and kHYPE branches. Runs on a free Morpho USDC flash loan because feUSD has no
  deep flash source: USDC → feUSD, repay (or close) as the trove's manager, collateral → USDC, repay the flash loan.
- **Roles:** the trove owner makes the guard its add manager and remove manager *with the guard itself as receiver*, so
  collateral taken out can only land in the guard, which pays everything to the trove owner at the end of the same
  transaction. `_start` re-checks both roles and that the NFT owner is still the address that set the guard (a sold
  trove voids its guard). Owner-only `setGuard` / `cancelGuard`; keeper-only runs; only owner-whitelisted branches.
- **Price checks (in the contract):** USDC → feUSD at ≥ 1:1 minus the owner's slippage; collateral → USDC at ≥ the
  branch's own `fetchPrice()` minus slippage; the flash loan must be covered (`Shortfall`). Protect must land the
  ratio within ±0.1 of the target (`OutsideTarget`). Slippage is capped at 5%.
- **Locking / router:** `run_.payee` set before the flash loan and cleared after; the callback only accepts Morpho and an
  active run. Calldata only goes to the fixed router; allowances reset to zero.
- **Residual risks:** feUSD liquidity is thin (a $20K USDC → feUSD swap cost ~14% on 30 Nov 2026), so large closes can be
  impossible within the owner's slippage; the UI shows today's cost. Felix's own min debt (1,000 feUSD) bounds
  protect. Transactions use 8–15M gas, so the keeper must use HyperEVM big blocks (`scripts/bigBlocks.mts`).
- **Tests:** 16 unit tests (`test/FelixGuard.test.js` with a one-branch Felix mock) and a fork test
  (`scripts/forkFelixGuard.mts`): a real HYPE-branch trove at ratio 1.449 protected to 1.794, then closed by a stop with
  1,433 USDC returned and nothing left in the guard.

## AmphoraAutoRefi self-review

- **What it does:** keeper-run, opt-in, cross-lender refinance of one loan with the same collateral and debt token (no
  swap): HyperLend ↔ HypurrFi ↔ Morpho markets (Morpho ↔ Morpho stays with AmphoraRefinancer), on a free Morpho flash
  loan.
- **Enforced on-chain:** the borrower's own `minSavingBps`; the new lender's rate is read *after* the move from its
  own rate model (Aave data provider `variableBorrowRate`, Morpho IRM `borrowRateView`) and must undercut the old
  rate read before it; Aave health ≥ 1.25 or Morpho debt ≤ 90% of LLTV after; ≥ 1-day cooldown; whitelisted pools;
  everything on behalf of the opted-in borrower only; nothing left in the contract.
- **Permissions the borrower grants:** Morpho authorization, aToken approval, credit delegation (the UI caps it at the
  debt + 10%). A keeper can only ever do the three moves above with them.
- **Tests:** 7 unit tests (`test/AutoRefi.test.js`) and a fork test (`scripts/forkAutoRefi.mts`): a real HyperLend
  WHYPE/USDC loan at 4.80% moved to Morpho WHYPE/USDC in one transaction; on the next pass HypurrFi (1.22%) was refused
  by HypurrFi itself (borrow cap), so the loan stayed.

## AmphoraAutoYield self-review

- **Auto-yield:** moves a lender's ERC-4626 shares only between vaults the lender listed, same asset, back to the
  lender, at most once per cooldown (≥ 1 day), and refuses a move losing more than 0.2% (e.g. a vault inflated to mint
  zero shares — tested).
- **Auto-repay:** withdraws only the value above the lender's own baseline, at most once per interval (≥ 1 day) and only
  above their minimum, and repays their own Morpho loan (by shares, never more than owed) or HyperLend / HypurrFi loan
  (whitelisted pools) in the same token; anything left goes back to them.
- **Tests:** 10 unit tests (`test/AutoYield.test.js`) and a fork test (`scripts/forkAutoYield.mts`): 1,000 USDC moved
  from Felix USDC (3.93%) to K3 USDC (4.21%), then 5.11 USDC of yield repaid the lender's Morpho WHYPE/USDC loan.

## AmphoraRateOrder self-review

- **What it does:** borrow limit orders. A borrower places an order (lender, collateral amount, borrow amount, max
  APR, expiry); the keeper fills it once. Collateral is pulled from the borrower only at fill, supplied for them, and
  exactly the order's amount is borrowed to them.
- **Enforced on-chain:** the lender's rate *after* the borrow (from its own rate model) must be ≤ the cap; the new
  loan keeps a margin (Aave health ≥ 1.25, Morpho debt ≤ 90% of LLTV); expiry; one fill; cancel by the owner only;
  whitelisted pools; keeper-only fills. Anything the pool sends to the contract goes to the borrower.
- **Tests:** 3 unit tests (`test/RateOrder.test.js`) and the fork test `scripts/forkLoanTools.mts` (a real HyperLend
  order filled by the keeper).

## AmphoraMigrator: loan transfer and Aave close

- `transferMorpho` / `transferAave` need the receiving wallet's own `setAcceptFrom(sender)` plus its Morpho
  authorization or credit delegation; the sender's loan is closed and the same loan opened in the receiver's name in one
  transaction. `closeAave` closes the caller's own loan with its collateral (router sale, caller's `minOut`).
- Tests: 3 more unit tests (`test/Migrator.test.js`, 22 total); fork: a 1,000 USDC HyperLend loan moved from wallet A to
  wallet B, then closed by B with its WHYPE, 5,632 USDC returned.

## Internal review of the newer contracts (30 Nov 2026)

Scope: AmphoraMigrator, AmphoraAaveGuard, AmphoraFelixGuard, AmphoraAutoRefi, AmphoraAutoYield, AmphoraRateOrder.
Method: line-by-line read against a checklist, unit tests, randomized campaigns (`test/FuzzNew.test.js`), and fork
tests on real HyperLend / HypurrFi / Morpho / Felix state.

| Check | Result |
|---|---|
| Reentrancy | Every flash-loan path sets a run lock before any external call and clears it after; callbacks accept only Morpho during an active run. A reentering router is tested and fails. |
| Acting for others | Every function acts for `msg.sender`, or (keeper contracts) for a user who opted in on-chain; transfers need the receiving wallet's own `setAcceptFrom`. No function can move a third party's position. |
| Router calldata | Only ever sent to the fixed KyberSwap router; allowances to it reset to 0; outputs checked by balance difference, not by router return values. |
| Price / slippage | Sales checked against the lender's own oracle (Aave pool oracle, Felix `fetchPrice`, Morpho oracle) minus the user's slippage, capped at 5%. |
| Rate checks | AutoRefi and RateOrder read the lender's rate after the action from its own rate model. |
| Leftovers | Every entry point sweeps all touched tokens back to the user; tests assert the contracts end empty. |
| Admin power | Owners can only whitelist pools / branches and set the keeper. No owner path touches user funds or positions. |
| Keepers | Keeper-only functions can only act inside the user's stored rules; a compromised keeper can at worst act at the user's own triggers or stay idle. |

Findings and what was changed:
1. **Aave flash premium avoided:** Felix and Aave flows use Morpho's free flash loan instead of the pool's, so no fee leaks on partial repays.
2. **Morpho partial repay by shares** (AutoYield): repaying by assets could ask for more than the yield after rounding; it now repays by shares rounded down.
3. **Felix managers re-checked at run time** (FelixGuard): a guard is void if the trove changed hands or its managers changed.
4. **Gas:** guard and close transactions use 8–15M gas; the keeper must use HyperEVM big blocks (`scripts/bigBlocks.mts`).

Residual risks and recommendations:
- Users grant several long-lived permissions (Morpho authorization, aToken approvals, credit delegation). The UI revokes Morpho authorization at the end of one-shot flows; keeper features need them while on. A "permissions" page listing and revoking all of them is recommended.
- feUSD liquidity is thin; Felix closes can be impossible within the user's slippage.
- These contracts are self-reviewed only. Before meaningful TVL, get an independent audit and start with deposit caps.

## Two-step ownership (30 Nov 2026)

Every owned contract (AutoRefi, AaveGuard, AutoYield, FelixGuard, Liquidator, Protector, Migrator, Refinancer,
PreLiquidator, Stops, RateOrder) now hands ownership over in two steps: `transferOwnership(o)` only proposes `o`
(the current owner can re-propose or cancel with `address(0)`), and nothing changes until `o` calls
`acceptOwnership()`. A mistyped address can no longer lock a contract. `setOwner` is gone. AmphoraMarket and
AmphoraRiskOracle already worked this way. Covered by `test/Ownership.test.js` for all eleven contracts.
