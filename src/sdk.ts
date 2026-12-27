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

export const venues = [
	"gateio",
	"kucoin",
	"coinbase",
	"hyperliquid",
	"kraken",
	"htx",
	"binance",
	"bybit",
	"okx",
	"bitget",
] as const;
export type Venue = (typeof venues)[number];

export function market(venue: Venue, asset: string) {
	if (!venues.includes(venue)) throw new Error("Unsupported venue");
	if (typeof asset !== "string" || !/^[A-Z][A-Z0-9]{0,11}$/.test(asset))
		throw new Error("Use an uppercase base asset such as BTC");
	switch (venue) {
		case "gateio":
			return asset + "_USDT";
		case "kucoin":
		case "okx":
			return asset + "-USDT";
		case "coinbase":
			return asset + "-USD";
		case "hyperliquid":
			return asset;
		case "kraken":
			return (asset === "BTC" ? "XBT" : asset) + "USD";
		case "htx":
			return asset.toLowerCase() + "usdt";
		default:
			return asset + "USDT";
	}
}
