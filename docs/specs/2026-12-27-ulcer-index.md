# Ulcer Index CLI and ESM library 0.1.0

## Goal
Compare downside stress on closed candles across Gate.io, KuCoin, Coinbase, Hyperliquid, Kraken, HTX, Binance, Bybit, OKX and Bitget. Support guarded manual limit orders via the same ten Siebly SDKs.

## Decisions
- Use hourly candles, BTC by default, USD or USDT spot markets and the Hyperliquid USD perpetual. Show the actual market and isolate missing or bad data per venue.
- Compute the root mean square of the last N percentage drawdowns, each from its own trailing N-close maximum. Require 2N−1 consecutive closed candles. Default N is 14.
- Keep orders separate from scans. Preview by default, cap each order at 25 quote units using exact decimal math, require explicit live confirmation and environment credentials. Preserve SDK attribution. Restrict cancellation to locally recorded orders.
- Provide table and JSON output, typed ESM exports and an MIT package. No browser component.

## Acceptance and tests
- Offline fixtures exercise the indicator, candle boundaries, CLI, isolation, order guards, ownership and ten SDKs at the HTTP boundary including signed attribution. No real trades.
- Typecheck, build, lint and run offline tests. Inspect the packed archive for sensitive material and test an isolated CLI, ESM and TypeScript install.
- Gate real public reads behind RUN_LIVE_TESTS=1 and report PASS/FAIL per venue. During development verify the disabled path only because production calls are prohibited.
