// Vendored ROM artifacts: both ROMs parse through the vendored
// rom-meta.js, so the leaf titles and picker names come from the same
// metadata block the PWA generator reads.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error vendored runtime ships without type declarations
import {
	displayName,
	parseMetadata,
} from "../vendor/volvelle-web/js/rom-meta.js";

let n = 0;
/** @param {string} name @param {() => void} fn */
function test(name, fn) {
	n += 1;
	try {
		fn();
		console.log(`ok ${n} - ${name}`);
	} catch (err) {
		console.log(`not ok ${n} - ${name}`);
		console.log(String(err?.stack || err));
		process.exitCode = 1;
	}
}

test("calculator.rom parses as Calculator with an app icon", () => {
	const bytes = new Uint8Array(readFileSync("roms/calculator/calculator.rom"));
	assert.ok(bytes.length > 0);
	const meta = /** @type {any} */ (parseMetadata(bytes));
	assert.equal(displayName(meta), "Calculator");
	assert.ok(meta.fields[131], "icon tag 0x83 present");
});

test("roms/index.json matches the vendored directories", () => {
	const index = JSON.parse(readFileSync("roms/index.json", "utf8"));
	const ids = index.roms.map((entry) => entry.id).sort();
	assert.deepEqual(ids, ["calculator", "status"]);
});

test("status.rom parses as Volvelle Status", () => {
	const bytes = new Uint8Array(readFileSync("roms/status/status.rom"));
	assert.ok(bytes.length > 0);
	const meta = /** @type {any} */ (parseMetadata(bytes));
	assert.equal(displayName(meta), "Volvelle Status");
});
