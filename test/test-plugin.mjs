// Plugin-level smoketests: load the built plugin bundle against a mock
// obsidian module and a mock vault, then drive the ROM leaf lifecycle —
// boot wiring, restart on exit, leaf-scoped keys, launch handling, and
// flush on close. The vendored runtime keeps its own browser test suite;
// these tests cover the glue.

import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";

mkdirSync("test/tmp", { recursive: true });
copyFileSync("plugins/runtime/main.js", "test/tmp/bundle-under-test.cjs");

const notices = [];

class Notice {
	constructor(message) {
		notices.push(String(message));
	}
}

/** Generic DOM stand-in. */
class StubElement {
	constructor(tag = "div") {
		this.tagName = tag.toUpperCase();
		this.id = "";
		this.hidden = false;
		this.children = [];
		/** @type {Map<string, Set<(event?: any) => void>>} */
		this.handlers = new Map();
		this.className = "";
	}

	get isConnected() {
		return true;
	}

	empty() {
		this.children = [];
	}

	addClass() {}

	appendChild(child) {
		this.children.push(child);
		return child;
	}

	addEventListener(type, handler) {
		const set = this.handlers.get(type) ?? new Set();
		set.add(handler);
		this.handlers.set(type, set);
	}

	removeEventListener(type, handler) {
		this.handlers.get(type)?.delete(handler);
	}

	remove() {}

	focus() {}

	/**
	 * @param {string} type
	 * @param {any} [event]
	 */
	async fire(type, event = {}) {
		for (const handler of [...(this.handlers.get(type) ?? [])]) {
			await handler(event);
		}
	}
}

class FakeRunner extends StubElement {
	constructor() {
		super("volvelle-runner");
		/** @type {{ bytes: Uint8Array, workdir: string, env: any }[]} */
		this.runs = [];
		this.stops = 0;
		this.emu = {
			controller: {
				disposed: 0,
				/** @type {any[]} */
				keyEvents: [],
				/** @type {any[]} */
				pasteEvents: [],
				dispose() {
					this.disposed += 1;
				},
				on_keybutton(event) {
					this.keyEvents.push(event);
				},
				on_paste(event) {
					this.pasteEvents.push(event);
				},
			},
		};
		this.canvas = new StubElement("canvas");
	}

	/**
	 * @param {Uint8Array} bytes
	 * @param {string} workdir
	 * @param {any} env
	 */
	async run(bytes, workdir, env) {
		this.runs.push({ bytes, workdir, env });
	}

	stop() {
		this.stops += 1;
	}
}

class MockLeaf {
	/**
	 * @param {any} app
	 */
	constructor(app) {
		this.app = app;
		this.view = null;
		this.viewStates = [];
		this.detached = false;
	}

	/**
	 * @param {any} state
	 */
	async setViewState(state) {
		this.viewStates.push(state);
		const factory = this.app.workspace.viewFactory;
		if (state.type === "volvelle-rom-view" && factory) {
			const view = factory(this);
			await view.setState(state.state ?? {});
			await view.onOpen();
			this.view = view;
		}
	}

	async detach() {
		this.detached = true;
	}
}

class MockAdapter {
	constructor() {
		/** @type {Map<string, Uint8Array>} */
		this.files = new Map();
	}

	/**
	 * @param {string} path
	 * @param {Uint8Array} bytes
	 */
	seedFile(path, bytes) {
		this.files.set(path, bytes);
	}

	/**
	 * @param {string} p
	 */
	async exists(p) {
		return this.files.has(p);
	}

	/**
	 * @param {string} p
	 */
	async read(p) {
		const bytes = this.files.get(p);
		if (!bytes) throw new Error(`missing ${p}`);
		return new TextDecoder().decode(bytes);
	}

	/**
	 * @param {string} p
	 */
	async readBinary(p) {
		const bytes = this.files.get(p);
		if (!bytes) throw new Error(`missing ${p}`);
		return bytes;
	}

	/**
	 * @param {string} p
	 * @param {ArrayBuffer} data
	 */
	async writeBinary(p, data) {
		this.files.set(p, new Uint8Array(data));
	}

	/**
	 * @param {string} p
	 */
	async mkdir(p) {
		this.files.set(p, new Uint8Array(0));
	}

	/**
	 * @param {string} p
	 */
	async list(p) {
		const prefix = p === "/" ? "" : p.endsWith("/") ? p : `${p}/`;
		/** @type {string[]} */
		const files = [];
		/** @type {Set<string>} */
		const folders = new Set();
		for (const key of this.files.keys()) {
			if (!key.startsWith(prefix)) continue;
			const rest = key.slice(prefix.length);
			if (rest === "") continue;
			if (rest.includes("/")) {
				folders.add(`${prefix}${rest.split("/")[0]}`);
			} else {
				files.push(key);
			}
		}
		return { files, folders: [...folders] };
	}

