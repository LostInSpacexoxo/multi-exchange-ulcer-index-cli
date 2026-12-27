import assert from "node:assert/strict";
import test from "node:test";
import { scan, ulcerIndex, venues } from "../dist/index.js";
import { metadata, mockTransport } from "./transport.mjs";

test("rolling peaks age out and recovery contributes zero", () => {
	assert.deepEqual(ulcerIndex([100, 90, 80, 90, 81], 3), {
		ulcerIndex: Math.sqrt(500 / 3),
		drawdown: -10,
		worstDrawdown: -20,
	});
	assert.equal(ulcerIndex([4, 4, 5], 2).ulcerIndex, 0);
	assert.equal(ulcerIndex([100, 80, 80], 2).ulcerIndex, Math.sqrt(200));
	for (const series of [
		[1, 2],
		[0, 2, 3],
		[1, NaN, 2],
		[1, Infinity, 2],
		[-1, 2, 3],
	])
		assert.throws(() => ulcerIndex(series, 2));
	for (const n of [0, 1, -1, 2.1, NaN])
		assert.throws(() => ulcerIndex([1, 2, 3], n));
});

const hour = 3600000;
const time = Date.UTC(2026, 1, 1);
const bars = [100, 90, 81, 1]
	.map((c, i) => ({ t: time + (i - 3) * hour, c: String(c) }))
	.reverse();
const tuple = bars.map(({ t, c }) => [
	String(t),
	"0",
	"0",
	"0",
	c,
	"0",
	"0",
	"0",
	t < time ? "1" : "0",
]);
const seconds = bars.map(({ t, c }) => [
	String(t / 1000),
	"0",
	c,
	"0",
	"0",
	"0",
	"0",
	t < time,
]);
const fixtures = {
	"/api/v4/spot/candlesticks": seconds,
	"/api/v1/market/candles": { code: "200000", data: seconds },
	"/api/v3/brokerage/market/products/BTC-USD/candles": {
		candles: bars.map(({ t, c }) => ({ start: String(t / 1000), close: c })),
	},
	"/info": bars,
	"/0/public/OHLC": {
		error: [],
		result: {
			last: time / 1000,
			XXBTZUSD: tuple.map(([t, ...rest]) => [Number(t) / 1000, ...rest]),
		},
	},
	"/market/history/kline": {
		status: "ok",
		data: bars.map(({ t, c }) => ({ id: t / 1000, close: Number(c) })),
	},
	"/api/v3/klines": tuple,
	"/v5/market/kline": { retCode: 0, result: { list: tuple } },
	"/api/v5/market/candles": { code: "0", msg: "", data: tuple },
	"/api/v2/spot/market/candles": { code: "00000", data: tuple },
};
test("all ten SDKs request public candles, ignore forming bars and sort by open time", async (t) => {
	const paths = new Set();
	mockTransport(t, ({ url, headers, body }) => {
		assert.doesNotMatch(
			JSON.stringify(headers),
			/api-key|authorization|signature/i,
		);
		assert.doesNotMatch(url.search, /signature/i);
		if (metadata[body.type]) return metadata[body.type];
		paths.add(url.pathname);
		return fixtures[url.pathname];
	});
	const rows = await scan({ period: 2, now: time + 5 });
	assert.equal(rows.length, 10);
	assert.deepEqual(
		rows.map((r) => r.venue),
		venues,
	);
	for (const row of rows) assert.equal(row.ulcerIndex, 10, JSON.stringify(row));
	assert.deepEqual(paths, new Set(Object.keys(fixtures)));
});
test("failures are isolated and safe, stale, gapped and unconfirmed data fail closed", async (t) => {
	mockTransport(t, ({ url }) => {
		if (url.pathname.includes("candlesticks")) throw Error("sensitive");
		if (url.pathname.includes("v5/market/candles"))
			return {
				code: "0",
				msg: "",
				data: tuple.map((row) => [...row.slice(0, 8), "0"]),
			};
		if (url.pathname.includes("klines")) return tuple.filter((_, i) => i !== 2);
		return fixtures[url.pathname];
	});
	const rows = await scan({
		period: 2,
		now: time,
		venues: ["gateio", "binance", "okx", "kucoin"],
	});
	assert.deepEqual(
		rows.map((r) => r.ok),
		[false, false, false, true],
	);
	assert.doesNotMatch(JSON.stringify(rows), /sensitive/);
	assert.equal(
		(await scan({ period: 2, now: time + hour * 3, venues: ["kucoin"] }))[0].ok,
		false,
	);
});

test("reject conflicting, malformed and explicitly unfinished candles", async (t) => {
	mockTransport(t, ({ url }) => {
		if (url.pathname.endsWith("klines"))
			return tuple.map((row) => [...row.slice(0, 6), time + hour]);
		if (url.pathname.endsWith("candlesticks"))
			return seconds.map((row) => [...row.slice(0, 7), "false"]);
		if (url.pathname.includes("v1/market/candles"))
			return {
				code: "200000",
				data: [...seconds, [String(time / 1000 - 3600), 0, "150"]],
			};
		return {
			code: "00000",
			data: tuple.map((row) => [...row.slice(0, 4), "0xb0"]),
		};
	});
	const rows = await scan({
		period: 2,
		now: time,
		venues: ["gateio", "binance", "bitget", "kucoin"],
	});
	for (const row of rows) assert.equal(row.ok, false);
});
