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
			return `${asset}_USDT`;
		case "kucoin":
		case "okx":
			return `${asset}-USDT`;
		case "coinbase":
			return `${asset}-USD`;
		case "hyperliquid":
			return asset;
		case "kraken":
			return `${asset === "BTC" ? "XBT" : asset}USD`;
		case "htx":
			return `${asset.toLowerCase()}usdt`;
		default:
			return `${asset}USDT`;
	}
}
