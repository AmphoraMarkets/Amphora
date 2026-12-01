# Incident runbook

> Before launch: `SAFE=0x… KEEPER=0x… ETHERSCAN_API_KEY=… npx tsx scripts/launchCheck.mts` must print **GO**
> (contracts on chain and verified, owned by the Safe, right keeper, keeper gas, app knows every address, role
> watcher green, keepers running, launch limit set).

Short and in order. Users' funds always stay in the lenders (Morpho, HyperLend, HypurrFi, Felix); Amphora's contracts
hold nothing between transactions, so the job in an incident is to stop automation fast and tell people.

## 1. Stop every keeper (seconds, no redeploy)

```bash
curl -X POST https://amphora.markets/api/admin/keepers \
  -H "authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json" \
  -d '{"paused": true, "reason": "investigating <what>"}'
```

Checks and alerts keep running; no keeper sends a transaction. `/status` shows "Keeper emergency stop: ON".
If the API itself is down, set `KEEPERS_PAUSED=1` in Vercel and redeploy.

## Canary phase

See `CANARY.md`: `{"canary": ["0x…"]}` restricts keepers and the loan tools to the team's wallets; `{"canary": null}` opens them.

## Guarded launch limit

For the first weeks keepers only act on positions up to a USD limit; bigger ones are checked and reported, not touched.

```bash
curl -X POST https://amphora.markets/api/admin/keepers \
  -H "authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json" -d '{"maxUsd": 25000}'
# raise it later, or remove it with {"maxUsd": null}
```

`KEEPER_MAX_USD` in Vercel is the fallback when nothing has been set through the API.

## Gas ceiling

Jobs that can wait (refinancing, cross-lender auto-refi, auto-yield, rate orders, vault curation, Felix rate moves) pause
while HyperEVM gas is above `KEEPER_MAX_GWEI` (default 2 gwei; normal is about 0.1). Their run reports
`skipped: gas … above the … ceiling`. Jobs that protect a loan (protect, stops, HyperLend and Felix guards,
pre-liquidation, liquidation) ignore the ceiling. Set `KEEPER_MAX_GWEI=0` to turn the ceiling off.

## 2. If a keeper key may be leaked

1. Pause (step 1).
2. Make a new key, fund it with a little HYPE, then for each contract call `setKeeper(newKeeper)` from the owner.
3. Put the new key in `KEEPER_PRIVATE_KEY` on Vercel, then move the old key's remaining HYPE out.

A keeper key can only call keeper functions inside each user's on-chain limits (trigger, target, slippage, caps); it
cannot withdraw user funds.

## Contract role watcher

`/status` → Contracts checks owner, pending owner, keeper, beneficiary and paused on every Amphora contract every 5
minutes. Set `EXPECTED_OWNER` (the multisig) in Vercel; the keeper is checked against `KEEPER_PRIVATE_KEY`'s address.
Anything else is compared with the first value seen. A change shows as **down** and alerts status subscribers.
If the change was yours (step 2 above, or a new owner), accept it:

```bash
curl -X POST https://amphora.markets/api/admin/keepers \
  -H "authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json" -d '{"acceptRoles": true}'
```

If it was not yours: pause (step 1), then treat it as step 3.

## 3. If a contract may be at fault

1. Pause (step 1).
2. Hide its buttons: remove its `NEXT_PUBLIC_*` address in Vercel and redeploy (the UI hides features without an address).
3. Tell users to revoke on **/app/permissions** (one tap per permission, or "Revoke all").
4. Post on X and pin it. Open an incident page entry if it touched user positions.

## 4. If a data source is wrong (oracle, RPC, rates API)

`/status` shows which. Pause keepers if they act on that source. Lender health factors come from the lenders' own
contracts, so liquidation risk shown in the app follows the chain even when Amphora's extras are degraded.

## 5. Turn things back on

```bash
curl -X POST https://amphora.markets/api/admin/keepers \
  -H "authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json" -d '{"paused": false}'
```

Watch `/status` for one full cycle (5 min for guards, 30 min for refinance and yield) before closing the incident.

## Moving to amphora.markets

