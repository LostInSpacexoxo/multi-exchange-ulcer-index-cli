import { scan } from "../dist/index.js";

if (process.env.RUN_LIVE_TESTS !== "1") {
	console.log("SKIP public production reads (requires RUN_LIVE_TESTS=1)");
} else {
	for (const row of await scan()) {
		if (row.ok)
			console.log("PASS", row.venue, row.symbol, row.closedAt, row.ulcerIndex);
		else {
			console.error("FAIL", row.venue, row.error);
			process.exitCode = 1;
		}
	}
}
