import { createHmac } from "node:crypto";
import { access, mkdir, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { credentials, submit } from "./signed.js";
import { market, type Venue } from "./venues.js";

export interface LimitOrder {
	venue: Venue;
	asset: string;
	side: "buy" | "sell";
	price: string;
	size: string;
}
interface Cancellation {
	venue: Venue;
	asset: string;
	orderId: string;
}
const Exact = Decimal.clone({ precision: 72 });
export const maxNotional = 25;

export function planOrder({ venue, asset, side, price, size }: LimitOrder) {
	const symbol = market(venue, asset);
	if (side !== "buy" && side !== "sell")
		throw Error("Side must be buy or sell");
	for (const value of [price, size]) {
		if (
			typeof value !== "string" ||
			!/^(0|[1-9]\d{0,17})(\.\d{1,18})?$/.test(value) ||
			!new Exact(value).gt(0)
		)
			throw Error("Price and size must be positive plain decimals");
	}
	const product = new Exact(price).times(size);
	if (product.gt(maxNotional))
		throw Error("Limit notional exceeds cap of 25 quote units");
	return {
		venue,
		asset,
		symbol,
		side,
		price,
		size,
		notional: product.toFixed(),
	};
}

export type Action =
	ReturnType<typeof planOrder> | (Cancellation & { symbol: string });

function validateId(id: unknown) {
	if (typeof id === "number" && Number.isSafeInteger(id) && id > 0)
		return String(id);
	if (typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) return id;
	throw Error("Invalid order ID");
}

export async function execute(
	input: LimitOrder | Cancellation,
	{ live = false, confirm }: { live?: boolean; confirm?: string } = {},
) {
	const { venue, asset } = input;
	const action: Action =
		"orderId" in input
			? {
					venue,
					asset,
					symbol: market(venue, asset),
					orderId: validateId(input.orderId),
				}
			: planOrder(input);
	const command = "orderId" in action ? "CANCEL" : "PLACE";
	if (!live) {
		if (confirm !== undefined) throw Error("Confirmation requires --live");
		return { mode: "dry-run", command, ...action };
	}
	if (live !== true || confirm !== command)
		throw Error(`Live operation requires --confirm ${command}`);
	const auth = credentials(venue);
	const dir = join(homedir(), ".ulcer", "orders");
	// Only persist opaque markers for accepted orders. Bind each to the account and market.
	function marker(id: string) {
		const digest = createHmac("sha256", auth.apiSecret)
			.update(
				JSON.stringify([
					"ulcer:v1",
					auth.apiKey,
					auth.account,
					venue,
					asset,
					id,
				]),
			)
			.digest("hex");
		return join(dir, digest);
	}
	if ("orderId" in action) {
		try {
			await access(marker(action.orderId));
		} catch {
			throw Error("No matching local order record for this account and market");
		}
	} else {
		try {
			await mkdir(dir, { recursive: true, mode: 0o700 });
		} catch {
			throw Error("Cannot initialize local order records");
		}
	}
	let orderId: string;
	try {
		orderId = validateId(await submit(action, auth));
		if ("orderId" in action && orderId !== action.orderId) throw Error();
	} catch {
		throw Error(
			"Order request failed or status unknown. Check the venue before retrying.",
		);
	}
	try {
		if (command === "PLACE")
			await writeFile(marker(orderId), "", { mode: 0o600, flag: "wx" });
		else await unlink(marker(orderId));
	} catch {
		throw Error(
			`Venue accepted request for ${orderId} but local record update failed. Check the venue.`,
		);
	}
	return { mode: "live", command, ...action, orderId };
}
