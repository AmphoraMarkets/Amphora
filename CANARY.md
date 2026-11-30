# Staged launch: canary first, then everyone

Goal: run every new contract on HyperEVM mainnet with real money for 2 to 3 days using only the team's own wallets
and small positions, before anyone else can use the loan tools.

## Day 0: deploy, closed

1. Deploy and verify: `node contracts/scripts/deployAll.js --network hyperevm` (see contracts/README.md).
2. Hand ownership to the Safe and accept the batch: `contracts/scripts/handover.js`.
3. Close the doors and set small limits (all three in one call, no redeploy):

   ```bash
   curl -X POST https://amphora-seven.vercel.app/api/admin/keepers \
     -H "authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json" \
     -d '{"canary": ["0xTeamWallet1", "0xTeamWallet2"], "maxUsd": 2000}'
   ```

   With a canary list set, keepers act only for those wallets, and the loan menu shows the tools only to them
   (everyone else sees "in a short private test"). The list itself is never published.
4. `SAFE=… KEEPER=… npx tsx scripts/launchCheck.mts` must print GO.

## Days 1 to 3: the team uses everything, small

Open a small position (a few hundred dollars) for each and watch each one fire at least once:

| Feature | How to trigger it on purpose | Expected |
|---|---|---|
| HyperLend / HypurrFi guard | trigger health just under the current one | deleverage to target within 5 min |
| Felix guard | trigger ICR just under the current one | partial repay within 5 min |
| Morpho auto-protect | trigger LTV just under the current one | deleverage within 5 min |
| Stop / take-profit | stop just under the price | position closed, rest returned |
| Auto-refinance (both) | borrow where another lender is cheaper | moved within 30 min |
| Auto-yield / auto-repay | two listed vaults, yield above minimum | moved / repaid within 30 min |
| Rate order | cap above the current rate | filled within 30 min |
| Loan mover | each move in the app (debt swap, lender → lender, to Felix, to another wallet, close) | one transaction, nothing left in the contract |
| Permissions | revoke everything at the end | all gone |

Every day check: `/status` (Keepers, Contracts, browser errors), the "Done for you" log, `/stats` errors, keeper
gas, and that no Amphora contract holds a balance.

## Go public

All features fired at least once, nothing stuck, no unexpected errors, role watcher green, then:

```bash
curl -X POST …/api/admin/keepers … -d '{"canary": null, "maxUsd": 25000}'
```

Raise `maxUsd` step by step over the next weeks (25k → 100k → none), only after each step runs clean.

## Rollback (any time)

1. `{"paused": true, "reason": "…"}` stops every keeper at once (RUNBOOK.md, step 1).
2. Remove the affected contract's `NEXT_PUBLIC_*` address in Vercel to hide its buttons.
3. Users revoke on /app/permissions; positions stay in the lenders, never in Amphora's contracts.
