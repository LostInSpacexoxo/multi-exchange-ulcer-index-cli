import { parseArgs } from "node:util";
import { type ScanRow, scan } from "./market.js";
import { execute } from "./orders.js";
import { type Venue, venues } from "./venues.js";

const disclosure =
	"Hyperliquid perpetuals: the SDK attempts the SIEBLY referral on orders and cancels. Approved orders include a 0.1% builder fee. A main-wallet key may automatically approve it. Use an API wallet.";
const help = `ulcer 0.1.0 — hourly Ulcer Index (%) on closed candles

ulcer [scan] [--venue NAME[,NAME...]] [--period N]
ulcer order --venue NAME --side buy|sell --price PRICE --size BASE_UNITS
ulcer cancel --venue NAME --order-id ID

All commands accept --asset BTC and --json. Scans default to all venues and N=14 (2–100).
Venues: ${venues.join(", ")}
Orders are limit only, capped at 25 quote units. Orders and cancels preview offline.
Live orders require --live --confirm PLACE, cancellations require --live --confirm CANCEL.
${disclosure}`;

function table(rows: ScanRow[]) {
	const lines = [
		[
			"Venue",
			"Market",
			"Closed UTC",
			"Close",
			"Ulcer %",
			"Now DD %",
			"Worst DD %",
			"Error",
		],
	];
	for (const r of rows)
		lines.push(
			r.ok
				? [
						r.venue,
						r.symbol,
						r.closedAt,
						String(r.close),
						r.ulcerIndex.toFixed(4),
						r.drawdown.toFixed(4),
						r.worstDrawdown.toFixed(4),
						"",
					]
				: [r.venue, r.symbol, "-", "-", "-", "-", "-", r.error],
		);
	const widths =
		lines[0]?.map((_, i) =>
			Math.max(...lines.map((line) => line[i]?.length ?? 0)),
		) ?? [];
	return lines
		.map((line) =>
			line
				.map((value, i) => value.padEnd(widths[i] ?? 0))
				.join("  ")
				.trimEnd(),
		)
		.join("\n");
}

function parse(args: string[]) {
	const str = { type: "string" } as const;
	const bool = { type: "boolean" } as const;
	try {
		const { values, tokens } = parseArgs({
			args,
			tokens: true,
			options: {
				venue: str,
				asset: str,
				period: str,
				json: bool,
				help: { ...bool, short: "h" },
				version: bool,
				side: str,
				size: str,
				price: str,
				"order-id": str,
				live: bool,
				confirm: str,
			},
		});
		const names = tokens.flatMap((t) => (t.kind === "option" ? [t.name] : []));
		if (new Set(names).size !== names.length) throw Error();
		return values;
	} catch {
		throw Error("Invalid or duplicate argument. See ulcer --help");
	}
}
function venueName(value: string): Venue {
	const venue = venues.find((v) => v === value);
	if (!venue) throw Error("Specify one supported venue name per entry");
	return venue;
}

export async function run(
	argv: string[],
	out: (message: string) => void = console.log,
	err: (message: string) => void = console.error,
): Promise<number> {
	const args = [...argv];
	const command = args[0]?.startsWith("-") ? "scan" : (args.shift() ?? "scan");
	if (args.includes("--live")) err(disclosure);
	try {
		const flags = parse(args);
		if (flags.help || flags.version) {
			out(flags.version ? "0.1.0" : help);
			return 0;
		}
		const asset = flags.asset ?? "BTC";
		const {
			venue,
			side,
			size,
			price,
			period,
			live = false,
			confirm,
			"order-id": orderId,
		} = flags;
		if (command === "scan") {
			if (
				[side, size, price, orderId, flags.live, confirm].some(
					(x) => x !== undefined,
				)
			)
				throw Error("Unexpected order option for scan");
			if (period !== undefined && !/^\d+$/.test(period))
				throw Error("Invalid period");
			const rows = await scan({
				asset,
				period: Number(period ?? 14),
				venues: venue === undefined ? venues : venue.split(",").map(venueName),
			});
			out(flags.json ? JSON.stringify(rows) : table(rows));
			return rows.some((r) => r.ok) ? 0 : 1;
		}
		if (command !== "order" && command !== "cancel")
			throw Error("Expected scan, order or cancel");
		if (period !== undefined) throw Error("Period is for scans only");
		const target = { venue: venueName(venue ?? ""), asset };
		const options = confirm === undefined ? { live } : { live, confirm };
		let result: Awaited<ReturnType<typeof execute>>;
		if (command === "order") {
			if (
				orderId !== undefined ||
				!price ||
				!size ||
				(side !== "buy" && side !== "sell")
			)
				throw Error("Order requires --side buy|sell, --price and --size");
			result = await execute({ ...target, side, price, size }, options);
		} else {
			if (!orderId || [price, size, side].some((x) => x !== undefined))
				throw Error("Cancel requires --order-id and no order parameters");
			result = await execute({ ...target, orderId }, options);
		}
		out(
			flags.json
				? JSON.stringify(result)
				: Object.entries(result)
						.map(([k, v]) => k.padEnd(12) + v)
						.join("\n"),
		);
		return 0;
	} catch (error) {
		const message = error instanceof Error ? error.message : "Command failed";
		err(argv.includes("--json") ? JSON.stringify({ error: message }) : message);
		return 1;
	}
}
