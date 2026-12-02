# @amphora-markets/sdk

Typed client for Amphora's public, read-only API. No key, no dependencies.

```sh
npm i https://amphora.markets/sdk/amphora-sdk-latest.tgz
```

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

## Live stream (0.2.0)

```ts
import { stream } from "@amphora-markets/sdk";

const s = stream(["rates:HYPE/USDC", "wallet:0xYourWallet", "radar"], (m) => {
  if (m.type === "update") console.log(m.topic, m.data);
}, { apiKey: process.env.AMPHORA_KEY });
```

Topics: `rates:<HYPE|kHYPE|BTC|ETH>/<USDC|USDT0|feUSD>`, `wallet:0x…`, `radar`, `status`. Reconnects by itself.
