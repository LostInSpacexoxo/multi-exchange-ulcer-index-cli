import type { Action } from "./orders.js";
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
import type { Venue } from "./venues.js";

function env(name: string) {
	const value = process.env[name];
	if (!value?.trim()) throw Error(`Missing ${name}`);
	return value;
}
export function credentials(venue: Venue) {
	const prefix = venue.toUpperCase();
	if (venue === "hyperliquid")
		return {
			apiKey: env("HYPERLIQUID_ACCOUNT_ADDRESS"),
			apiSecret: env("HYPERLIQUID_PRIVATE_KEY"),
			account: "",
			pass: "",
		};
	return {
		apiKey: env(`${prefix}_API_KEY`),
		apiSecret: env(`${prefix}_API_SECRET`),
		account: venue === "htx" ? env("HTX_ACCOUNT_ID") : "",
		pass: ["kucoin", "okx", "bitget"].includes(venue)
			? env(`${prefix}_API_PASSPHRASE`)
			: "",
	};
}

export async function submit(
	action: Action,
	{ apiKey, apiSecret, account, pass }: ReturnType<typeof credentials>,
) {
	const { venue, symbol } = action;
	const auth = { ...transport, apiKey, apiSecret };
	const cancel = "orderId" in action;
	switch (venue) {
		case "gateio": {
			const client = new Gate(auth);
			const r = cancel
				? await client.cancelSpotOrder({
						order_id: action.orderId,
						currency_pair: symbol,
					})
				: await client.submitSpotOrder({
						currency_pair: symbol,
						account: "spot",
						type: "limit",
						side: action.side,
						amount: action.size,
						price: action.price,
					});
			return r.id;
		}
		case "kucoin": {
			const client = new Kucoin({ ...auth, apiPassphrase: pass });
			const r = cancel
				? await client.cancelHFOrder({ orderId: action.orderId, symbol })
				: await client.submitHFOrder({
						symbol,
						type: "limit",
						side: action.side,
						size: action.size,
						price: action.price,
					});
			if (r.code === "200000") return r.data.orderId;
			break;
		}
		case "coinbase": {
			const client = new Coinbase(auth);
			if (cancel) {
				const [r] = (await client.cancelOrders({ order_ids: [action.orderId] }))
					.results;
				if (r?.success) return r.order_id;
			} else {
				const r = await client.submitOrder({
					product_id: symbol,
					side: action.side === "buy" ? "BUY" : "SELL",
					order_configuration: {
						limit_limit_gtc: {
							base_size: action.size,
							limit_price: action.price,
							post_only: false,
						},
					},
				});
				if (r.success) return r.success_response?.order_id;
			}
			break;
		}
		case "hyperliquid": {
			const client = new Hyperliquid({
				...transport,
				privateKey: apiSecret,
				accountAddress: apiKey,
			});
			if (cancel) {
				const id = Number(action.orderId);
				if (!Number.isSafeInteger(id)) throw Error();
				const r = await client.cancelOrders({
					cancels: [{ a: symbol, o: id }],
				});
				if (r.status === "ok" && r.response.data.statuses[0] === "success")
					return id;
			} else {
				const r = await client.submitOrder({
					orders: [
						{
							a: symbol,
							b: action.side === "buy",
							p: action.price,
							s: action.size,
							r: false,
							t: { limit: { tif: "Gtc" } },
						},
					],
				});
				if (r.status === "ok") {
					const status = r.response.data.statuses[0];
					if (status && !("error" in status))
						return ("filled" in status ? status.filled : status.resting).oid;
				}
			}
			break;
		}
		case "kraken": {
			const client = new Kraken(auth);
			if (cancel) {
				const r = await client.cancelOrder({ txid: action.orderId });
				if (!r.error.length && r.result.count === 1) return action.orderId;
			} else {
				const r = await client.submitOrder({
					pair: symbol,
					type: action.side,
					ordertype: "limit",
					price: action.price,
					volume: action.size,
				});
				if (!r.error.length) return r.result.txid[0];
			}
			break;
		}
		case "htx": {
			const client = new Htx(auth);
			const r = cancel
				? await client.cancelOrderById({ orderId: action.orderId })
				: await client.submitOrder({
						"account-id": account,
						symbol,
						type: action.side === "buy" ? "buy-limit" : "sell-limit",
						price: action.price,
						amount: action.size,
						source: "spot-api",
					});
			if (r.status === "ok") return r.data;
			break;
		}
		case "binance": {
			const client = new Binance({
				...transport,
				api_key: apiKey,
				api_secret: apiSecret,
				disableTimeSync: true,
			});
			const r = cancel
				? await client.cancelOrder({ symbol, orderId: action.orderId })
				: await client.submitNewOrder({
						symbol,
						type: "LIMIT",
						timeInForce: "GTC",
						side: action.side === "buy" ? "BUY" : "SELL",
						price: action.price,
						quantity: action.size,
					});
			return r.orderId;
		}
		case "bybit": {
			const client = new Bybit({
				...transport,
				key: apiKey,
				secret: apiSecret,
			});
			const r = cancel
				? await client.cancelOrder({
						category: "spot",
						symbol,
						orderId: action.orderId,
					})
				: await client.submitOrder({
						category: "spot",
						symbol,
						orderType: "Limit",
						side: action.side === "buy" ? "Buy" : "Sell",
						qty: action.size,
						price: action.price,
					});
			if (r.retCode === 0) return r.result.orderId;
			break;
		}
		case "okx": {
			const client = new Okx({ ...auth, apiPass: pass });
			const [r] = cancel
				? await client.cancelOrder({ instId: symbol, ordId: action.orderId })
				: await client.submitOrder({
						instId: symbol,
						tdMode: "cash",
						side: action.side,
						ordType: "limit",
						sz: action.size,
						px: action.price,
					});
			if (r?.sCode === "0") return r.ordId;
			break;
		}
		case "bitget": {
			const client = new Bitget({ ...auth, apiPass: pass });
			const r = cancel
				? await client.spotCancelOrder({ symbol, orderId: action.orderId })
				: await client.spotSubmitOrder({
						symbol,
						orderType: "limit",
						force: "gtc",
						side: action.side,
						size: action.size,
						price: action.price,
					});
			if (r.code === "00000") return r.data.orderId;
			break;
		}
	}
	throw Error();
}
