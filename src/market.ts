import { ulcerIndex, validatePeriod } from "./indicator.js";
import {
	Binance,
	Bitget,
	Bybit,
	Coinbase,
	Gate,
	Htx,
	Hyperliquid,
	Kraken,
	Kucoin,
	Okx,
	transport,
} from "./sdk.js";
import { market, type Venue, venues } from "./venues.js";

const hour = 3600000;
function candle(open: unknown, close: unknown, confirmed = true) {
	return {
		open: Number(open),
		close:
			(typeof close === "string" &&
				/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(close)) ||
			typeof close === "number"
				? Number(close)
				: NaN,
		confirmed,
	};
}
async function request(
	venue: Venue,
	symbol: string,
	limit: number,
	now: number,
) {
	const startTime = Math.floor(now / hour) * hour - limit * hour;
	const startAt = startTime / 1000;
	switch (venue) {
		case "gateio": {
			const rows = await new Gate(transport).getSpotCandles({
				currency_pair: symbol,
				interval: "1h",
				limit,
			});
			return rows.map((r) =>
				candle(Number(r[0]) * 1000, r[2], String(r[7]) === "true"),
			);
		}
		case "kucoin": {
			const { code, data } = await new Kucoin(transport).getKlines({
				symbol,
				type: "1hour",
				startAt,
			});
			if (code !== "200000") throw Error();
			return data.map((r) => candle(Number(r[0]) * 1000, r[2]));
		}
		case "coinbase": {
			const { candles } = await new Coinbase(transport).getPublicProductCandles(
				{
					product_id: symbol,
					start: String(startAt),
					end: String(Math.floor(now / 1000)),
					granularity: "ONE_HOUR",
					limit,
				},
			);
			return candles.map((r) => candle(Number(r.start) * 1000, r.close));
		}
		case "hyperliquid": {
			const rows = await new Hyperliquid(transport).getCandles({
				coin: symbol,
				interval: "1h",
				startTime,
				endTime: now,
			});
			return rows.map((r) => candle(r.t, r.c, r.T == null || r.T < now));
		}
		case "kraken": {
			const { error, result } = await new Kraken(transport).getCandles({
				pair: symbol,
				interval: 60,
				since: startAt,
			});
			if (error.length) throw Error();
			const rows = Object.values(result).find((v) => Array.isArray(v));
			if (!rows) throw Error();
			return rows.map((r) => candle(r[0] * 1000, r[4]));
		}
		case "htx": {
			const { status, data } = await new Htx(transport).getKlines({
				symbol,
				period: "60min",
				size: limit,
			});
			if (status !== "ok") throw Error();
			return data.map((r) => candle(r.id * 1000, r.close));
		}
		case "binance": {
			const rows = await new Binance({
				...transport,
				disableTimeSync: true,
			}).getKlines({ symbol, interval: "1h", limit });
			return rows.map((r) =>
				candle(r[0], r[4], r[6] == null || Number(r[6]) < now),
			);
		}
		case "bybit": {
			const { retCode, result } = await new Bybit(transport).getKline({
				category: "spot",
				symbol,
				interval: "60",
				limit,
			});
			if (retCode !== 0) throw Error();
			return result.list.map((r) => candle(r[0], r[4]));
		}
		case "okx": {
			const rows = await new Okx(transport).getCandles({
				instId: symbol,
				bar: "1H",
				limit: String(limit),
			});
			return rows.map((r) => candle(r[0], r[4], r[8] === "1"));
		}
		case "bitget": {
			const { code, data } = await new Bitget(transport).getSpotCandles({
				symbol,
				granularity: "1h",
				limit: String(limit),
			});
			if (code !== "00000") throw Error();
			return data.map((r) => candle(r[0], r[4]));
		}
	}
}

export interface ScanOptions {
	venues?: readonly Venue[];
	asset?: string;
	period?: number;
	/** Reference instant in Unix milliseconds. */
	now?: number;
}
export type ScanRow = { venue: Venue; symbol: string; period: number } & (
	| ({ ok: true; closedAt: string; close: number } & ReturnType<
			typeof ulcerIndex
	  >)
	| { ok: false; error: string }
);

export async function scan({
	venues: selected = venues,
	asset = "BTC",
	period = 14,
	now = Date.now(),
}: ScanOptions = {}): Promise<ScanRow[]> {
	validatePeriod(period);
	if (!selected.length || new Set(selected).size !== selected.length)
		throw Error("Choose unique venues");
	if (!Number.isSafeInteger(now) || now < 0 || now > Date.now())
		throw Error("Invalid reference time");
	const targets = selected.map((venue) => ({
		venue,
		symbol: market(venue, asset),
		period,
	}));
	const end = Math.floor(now / hour) * hour;
	return Promise.all(
		targets.map(async (target): Promise<ScanRow> => {
			try {
				const candles = await request(
					target.venue,
					target.symbol,
					period * 2 + 2,
					now,
				);
				const prices = new Map<number, number>();
				for (const { open, close, confirmed } of candles) {
					if (!confirmed || open >= end) continue;
					if (prices.has(open) && prices.get(open) !== close) throw Error();
					prices.set(open, close);
				}
				const closes = [];
				for (let t = end - (period * 2 - 1) * hour; t < end; t += hour) {
					const value = prices.get(t);
					if (!value || value < 0 || !Number.isFinite(value))
						return {
							...target,
							ok: false,
							error: "Missing or invalid closed hourly candle",
						};
					closes.push(value);
				}
				return {
					...target,
					ok: true,
					closedAt: new Date(end).toISOString(),
					close: Number(closes.at(-1)),
					...ulcerIndex(closes, period),
				};
			} catch {
				return {
					...target,
					ok: false,
					error: "Market data request or response failed",
				};
			}
		}),
	);
}
