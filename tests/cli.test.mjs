import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../dist/commands.js";
import { mockTransport } from "./transport.mjs";

async function invoke(args) {
	const out = [],
		err = [];
	const code = await run(
		args.split(" "),
		(s) => out.push(s),
		(s) => err.push(s),
	);
	return { code, out: out.join("\n"), err: err.join("\n") };
}

test("table and JSON scan reports include partial failures", async (t) => {
	const hour = 3600000;
	const now = Math.floor(Date.now() / hour) * hour;
	mockTransport(t, ({ url }) => {
		if (url.pathname.includes("klines"))
			return [110, 99, 99].map((c, i) => [now - (3 - i) * hour, 0, 0, 0, c]);
		throw Error("sensitive");
	});
	const args = "scan --venue binance,bybit --period 2";
	const result = await invoke(args);
	assert.equal(result.code, 0);
	assert.match(result.out, /Ulcer/);
	assert.match(result.out, /7\.071/);
	assert.match(result.out, /bybit/);
	assert.doesNotMatch(result.out, /sensitive/);
	const json = await invoke(`${args} --json`);
	const rows = JSON.parse(json.out);
	assert.equal(rows[0].close, 99);
	assert.equal(rows[1].ok, false);
	assert.equal((await invoke("scan --venue bybit")).code, 1);
});

const args = "order --venue hyperliquid --side sell --price 2 --size 4";
test("orders preview by default and live disclosure precedes confirmation errors", async (t) => {
	let calls = 0;
	mockTransport(t, () => {
		calls++;
	});
	const preview = await invoke(`${args} --json`);
	assert.equal(JSON.parse(preview.out).mode, "dry-run");
	assert.equal(JSON.parse(preview.out).notional, "8");
	const result = await invoke(`${args} --live`);
	assert.equal(result.code, 1);
	assert.match(result.err, /Hyperliquid.*SIEBLY.*0\.1%.*confirm/s);
	assert.match(
		(await invoke("cancel --venue okx --order-id 123")).out,
		/dry-run/,
	);
	assert.equal(calls, 0);
});
test("invalid input fails without echoing unexpected values", async (t) => {
	let calls = 0;
	mockTransport(t, () => {
		calls++;
	});
	for (const cmd of [
		"scan --period 1",
		"scan --period 2.5",
		"scan --venue unknown",
		"scan --live",
		"scan --venue okx,okx",
		"cancel --venue bybit",
		`${args} --side buy`,
		`${args} --confirm PLACE`,
		`${args} --api-key sensitive`,
		`${args} --live --confirm CANCEL`,
		"order --venue binance --side buy --size 1 --price 26 --live --confirm PLACE",
	]) {
		const result = await invoke(cmd);
		assert.equal(result.code, 1, cmd);
		assert.doesNotMatch(result.err, /sensitive/);
	}
	assert.equal(calls, 0);
});
