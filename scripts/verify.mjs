import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "ulcer-consumer-"));
const name = "multi-exchange-ulcer-index-cli";
function run(bin, args) {
	return execFileSync(bin, args, { cwd: dir, encoding: "utf8" });
}
try {
	execFileSync("npm", ["pack", "--pack-destination", dir, "--silent"], {
		stdio: "inherit",
	});
	const [file] = readdirSync(dir);
	assert.equal(file, `${name}-0.1.0.tgz`);
	const files = run("tar", ["-tzf", file]).trim().split("\n");
	for (const entry of files) {
		assert.match(
			entry,
			/^package\/(?:LICENSE|README\.md|package\.json|dist\/[a-z-]+\.(?:js|d\.ts))$/,
		);
		const content = run("tar", ["-xOzf", file, entry]);
		const sensitive = [
			/[\\/](?:home|Users|workspace|private[\\/]var|tmp)[\\/]/i,
			/-----BEGIN [^-]*PRIVATE KEY-----/,
			/(?:gh[pousr]_|github_pat_|npm_|sk-|AKIA|ASIA)[A-Za-z0-9_-]{16,}/,
			/(?:api[_-]?(?:secret|key)|private[_-]?key|password|passphrase|token|secret)["']?\s*[:=]\s*["'][^"'\n]{6,}["']/i,
			/(?:^|[^a-f0-9])(?:0x)?[a-f0-9]{64}(?:$|[^a-f0-9])/i,
			/https?:\/\/[^\s/]+:[^\s/]+@/i,
		];
		assert.ok(
			!sensitive.some((pattern) => pattern.test(content)),
			`Possible secret or private path in ${entry}`,
		);
	}
	console.log("PASS archive scan");
	writeFileSync(
		join(dir, "package.json"),
		JSON.stringify({ private: true, type: "module" }),
	);
	run("npm", [
		"install",
		"--ignore-scripts",
		"--no-audit",
		"--no-fund",
		join(dir, file),
	]);
	const cli = join(dir, "node_modules", ".bin", "ulcer");
	assert.match(run(cli, ["--help"]), /Ulcer Index/);
	const result = JSON.parse(
		run(cli, [
			"order",
			"--venue",
			"gateio",
			"--side",
			"buy",
			"--price",
			"10",
			"--size",
			"2",
			"--json",
		]),
	);
	assert.equal(result.mode, "dry-run");
	assert.equal(result.notional, "20");
	console.log("PASS isolated CLI");
	run(process.execPath, [
		"--input-type=module",
		"-e",
		`
import {ulcerIndex,venues,scan,planOrder} from '${name}'
if(ulcerIndex([2,2,2],2).ulcerIndex!==0||venues.length!==10||typeof scan!=='function'||typeof planOrder!=='function') process.exit(1)
`,
	]);
	console.log("PASS ESM consumer");
	writeFileSync(
		join(dir, "consumer.mts"),
		`
import {scan,ulcerIndex,planOrder,type Venue,type ScanRow,type LimitOrder} from '${name}'
const venue:Venue='kraken'
const rows:ScanRow[]=await scan({venues:[venue]})
for(const r of rows) {const value:number|string=r.ok?r.ulcerIndex:r.error}
const order:LimitOrder={venue,asset:'BTC',side:'buy',price:'100',size:'0.1'}
const amount:string=planOrder(order).notional
const dd:number=ulcerIndex([2,3,4],2).drawdown
// @ts-expect-error unsupported venue
scan({venues:['unknown']})
`,
	);
	run(process.execPath, [
		resolve("node_modules/typescript/bin/tsc"),
		"--strict",
		"--noEmit",
		"--module",
		"NodeNext",
		"--target",
		"ES2023",
		"consumer.mts",
	]);
	console.log("PASS TypeScript consumer");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
