# Slither triage (30 Nov 2026)

CI runs Slither on every push and fails on any **new** Medium or High finding. The 146 findings below were reviewed
one by one and are recorded in `slither.db.json` (Slither's own triage database). When a contract changes, its
findings get new ids: review them, then refresh the file with the same Slither command plus `--triage-mode`.

Run: `pip install slither-analyzer && slither . --compile-force-framework hardhat --filter-paths "mocks|node_modules" --exclude-dependencies`
(Slither 0.11, 102 detectors, all 15 contracts in `src/`). Every High and Medium result was read; the outcome per
detector is below. Low and informational results (naming, low-level calls, timestamps, zero-address checks on
owner-only setters) were read and left as they are.

| Detector | Count | Verdict | Why |
|---|---|---|---|
| reentrancy-balance (High) | 29 | **Hardened, then false positive** | Every case is a `balanceOf` read followed by a transfer of that balance (`_sweep`, flash-loan callbacks). None of these contracts holds funds between transactions. Since this review every external entry point of the twelve keeper / helper contracts also holds a transient-storage reentrancy lock (`nonReentrant`, EIP-1153), so a token, router or vault called during a run cannot re-enter any entry point. Slither does not recognise a custom transient lock, so the results remain listed. |
| reentrancy-no-eth (Medium) | 31 | Same as above | State written after `MORPHO.flashLoan` / `liquidate` is per-run bookkeeping; re-entry is blocked by the lock. |
| incorrect-equality (Medium) | 56 | False positive | `== 0` checks on amounts and elapsed time, and the standard `r.length == 0 \|\| abi.decode(r, (bool))` token-return check. None compares a balance an attacker can nudge to an exact value. |
| unused-return (Medium) | 86 | Reviewed, intended | Mostly tuple reads that keep only some fields (`(, shares, coll) = position(...)`). The ignored values of `MORPHO.repay/borrow`, Aave `repay/withdraw` and ERC-4626 `withdraw` are amounts the contracts already fixed in the call (exact-assets or exact-shares). |
| divide-before-multiply (Medium) | 7 | Accepted | Collateral value is computed as `coll * price / 1e36` first, then scaled by LLTV and margins. Multiplying first would overflow for large prices; dividing first rounds the allowed debt *down*, the safe direction. |

## Changes made because of this review

- Transient reentrancy lock on every external state-changing entry point of AaveGuard, AutoRefi, AutoYield,
  FelixGuard, Liquidator, Migrator, MorphoSwap, PreLiquidator, Protector, RateOrder, Refinancer and Stops
  (ownership functions excluded). Flash-loan and liquidation callbacks keep their own caller and in-run checks.
- The per-contract `Busy` checks became unreachable under the lock and were removed (29 dead branches).
- The twelve copies of the token helpers (approve with reset-to-zero, pull, sweep) now live once in
  `src/lib/TokenOps.sol`, tested against tokens that return nothing, return false, revert, or refuse non-zero →
  non-zero approvals (`test/TokenOps.test.js`).
- New tests: a hostile router tries to re-enter **every** function during a real run (`test/helpers/reenter.js`),
  a hostile keeper diverts swap output to itself (always reverts, nothing moves), an outsider barrage calls every
  function with junk and zero arguments and must not change owner / keeper / beneficiary, and every constructor
  refuses a zero address. 238 tests pass.