	/**
	 * @param {string} p
	 */
	async remove(p) {
		for (const key of [...this.files.keys()]) {
			if (key === p || key.startsWith(`${p}/`)) this.files.delete(key);
		}
	}

	/**
	 * @param {string} p
	 */
	getResourcePath(p) {
		return `app://test/${p}`;
	}
}

// ---------------------------------------------------------------- mocks

class StubView {
	/**
	 * @param {MockLeaf} leaf
	 */
	constructor(leaf) {
		this.leaf = leaf;
		this.app = leaf.app;
		this.contentEl = new StubElement();
		this.navigation = true;
	}

	/**
	 * @param {any} _state
	 * @param {unknown} _result
	 */
	async setState(_state, _result) {}
}

class ItemView extends StubView {}

class Plugin {
	/**
	 * @param {any} app
	 * @param {any} manifest
	 */
	constructor(app, manifest) {
		this.app = app;
		this.manifest = manifest;
		/** @type {any[]} */
		this.commands = [];
	}

	/**
	 * @param {any} cmd
	 */
	addCommand(cmd) {
		this.commands.push(cmd);
		return cmd;
	}

	addSettingTab() {}

	/**
	 * @param {string} _type
	 * @param {(leaf: MockLeaf) => unknown} factory
	 */
	registerView(_type, factory) {
		this.pluginViewFactory = factory;
	}

	registerEvent() {}
	registerDomEvent() {}
	registerInterval(id) {
		return id;
	}
	async loadData() {
		return null;
	}
	async saveData() {}
}

class FuzzySuggestModal {
	constructor(app) {
		this.app = app;
	}
	open() {}
}

class PluginSettingTab {}
class Setting {
	setName() {
		return this;
	}
	setDesc() {
		return this;
	}
	addText() {
		return this;
	}
}

const obsidianMock = {
	Plugin,
	ItemView,
	Notice,
	FuzzySuggestModal,
	PluginSettingTab,
	Setting,
};

// Route the bundle's require("obsidian") to the mock, and shim the DOM
// globals the vendored runner module touches at import time.
const require = createRequire(import.meta.url);
const originalLoad = /** @type {any} */ (Module)._load;
/** @type {boolean} */
let hooked = false;
if (!hooked) {
	/** @type {any} */ (Module)._load = function (
		/** @type {string} */ request,
		.../** @type {any[]} */ args
	) {
		if (request === "obsidian") return obsidianMock;
		return originalLoad.apply(this, [request, ...args]);
	};
	hooked = true;
}

class HTMLElementShim {}
/** @type {any} */ (globalThis).HTMLElement = HTMLElementShim;
/** @type {any} */ (globalThis).customElements = { define() {} };

/** @type {any} */ (globalThis).document = {
	/**
	 * @param {string} tag
	 */
	createElement(tag) {
		if (tag === "volvelle-runner") return new FakeRunner();
		return new StubElement(tag);
	},
	/**
	 * @param {string} id
	 */
	getElementById(id) {
		if (id === "display") return new StubElement("canvas");
		return null;
	},
	head: new StubElement("head"),
};
/** @type {any} */ (globalThis).requestAnimationFrame = (cb) => cb();
if (typeof globalThis.window === "undefined") {
	/** @type {any} */ (globalThis).window = globalThis;
}

const bundle = /** @type {any} */ (
	require("../test/tmp/bundle-under-test.cjs")
);

// ---------------------------------------------------------------- fixture

const calculatorBytes = new Uint8Array(
	readFileSync("roms/calculator/calculator.rom"),
);
const statusBytes = new Uint8Array(readFileSync("roms/status/status.rom"));

/**
 * @param {{roms?: boolean}} [options]
 * @returns {{ adapter: MockAdapter, workspace: any }}
 */
function makeWorkspace(options = {}) {
	const adapter = new MockAdapter();
	if (options.roms !== false) {
		adapter.seedFile(
			".obsidian/plugins/volvelle-runtime/roms/calculator/calculator.rom",
			calculatorBytes,
		);
		adapter.seedFile(
			".obsidian/plugins/volvelle-runtime/roms/status/status.rom",
			statusBytes,
		);
	}
	/** @type {MockLeaf[]} */
	const leaves = [];
	const workspace = {
		leaves,
		viewFactory: null,
		getLeavesOfType: () =>
			leaves.filter(
				(leaf) => leaf.view?.getViewType?.() === "volvelle-rom-view",
			),
		getLeaf: () => {
			// Obsidian may split leaves; the mock keeps one stable leaf so a
			// caller that pre-creates it and openLeaf() see the same one.
			if (!leaves[0]) {
				leaves.push(
					new MockLeaf({
						vault: { adapter, configDir: ".obsidian" },
						workspace,
					}),
				);
			}
			return leaves[0];
		},
		revealLeaf() {},
		detachLeavesOfType() {},
	};
	return { adapter, workspace };
}

