# multi-exchange-ulcer-index-cli

Compare the hourly Ulcer Index and drawdowns on ten exchanges without credentials. This Node.js CLI and typed ESM library uses the Siebly SDKs because they are easy to use. Orders are separate from scans and preview offline by default.

> **Hyperliquid disclosure**
> Hyperliquid trades here are perpetuals. On live orders and cancellations the SDK attempts to set the `SIEBLY` referral. An existing referrer stays in place. The SDK includes the Siebly builder code on orders after it confirms approval, with a **0.1% builder fee**. A main-wallet key can automatically approve that fee in the background. Approval persists until changed or revoked. Use a dedicated API wallet, which cannot grant this approval. A failed approval check can leave the order without a builder code. See [referrals](https://hyperliquid.gitbook.io/hyperliquid-docs/referrals) and [builder codes](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/builder-codes).

## Quick start

Use Node.js 22.20 or newer. From a checkout, `npm ci` builds the CLI through the prepare script.

```sh
npm ci
node dist/cli.js --help
node dist/cli.js scan
node dist/cli.js scan --asset ETH --venue kraken,coinbase --period 20 --json
```

The installed command is `ulcer`. Run `ulcer` without arguments for a BTC scan across all ten venues. Use an uppercase base asset. Each SDK requests its own public production data. The scan starts all selected venues concurrently and allows ten seconds per HTTP request. Symbol availability, access restrictions and incomplete history can differ by venue.

| Venue | SDK | BTC market |
| --- | --- | --- |
| gateio | gateio-api | BTC_USDT |
| kucoin | kucoin-api | BTC-USDT |
| coinbase | coinbase-api | BTC-USD |
| hyperliquid | @siebly/hyperliquid-api | BTC perpetual |
| kraken | @siebly/kraken-api | XBTUSD |
| htx | @siebly/htx-api | btcusdt |
| binance | binance | BTCUSDT |
| bybit | bybit-api | BTCUSDT |
| okx | okx-api | BTC-USDT |
| bitget | bitget-api | BTCUSDT |

All markets except Hyperliquid are spot. Compare percentages with the different quote currencies and product types in mind.

## Reading the results

The default period is 14 hours. Set `--period` to an integer from 2 through 100. The scan fixes a UTC cutoff at the start of the current hour, excludes unfinished bars and requires consecutive hourly closes through that cutoff. Missing hours produce a venue error. Keep your system clock synchronized.

For each of the latest N closes, find the highest close H in the N hours ending at that close C. Calculate the percentage drawdown as `100 × (C − H) / H`. The [Ulcer Index](https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/ulcer-index) is the square root of the mean of those N squared drawdowns. This takes 2N−1 closes, or 27 for the default period. Larger or longer drawdowns increase the index. A new closing high contributes zero.

The table shows the last close, index, current drawdown and most negative drawdown among the N observations. JSON returns a row per requested venue in order. Check `ok` on each row. Failed rows include an `error`. A partial scan exits successfully. A scan with no valid results or a command error exits with status 1.

## Preview a limit order

```sh
ulcer order --venue binance --asset BTC --side buy --price 50000 --size 0.0004 --json
ulcer cancel --venue binance --asset BTC --order-id 123
```

Both commands are offline previews. The first plans a limit order for 20 USDT. The second shows the cancellation target. Previews do not check balances, venue rules, open orders or local ownership.

- Supply positive decimal strings for price and base size, with up to 18 digits on each side of the decimal point. The hard cap is **25 quote units per order** at the submitted price, computed with exact decimal multiplication. It excludes fees and does not limit aggregate exposure or proceeds from a better fill.
- A live order requires both `--live` and `--confirm PLACE`. A live cancellation requires `--live` and `--confirm CANCEL`. Live mode uses production. The CLI writes the Hyperliquid disclosure to stderr before processing live commands.
- The CLI preserves the SDKs' broker, partner, referral and builder behavior. Hyperliquid orders can open or increase a leveraged position. No scan triggers a trade.
- Use the returned exchange order ID for cancellation. Each accepted live order creates an empty marker under `~/.ulcer/orders`. Its filename authenticates the venue, account, asset and ID using the signing credential. Live cancellation requires the same credentials and matching local marker. The CLI removes the marker after accepted cancellation. If keys rotate or local state is lost, manage the order directly at the exchange.
- Confirm fills and cancellation status at the exchange. If a timeout or local write failure occurs, check the venue before retrying. The CLI never automatically retries an order.

### Live credentials

Provide credentials only via the process environment. Keep them out of command arguments and source files. Use trading-only permissions without withdrawal access.

| Venue | Environment variables |
| --- | --- |
| gateio, kraken, binance, bybit | Uppercase venue prefix followed by `_API_KEY` and `_API_SECRET` |
| kucoin, okx, bitget | Same pair plus `_API_PASSPHRASE` with the same prefix |
| coinbase | `COINBASE_API_KEY` for the CDP key name and `COINBASE_API_SECRET` for the private key including its original line breaks |
| htx | `HTX_API_KEY`, `HTX_API_SECRET`, `HTX_ACCOUNT_ID` for the spot account |
| hyperliquid | `HYPERLIQUID_PRIVATE_KEY` for the API wallet and `HYPERLIQUID_ACCOUNT_ADDRESS` for the trading account |

## Typed ESM

```ts
import { planOrder, scan, ulcerIndex, type ScanRow } from 'multi-exchange-ulcer-index-cli'

const reading = ulcerIndex([100, 90, 80, 90, 81], 3)
// Drawdowns are −20%, 0% and −10%, giving an index of about 12.91%.
const preview = planOrder({
  venue: 'kraken', asset: 'BTC', side: 'sell', price: '50000', size: '0.0004'
})
const rows: ScanRow[] = await scan({ venues: ['kraken', 'coinbase'] })
for (const row of rows) console.log(row.venue, row.ok ? row.ulcerIndex : row.error)
```

Pass positive closes to `ulcerIndex` in chronological order. Only `scan` makes network requests in the public library API. Live execution is available through the CLI.

## Development

Run `npm run typecheck`, `npm run build`, `npm run lint` and `npm test`. The offline suite uses generated test credentials and mocked HTTP responses for public and signed SDK requests.

`npm run verify:package` requires npm and tar. It packs the project, checks archive contents for unexpected files, common secrets and private paths, then tests an isolated installation with CLI, ESM and strict TypeScript consumers.

`npm run test:live` skips unless `RUN_LIVE_TESTS=1`. When explicitly enabled it contacts all ten public production venues, prints PASS or FAIL per venue and exits nonzero on any failure. It never submits orders.

## License

[MIT](LICENSE)
