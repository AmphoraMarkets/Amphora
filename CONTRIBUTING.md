# Contributing

Thanks for helping. Amphora moves real money, so changes are reviewed carefully.

1. **Open an issue first** for anything bigger than a typo, so we can agree on the approach.
2. **Security issues** never go in public issues or pull requests: see [SECURITY.md](SECURITY.md).
3. Keep pull requests small and focused, and fill in the checklist in the template.

## Running it

```bash
npm install && npm run dev                      # site and app on http://localhost:3000
cd contracts && npm install && npx hardhat test # contracts
npx playwright test tests/e2e/layout.spec.ts    # layout and accessibility (needs a running build on :3100)
```

## Style

- Plain, specific words in the UI: say what will happen and what it costs. No jargon where a common word works.
- Every number shown to users comes from a live source or is labelled as an estimate.
- New pages must pass the layout and accessibility checks on phone, tablet and desktop, in light and dark.
- Contracts: two-step ownership, a per-position limit and an emergency stop for anything a keeper can trigger.