1. Buy `amphora.markets` in Vercel (team nexforgecom). $9.99 first year, $16.99 renewal.
2. Project → Domains: add `amphora.markets` (production) and `www.amphora.markets`. Vercel DNS sets the records itself.
3. Env (Production): `NEXT_PUBLIC_SITE_URL=https://amphora.markets` and `CANONICAL_HOST=amphora.markets`, then redeploy.
   The old `amphora-seven.vercel.app` and `www` then forward pages permanently to the new address (path kept); `/api/*` on the old address keeps answering.
4. Update the WalletConnect allowed origins and any webhook URLs to the new domain. Admin curl calls above work on either host.

## Site announcement

Shown on /status and as a banner across the site and app (not in embeds). Expires by itself when `hours` is given.

```bash
curl -X POST "$SITE/api/admin/notice" -H "authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json" \
  -d '{"text":"Scheduled maintenance 14:00–14:30 UTC: automations pause briefly.","level":"info","link":"/status","hours":3}'
curl -X DELETE "$SITE/api/admin/notice" -H "authorization: Bearer $ADMIN_SECRET"
```

Levels: `info` (grey), `warn` (amber), `down` (red, cannot be dismissed). While keepers are paused and no announcement is set, the pause reason is shown automatically.

## Deploy day: HyperEVM big blocks

Rehearsed on a HyperEVM fork on 2026-12-01: all 12 contracts deployed in 18 s and 11 handed to a Safe (the swap helper has no owner).
Deploys need about **28.6M gas** in total, and 10 of the 12 contracts are larger than HyperEVM's 2M-gas fast blocks. So:

1. Send the deployer address a small balance **on HyperCore** (any token) so the account exists there, and HYPE on HyperEVM for gas.
   At the big-block gas price on 2026-12-01 (0.1 gwei) the whole deploy costs about 0.003 HYPE; keep 0.05 HYPE for spikes and retries.
2. `KEY=$DEPLOYER_KEY npx tsx scripts/bigBlocks.mts` (big blocks on). `deployAll.js` refuses to start until `eth_usingBigBlocks` is true.
3. `cd contracts && DEPLOYER_KEY=… KEEPER=… BENEFICIARY=… CONFIRM=yes ETHERSCAN_API_KEY=… VERCEL_TOKEN=… node scripts/deployAll.js --network hyperevm`
   (each big block comes about once a minute, so expect roughly 12 minutes).
4. `KEY=$DEPLOYER_KEY npx tsx scripts/bigBlocks.mts --off` if the deployer will send ordinary transactions afterwards.
5. Hand over: `SAFE=0x… node scripts/handover.js --network hyperevm`, then the Safe signs the accept batch.
6. The keeper key also needs big blocks for flash-loan transactions: run step 2 with the keeper key.

## Traffic spikes and the firewall

Load test on 2026-12-01 from one machine (20 connections, 15 s per page): landing, Borrow, /compare, the share image
and the v1 API answered at 500–700 requests a second with a median of 26 ms. After about a second Vercel's built-in
DDoS mitigation started answering that single address with 403, so one client cannot flood the site; ordinary
visitors are spread over many addresses and are not affected. No custom firewall rules are active.

If an API client misbehaves after launch, stage these rules in **log** mode first, watch them for a day, then switch
the action to `deny` (Vercel CLI, from the repository root after `vercel link`):

```bash
vercel firewall rules add "API burst per IP" \
  --condition '{"type":"path","op":"pre","value":"/api/"}' \
  --action rate_limit --rate-limit-window 60 --rate-limit-requests 600 \
  --rate-limit-keys ip --rate-limit-action log --yes
vercel firewall rules add "Admin API per IP" \
  --condition '{"type":"path","op":"pre","value":"/api/admin"}' \
  --action rate_limit --rate-limit-window 60 --rate-limit-requests 30 \
  --rate-limit-keys ip --rate-limit-action log --yes
vercel firewall diff                       # review
vercel firewall publish --confirm-name amphora
```

The app also limits each IP per endpoint in `middleware.ts` (240 API calls a minute, 20 on /api/admin).
Under an active attack, Attack Mode in the Vercel dashboard (Firewall → Attack Mode) challenges every unverified visitor.