/**
 * Load the plugin and open a calculator leaf through the workspace path.
 *
 * @param {{roms?: boolean}} [options]
 * @returns {Promise<{plugin: any, adapter: MockAdapter, workspace: any, leaf: MockLeaf, view: any}>}
 */
async function makeLoadedPlugin(options = {}) {
	const { adapter, workspace } = makeWorkspace(options);
	const app = { vault: { adapter, configDir: ".obsidian" }, workspace };
	const plugin = new bundle.default(app, { id: "volvelle-runtime" });
	await plugin.onload();
	// Script loading is browser glue; fake it as already settled AFTER
	// onload, which initializes the field.
	plugin.scriptsReady = Promise.resolve();
	workspace.viewFactory = plugin.pluginViewFactory;
	const leaf = workspace.getLeaf();
	await plugin.openLeaf({ id: "calculator" });
	const view = leaf.view;
	assert.ok(view, "the leaf holds the ROM view");
	return { plugin, adapter, workspace, leaf, view };
}

// ---------------------------------------------------------------- tests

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

await test("plugin: registers the ROM leaf view and command", async () => {
	const { plugin } = await makeLoadedPlugin();
	assert.equal(plugin.commands.length, 1);
	assert.equal(plugin.commands[0].id, "open-rom-leaf");
});

await test("openLeaf: opens a leaf with the ROM view state", async () => {
	const { leaf } = await makeLoadedPlugin();
	assert.equal(leaf.viewStates.length, 1);
	assert.equal(leaf.viewStates[0].type, "volvelle-rom-view");
	assert.deepEqual(leaf.viewStates[0].state, { rom: "calculator" });
});

await test("leaf: boots the vendored runner over the working-root snapshot", async () => {
	const { view } = await makeLoadedPlugin();
	assert.equal(view.getViewType(), "volvelle-rom-view");
	assert.equal(view.getDisplayText(), "Volvelle: Calculator");
	const runner = view.runner;
	assert.ok(runner instanceof FakeRunner);
	assert.equal(runner.runs.length, 1);
	const run = runner.runs[0];
	// the ROM sees the working root directly (utility.md §7.6), and the
	// snapshot persistence goes through the plugin, not OPFS
	assert.equal(run.workdir, "");
	assert.equal(run.env.persistable, false);
	assert.ok(run.env.fs instanceof bundle.SnapshotFs);
	assert.deepEqual(
		[.../** @type {Uint8Array} */ (run.bytes)],
		[...calculatorBytes],
	);
	assert.equal(view.fs.dirty.size, 0, "loading marks nothing dirty");
});

await test("leaf: restarts the ROM on exit and stops it on close", async () => {
	const { view } = await makeLoadedPlugin();
	const firstRunner = view.runner;
	await firstRunner.fire("exit");
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(firstRunner.stops, 1);
	assert.ok(view.runner !== firstRunner, "a fresh runner booted");
	assert.equal(view.runner.runs.length, 1);
	await view.onClose();
	assert.ok(view.runner.stops >= 1);
});

await test("leaf: key capture is leaf-scoped to the runner canvas", async () => {
	const { view } = await makeLoadedPlugin();
	const controller = view.runner.emu.controller;
	assert.equal(controller.disposed, 1, "window listeners replaced");
	const event = {
		type: "keydown",
		key: "ArrowLeft",
		keyCode: 37,
		preventDefault: () => {},
	};
	await view.contentEl.fire("keydown", event);
	assert.equal(controller.keyEvents.length, 1);
	const pasteEvent = { type: "paste", clipboardData: { getData: () => "x" } };
	await view.contentEl.fire("paste", pasteEvent);
	assert.equal(controller.pasteEvents.length, 1);
});

await test("leaf: launch handling follows the plumb table", async () => {
	const { leaf, view } = await makeLoadedPlugin();
	await view.runner.fire("launch", { detail: { id: "notes" } });
	assert.ok(notices.at(-1).includes("unavailable in a leaf"));
	await view.runner.fire("launch", { detail: { id: "launcher" } });
	assert.equal(leaf.detached, true);
});

await test("leaf: close flushes the snapshot to the vault", async () => {
	const { adapter, view } = await makeLoadedPlugin();
	assert.ok(
		view.fs.write("var/cache/probe.txt", new TextEncoder().encode("hello")),
	);
	assert.equal(view.fs.dirty.size, 1);
	await view.onClose();
	const stored = /** @type {Uint8Array} */ (
		adapter.files.get("var/cache/probe.txt")
	);
	assert.equal(new TextDecoder().decode(stored), "hello");
});

await test("pickRom: reports honestly when no ROMs are vendored", async () => {
	const { adapter, workspace } = makeWorkspace({ roms: false });
	const app = { vault: { adapter, configDir: ".obsidian" }, workspace };
	const plugin = new bundle.default(app, { id: "volvelle-runtime" });
	await plugin.onload();
	await plugin.pickRom();
	assert.equal(notices.at(-1), "No ROMs vendored in the plugin directory");
});
