# @amphora-markets/sdk

Typed client for Amphora's public, read-only API. No key, no dependencies.

```ts
import { Amphora } from "@amphora-markets/sdk";

const amphora = new Amphora();
const hype = await amphora.risk("HYPE");                 // { safeLtv, liqThreshold, tier, depth, ... }
const { quotes } = await amphora.rates("HYPE", "USDC");  // cheapest open route first
const loans = await amphora.loans("0xYourWallet");       // health of every loan
```

Endpoints (all `GET`, CORS open): `/api/v1/risk`, `/api/v1/risk/:coin`, `/api/v1/rates?collateral=&borrow=`,
`/api/v1/yields?asset=`, `/api/v1/fixed-yield`, `/api/v1/morpho`, `/api/v1/funding?coin=`,
`/api/v1/wallets/:address/loans`, `/api/v1/wallets/:address/interest`.

Data is informational and can lag the chain by seconds; it is not financial advice.
