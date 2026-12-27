export function validatePeriod(period: number) {
	if (!Number.isInteger(period) || period < 2 || period > 100)
		throw new RangeError("Period must be an integer from 2 to 100");
}

/** Latest reading from chronological positive closes, with a full rolling peak for each drawdown. */
export function ulcerIndex(closes: readonly number[], period = 14) {
	validatePeriod(period);
	if (closes.length < 2 * period - 1)
		throw new RangeError("Need at least 2N-1 closes");
	for (const x of closes)
		if (!Number.isFinite(x) || x <= 0) throw new RangeError("Invalid close");
	let squares = 0,
		drawdown = 0,
		worstDrawdown = 0;
	for (let i = closes.length - period; i < closes.length; i++) {
		const high = Math.max(...closes.slice(i + 1 - period, i + 1));
		drawdown = ((Number(closes[i]) - high) / high) * 100;
		worstDrawdown = Math.min(worstDrawdown, drawdown);
		squares += drawdown ** 2;
	}
	return { ulcerIndex: Math.sqrt(squares / period), drawdown, worstDrawdown };
}
