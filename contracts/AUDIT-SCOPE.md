# Amphora: scope for an external audit

Repository: github.com/AmphoraMarkets/Amphora, folder `contracts/`. Freeze the commit you audit with
`git rev-parse HEAD`; nothing in scope changes after that without a written diff for the auditors.
Compiler: solc 0.8.24, optimizer 500 runs, EVM cancun. Chain: HyperEVM (999); AmphoraRiskOracle on Elysium (99901).

## In scope (2,143 nSLOC)

| Contract | nSLOC | What it does | Holds funds between txs? |
|---|---|---|---|
| AmphoraMigrator | 376 | One-transaction loan moves (debt swap, lender → lender, to Felix, to another wallet, close) on a Morpho flash loan | No |
| AmphoraAutoRefi | 198 | Keeper moves a loan to a cheaper lender (HyperLend ↔ HypurrFi ↔ Morpho) within the borrower's limits | No |
| AmphoraFelixGuard | 191 | Auto-protect and stop / take-profit for Felix troves as add/remove manager | No |
| AmphoraAaveGuard | 182 | Auto-protect and stop / take-profit for HyperLend / HypurrFi loans | No |
| AmphoraMorphoSwap | 177 | Morpho collateral swap, leverage, deleverage, close | No |
| AmphoraRefinancer | 163 | Keeper moves a Morpho loan between markets the borrower approved | No |
| AmphoraProtector | 155 | Auto-protect for Morpho loans (trigger LTV → target LTV) | No |
| AmphoraAutoYield | 142 | Moves a lender's vault deposit to a better listed vault; repays their loan from yield | No |
| AmphoraStops | 130 | Stop-loss / take-profit closes for Morpho positions | No |
| AmphoraRateOrder | 126 | Borrow limit orders filled only at or under the borrower's rate cap | No |
| AmphoraPreLiquidator | 103 | Keeper for Morpho pre-liquidations users opted into | No |
| AmphoraLiquidator | 86 | Capital-free Morpho liquidations past LLTV; bonus to the treasury | No |
| AmphoraRiskOracle | 62 | Publishes risk parameters on Elysium, rate-limited raises | No |
| HyperCorePriceFeed | 52 | Reads HyperCore prices through the precompile | No |
| lib/TokenOps | 30 | The one copy of every token call (approve with reset, pull, sweep) | No |

Out of scope: `AmphoraMarket` (not deployed in this release), `src/mocks/`, the web app, keeper scripts (off-chain),
and the integrated protocols themselves (Morpho Blue, HyperLend / HypurrFi Aave v3 forks, Felix / Liquity V2,
KyberSwap, ERC-4626 vaults).

## Roles and trust

- **Owner** (the team Safe, threshold ≥ 2; two-step `transferOwnership` / `acceptOwnership`): sets the keeper,
  allow-lists pools, branches and tokens. Cannot move user funds.
- **Keeper** (one hot key, off-chain jobs every 5 or 30 minutes): may only call the keeper entry points, and each one
  re-checks the user's own on-chain limits (trigger, target, slippage, rate cap, cooldown, safety margins). A leaked
  keeper key should not be able to take user funds, only trigger actions users already allowed. **Please test this
  claim hardest.**
- **Users** grant: Morpho `setAuthorization`, aToken approvals, credit delegation, Felix add / remove manager. Each
  feature checks the caller is the position's owner before acting on it.
- **Router**: the KyberSwap router address is fixed at deploy; swap calldata comes from the keeper, so every swap is
  bounded by a minimum output derived from the oracle and the user's slippage.

## Things we would like you to look at first

1. Flash-loan callbacks (`onMorphoFlashLoan`): caller checks, re-entrancy, and that no tokens remain after a run.
2. Keeper-supplied swap calldata: can a malicious keeper route value away while passing the minimum-output checks?
3. Rate and health checks done *after* the move (AutoRefi, RateOrder, Refinancer): rounding and manipulation in the
   same block (Morpho IRM, Aave reserve data).
4. Felix manager roles: the receiver of removed collateral, and the add-manager requirement for repay.
5. Two-step ownership and allow-lists: nothing reachable by a non-owner.

## Known and accepted

- Keepers depend on HyperEVM big blocks for transactions above ~3M gas (Felix and Migrator paths up to ~15M).
- feUSD liquidity is thin; FelixGuard can fail to find a route within slippage and then does nothing (by design).
- Oracle prices come from each lender's own oracle; Amphora adds no price source of its own on HyperEVM.
- Internal review notes, issues found and fixes: `AUDIT.md`.

## How to run everything

```bash
npm ci && npx hardhat test                 # 240 tests: unit, fuzz (FUZZ_RUNS=200 for longer campaigns), invariants, hostile keeper / router, barrage
npx hardhat coverage                       # coverage report (table below)
# Fork tests on real HyperEVM state (repo root): see .github/workflows/ci.yml, e.g.
npx hardhat node --fork https://rpc.hyperliquid.xyz/evm   # in contracts/
npx tsx scripts/forkMigrator.mts           # and forkFelixGuard, forkAaveGuard, forkAutoRefi, forkAutoYield, ...
```

## Coverage (30 Nov 2026, after the hardening pass)

| Contract | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| AmphoraAaveGuard | 100% | 82.5% | 100% | 100% |
| AmphoraAutoRefi | 100% | 75.8% | 100% | 100% |
| AmphoraAutoYield | 96.9% | 78.2% | 100% | 100% |
| AmphoraFelixGuard | 98.8% | 88.4% | 100% | 97.6% |
| AmphoraLiquidator | 100% | 94.7% | 100% | 100% |
| AmphoraMigrator | 100% | 88.1% | 100% | 100% |
| AmphoraMorphoSwap | 100% | 97.5% | 100% | 100% |
| AmphoraPreLiquidator | 100% | 94.7% | 100% | 100% |
| AmphoraProtector | 100% | 81.3% | 100% | 100% |
| AmphoraRateOrder | 98.3% | 79.7% | 94.7% | 100% |
| AmphoraRefinancer | 100% | 76.6% | 100% | 100% |
| AmphoraRiskOracle | 100% | 97.4% | 100% | 100% |
| AmphoraStops | 91.2% | 84.6% | 93.3% | 93.4% |
| TokenOps (shared token calls) | 100% | 100% | 100% | 100% |
| **In scope** | | **84.8%** | | |

Most remaining uncovered branches are the reentrancy lock's revert arm on functions that make no external call
(nothing can re-enter them during their own execution), and owner / pending-owner arms already covered by the
ownership and barrage tests through other functions.


