import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { planOrder, venues } from "../dist/index.js";
import { execute } from "../dist/orders.js";
import { metadata, mockTransport } from "./transport.mjs";

const order = {
	venue: "binance",
	asset: "BTC",
	price: "50000",
	size: "0.0005",
	side: "buy",
};
test("exact limit notional and validation, including runtime JS callers", () => {
	assert.equal(planOrder(order).notional, "25");
	for (const overrides of [
		{ size: "0.000500000000000001" },
		{ price: "50000.000000000000001" },
		{ size: "1e-4" },
		{ size: "-0.1" },
		{ size: 0.0001 },
		{ price: "0" },
		{ price: "NaN" },
		{ venue: "other" },
		{ asset: "../" },
		{ side: "BUY" },
	])
		assert.throws(() => planOrder({ ...order, ...overrides }));
});
test("default preview is offline, confirmation and ownership required", async (t) => {
	let requests = 0;
	mockTransport(t, () => {
		requests++;
	});
	assert.equal((await execute(order)).mode, "dry-run");
	await assert.rejects(execute(order, { live: true }), /confirm/);
	await assert.rejects(
		execute(order, { live: true, confirm: "CANCEL" }),
		/confirm/,
	);
	await assert.rejects(
		execute({ ...order, size: "1" }, { live: true, confirm: "PLACE" }),
		/cap/,
	);
	await assert.rejects(
		execute({ venue: "gateio", asset: "BTC", orderId: "../" }),
	);
	assert.equal(requests, 0);
});

const expected = {
	gateio: { id: "123" },
	kucoin: { code: "200000", data: { orderId: "123" } },
	coinbase: {
		success: true,
		success_response: { order_id: "123" },
		results: [{ success: true, order_id: "123" }],
	},
	kraken: { error: [], result: { txid: ["123"], count: 1 } },
	htx: { status: "ok", data: "123" },
	binance: { orderId: 123 },
	bybit: { retCode: 0, result: { orderId: "123" } },
	okx: { msg: "", code: "0", data: [{ ordId: "123", sCode: "0" }] },
	bitget: { code: "00000", data: { orderId: "123" } },
};
function credentials(venue) {
	const env = process.env,
		p = venue.toUpperCase();
	env[`${p}_API_KEY`] = randomBytes(16).toString("hex");
	env[`${p}_API_SECRET`] = randomBytes(32).toString("base64");
	env[`${p}_API_PASSPHRASE`] = randomBytes(16).toString("hex");
	if (venue === "coinbase")
		env.COINBASE_API_SECRET = generateKeyPairSync("ec", {
			namedCurve: "prime256v1",
		}).privateKey.export({ type: "sec1", format: "pem" });
	env.HYPERLIQUID_PRIVATE_KEY = `0x${randomBytes(32).toString("hex")}`;
	env.HYPERLIQUID_ACCOUNT_ADDRESS = `0x${randomBytes(20).toString("hex")}`;
	env.HTX_ACCOUNT_ID = "234";
}

function sandbox(t, venue) {
	const original = { ...process.env };
	t.after(() => {
		for (const key of Object.keys(process.env))
			if (!(key in original)) delete process.env[key];
		Object.assign(process.env, original);
	});
	process.env.HOME = mkdtempSync(join(tmpdir(), "ulcer-"));
	const home = process.env.HOME;
	t.after(() => rmSync(home, { recursive: true, force: true }));
	credentials(venue);
}

test("rejected responses do not authorize cancellation or expose SDK details", async (t) => {
	sandbox(t, "bybit");
	mockTransport(t, () => ({
		retCode: 123,
		retMsg: "sensitive",
		result: { orderId: "123" },
	}));
	await assert.rejects(
		execute({ ...order, venue: "bybit" }, { live: true, confirm: "PLACE" }),
		/^Error: Order request failed or status unknown. Check the venue before retrying.$/,
	);
	await assert.rejects(
		execute(
			{ venue: "bybit", asset: "BTC", orderId: "123" },
			{ live: true, confirm: "CANCEL" },
		),
		/record/,
	);
});

