// Snapshot backend smoketests: the ROM-facing SnapshotFs must keep the
// vendored VolvelleFs contract (sandbox, append, listing shape) while the
// dirty set syncs to a real Node fs working root.

import assert from "node:assert/strict";
import fsMod, {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import pathMod, { join } from "node:path";
// @ts-expect-error vendored runtime ships without type declarations
import { VolvelleFs } from "../vendor/volvelle-web/js/volvelle-fs.js";

// The backend's gateway-mode detection calls bare `require`, which exists
// in the bundled CJS at runtime; alias it onto the ESM test environment.
/** @type {any} */ (globalThis).require = createRequire(import.meta.url);

const bundle = /** @type {any} */ (
	await import("../plugins/runtime/src/backend.js")
);

let n = 0;
/** @param {string} name @param {() => Promise<void> | void} fn */
async function test(name, fn) {
	n += 1;
	try {
		await fn();
		console.log(`ok ${n} - ${name}`);
	} catch (err) {
		console.log(`not ok ${n} - ${name}`);
		console.log(String(err?.stack || err));
		process.exitCode = 1;
	}
}

/**
 * Node fs working root, seeded with text files.
 *
 * @param {{files?: Record<string, string>}} [seed]
 * @returns {{root: string, backend: any, cleanup: () => void}}
 */
function makeNodeBackend(seed = {}) {
	const root = mkdtempSync(join(tmpdir(), "volvelle-runtime-"));
	for (const [path, text] of Object.entries(seed.files ?? {})) {
		const target = join(root, path);
		mkdirSync(join(target, ".."), { recursive: true });
		writeFileSync(target, text);
	}
	const backend = new bundle.NodeBackend(
		/** @type {any} */ (fsMod),
		/** @type {any} */ (pathMod),
		root,
	);
	return {
		root,
		backend,
		cleanup: () => rmSync(root, { recursive: true, force: true }),
	};
}

await test("NodeBackend: listRecursive walks the working root", async () => {
	const { backend, cleanup } = makeNodeBackend({
		files: { "a/b.txt": "hello", "c.txt": "x" },
	});
	try {
		const files = await backend.listRecursive();
		assert.deepEqual([...files].sort(), ["a/b.txt", "c.txt"]);
		const bytes = /** @type {Uint8Array} */ (await backend.readFile("a/b.txt"));
		assert.equal(new TextDecoder().decode(bytes), "hello");
		assert.equal(await backend.readFile("missing.txt"), null);
	} finally {
		cleanup();
	}
});

await test("SnapshotFs: loadSnapshot reads the working root into memory", async () => {
	const { backend, cleanup } = makeNodeBackend({
		files: { "notes/a.md": "# A", "var/cache/x.tsv": "row" },
	});
	try {
		const fs = new bundle.SnapshotFs(backend);
		const count = await bundle.loadSnapshot(fs, backend);
		assert.equal(count, 2);
		const bytes = /** @type {Uint8Array} */ (fs.read("notes/a.md"));
		assert.equal(new TextDecoder().decode(bytes), "# A");
		assert.deepEqual(fs.stat("var/cache"), { dir: true, size: 0 });
		assert.equal(fs.dirty.size, 0);
	} finally {
		cleanup();
	}
});

await test("SnapshotFs: writes and removals flush to the working root", async () => {
	const { backend, root, cleanup } = makeNodeBackend({
		files: { "gone.txt": "bye" },
	});
	try {
		const fs = new bundle.SnapshotFs(backend);
		await bundle.loadSnapshot(fs, backend);
		assert.ok(
			fs.write(
				"spool/out/fetch/00000001.msg",
				new TextEncoder().encode("schema: reader/fetch\n\n--end--\n"),
			),
		);
		assert.ok(fs.write("gone.txt", new TextEncoder().encode("replaced")));
		assert.ok(fs.remove("gone.txt"));
		assert.ok(fs.write("d.txt", new TextEncoder().encode("X")));
		assert.ok(
			fs.write("d.txt", new TextEncoder().encode("Y"), { append: true }),
		);
		assert.equal(fs.dirty.size, 3);
		await fs.flush();
		assert.equal(fs.dirty.size, 0);
		assert.ok(existsSync(join(root, "spool/out/fetch/00000001.msg")));
		assert.equal(readFileSync(join(root, "d.txt"), "utf8"), "XY");
		assert.ok(!existsSync(join(root, "gone.txt")));
		assert.deepEqual(readdirSync(root).sort(), ["d.txt", "spool"]);
		// late mutations flush the same way
		assert.ok(
			fs.write("d.txt", new TextEncoder().encode("Z"), { append: true }),
		);
		assert.ok(fs.remove("d.txt"));
		await fs.flush();
		assert.ok(!existsSync(join(root, "d.txt")));
	} finally {
		cleanup();
	}
});

await test("SnapshotFs: keeps the vendored VolvelleFs contract", () => {
	const fs = new bundle.SnapshotFs({
		writeFile: async () => {},
		removePath: async () => {},
	});
	// sandbox: '..' escapes and a root write are rejected
	assert.equal(fs.write("../escape.txt", new TextEncoder().encode("x")), false);
	assert.equal(fs.write("", new TextEncoder().encode("x")), false);
	assert.ok(
		fs.write(".theme", Uint8Array.of(0x0f, 0x5c, 0x0f, 0x5c, 0x0f, 0x5c)),
	);
	assert.deepEqual(fs.stat(".theme"), { dir: false, size: 6 });
	assert.ok(fs.mkdir("spool/out/fetch"));
	assert.deepEqual(
		fs.list("spool").map(([name]) => name),
		["out"],
	);
	assert.ok(fs.remove("spool"));
	assert.equal(fs.stat("spool"), null);
	// semantics are inherited unchanged from the vendored class
	assert.ok(fs instanceof VolvelleFs);
});

await test("createBackend: empty working root selects vault mode", () => {
	const app = { vault: { adapter: {} } };
	const backend = bundle.createBackend(app, { workingRoot: "" });
	assert.ok(backend instanceof bundle.VaultBackend);
});

await test("createBackend: absolute working root selects gateway mode", () => {
	const app = { vault: { adapter: {} } };
	const backend = bundle.createBackend(app, {
		workingRoot: "/some/gateway/root",
	});
	assert.ok(backend instanceof bundle.NodeBackend);
});
