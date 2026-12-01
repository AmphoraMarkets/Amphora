# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub:
**Security → Report a vulnerability** on this repository
(https://github.com/AmphoraMarkets/Amphora/security/advisories/new).

Do not open a public issue for anything that could put user funds at risk.

Include what you found, how to reproduce it, and the impact you expect. We aim to acknowledge
reports within 72 hours and keep you updated until it is resolved. We will credit you publicly
unless you prefer otherwise.

## Scope

| In scope | Notes |
|---|---|
| `contracts/src/*.sol` | Guards, stops, refinancer, rate orders, pre-liquidator, risk oracle and helpers. Deployed addresses and owners: https://amphora-seven.vercel.app/launch |
| The Amphora web app (`app/`, `components/`, `lib/`) | Transaction building, signing flows, API routes |
| Public APIs under `/api/*` | Risk, rates, lender positions, keepers, admin routes |

Out of scope: third-party protocols Amphora routes to (HyperLend, HypurrFi, Felix, Hyperliquid,
Elysium bridge), denial of service through volume, social engineering, and issues requiring a
compromised user device.

## Rules

- Test only against your own accounts and local forks. Never against other users' funds.
- No public disclosure until a fix is live and we have agreed on a date with you.
- Good-faith research that follows these rules will not face legal action from the Amphora team.

## Rewards

A funded bug bounty will open with the first deployment of Amphora's own contracts, after the
independent audit. Until then, valid reports are credited publicly and remembered when it opens.

See `contracts/AUDIT.md` for the contract's roles, invariants and known risks.
