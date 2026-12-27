export { SpotClient as Htx } from "@siebly/htx-api";
export { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
export { SpotClient as Kraken } from "@siebly/kraken-api";
export { MainClient as Binance } from "binance";
export { RestClientV2 as Bitget } from "bitget-api";
export { RestClientV5 as Bybit } from "bybit-api";
export { CBAdvancedTradeClient as Coinbase } from "coinbase-api";
export { RestClient as Gate } from "gateio-api";
export { SpotClient as Kucoin } from "kucoin-api";
export { RestClient as Okx } from "okx-api";

// Leave URL construction, signing and attribution to each SDK.
export const transport = {
	customFetchFn: (url: string, init: RequestInit) =>
		fetch(url, {
			...init,
			redirect: "error",
			signal: AbortSignal.timeout(10000),
		}),
};