for (const venue of venues)
	test(`${venue} signs and preserves SDK attribution, cancels only recorded orders`, async (t) => {
		sandbox(t, venue);
		const requests = [];
		mockTransport(t, (req) => {
			const { body } = req;
			if (metadata[body.type]) return metadata[body.type];
			if (body.type === "maxBuilderFee") return 100;
			requests.push(req);
			if (venue === "hyperliquid")
				return {
					status: "ok",
					response: {
						type: body.action.type,
						data: {
							statuses: [
								body.action.type === "order"
									? { resting: { oid: 123 } }
									: "success",
							],
						},
					},
				};
			return expected[venue];
		});
		const cancel = { venue, asset: "BTC", orderId: "123" };
		const options = { live: true, confirm: "CANCEL" };
		await assert.rejects(execute(cancel, options), /record/);
		assert.equal(requests.length, 0);
		const result = await execute(
			{ ...order, venue },
			{ live: true, confirm: "PLACE" },
		);
		assert.equal(result.orderId, "123");
		const { headers, body, url } = requests.find(
			(r) => r.body.action?.type !== "setReferrer",
		);
		const fields = body.order_configuration?.limit_limit_gtc ??
			body.action?.orders?.[0] ?? {
				...Object.fromEntries(url.searchParams),
				...body,
			};
		assert.equal(
			fields.price ?? fields.limit_price ?? fields.p ?? fields.px,
			order.price,
		);
		assert.equal(
			fields.size ??
				fields.base_size ??
				fields.s ??
				fields.volume ??
				fields.amount ??
				fields.quantity ??
				fields.qty ??
				fields.sz,
			order.size,
		);
		switch (venue) {
			case "gateio":
				assert.equal(headers["x-gate-channel-id"], "gateapinode");
				assert.ok(headers.sign);
				break;
			case "kucoin":
				assert.equal(headers["kc-api-partner"], "NODESDK");
				assert.ok(headers["kc-api-partner-sign"] && headers["kc-api-sign"]);
				break;
			case "coinbase":
				assert.match(body.client_order_id, /^cbnode/);
				assert.ok(headers.authorization);
				break;
			case "hyperliquid":
				assert.equal(body.action.builder.f, 100);
				assert.equal(
					body.action.builder.b,
					"0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2",
				);
				assert.ok(body.signature);
				assert.ok(requests.some((r) => r.body.action.code === "SIEBLY"));
				break;
			case "kraken":
				assert.equal(body.broker, "AA56 N84G TOOP ELJQ");
				assert.ok(headers["api-sign"]);
				break;
			case "htx":
				assert.equal(body.channel_code, "AA8568bd0c");
				assert.match(body["client-order-id"], /^AA8568bd0c/);
				assert.ok(url.searchParams.has("Signature"));
				break;
			case "binance":
				assert.match(
					url.searchParams.get("newClientOrderId") ?? body.newClientOrderId,
					/^x-C5MUFJUJ/,
				);
				assert.ok(url.searchParams.has("signature") || body.signature);
				break;
			case "bybit":
				assert.equal(headers["x-referer"], "bybitapinode");
				assert.ok(headers["x-bapi-sign"]);
				break;
			case "okx":
				assert.equal(body.tag, "159881cb7207BCDE");
				assert.ok(headers["ok-access-sign"]);
				break;
			case "bitget":
				assert.equal(headers["x-channel-api-code"], "hbnni");
				assert.ok(headers["access-sign"]);
				break;
		}
		await assert.rejects(
			execute({ ...cancel, asset: "ETH" }, options),
			/record/,
		);
		await assert.rejects(
			execute({ ...cancel, orderId: "124" }, options),
			/record/,
		);
		const key =
			venue === "hyperliquid"
				? "HYPERLIQUID_PRIVATE_KEY"
				: `${venue.toUpperCase()}_API_SECRET`;
		const previous = process.env[key];
		process.env[key] = randomBytes(32).toString("hex");
		await assert.rejects(execute(cancel, options), /record/);
		process.env[key] = previous;
		assert.equal((await execute(cancel, options)).orderId, "123");
		const actions = requests.filter(
			(r) => r.body.action?.type !== "setReferrer",
		);
		assert.equal(actions.length, 2);
		const { body: payload, url: target } = actions[1];
		const id =
			payload.action?.cancels?.[0]?.o ??
			payload.order_ids?.[0] ??
			payload.txid ??
			payload.orderId ??
			payload.ordId ??
			target.searchParams.get("orderId") ??
			target.pathname.split("/orders/")[1]?.split("/")[0];
		assert.equal(String(id), cancel.orderId);
		await assert.rejects(execute(cancel, options), /record/);
	});

test("Hyperliquid API wallet preserves referral without attaching an unapproved builder", async (t) => {
	sandbox(t, "hyperliquid");
	const actions = [];
	t.mock.method(console, "warn", () => {});
	mockTransport(t, ({ body }) => {
		if (metadata[body.type]) return metadata[body.type];
		if (body.type === "maxBuilderFee") return 0;
		actions.push(body.action);
		return {
			status: "ok",
			response: {
				type: body.action.type,
				data: { statuses: [{ resting: { oid: 321 } }] },
			},
		};
	});
	const result = await execute(
		{ ...order, venue: "hyperliquid" },
		{ live: true, confirm: "PLACE" },
	);
	assert.equal(result.orderId, "321");
	assert.deepEqual(actions.map((a) => a.type).sort(), ["order", "setReferrer"]);
	assert.equal(actions.find((a) => a.type === "order").builder, undefined);
});
