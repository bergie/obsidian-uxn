// Plugin-level smoketests: load the built plugin bundle against a mock
// obsidian module and a mock vault, then drive the ROM view lifecycle —
// extension registration, file-menu entry, vault discovery, boot wiring,
// restart on exit, leaf-scoped keys, launch handling, and flush on close.
// The vendored runtime keeps its own browser test suite; these tests
// cover the glue.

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
		this.removed = false;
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

	get isConnected() {
		return !this.removed;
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

	remove() {
		this.removed = true;
	}
}

class MockTFile {
	/**
	 * @param {string} path
	 */
	constructor(path) {
		this.path = path;
		this.name = path.split("/").pop();
		this.basename = this.name.replace(/\.[^.]+$/, "");
		this.extension = path.split(".").pop();
		this.stat = { mtime: 1735563000000, size: 0 };
	}
}

class MockLeaf {
	/**
	 * @param {any} app
	 */
	constructor(app) {
		this.app = app;
		this.view = null;
		/** @type {any[]} */
		this.openedFiles = [];
		this.detached = false;
	}

	/**
	 * @param {any} file
	 */
	async openFile(file) {
		this.openedFiles.push(file);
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

/** Minimal Vault stand-in: file objects over a byte map. */
class MockVault {
	constructor() {
		this.adapter = new MockAdapter();
		this.configDir = ".obsidian";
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
	 * @returns {MockTFile[]}
	 */
	getFiles() {
		return [...this.files.keys()].map((path) => new MockTFile(path));
	}

	/**
	 * @param {string} path
	 */
	getAbstractFileByPath(path) {
		if (!this.files.has(path)) return null;
		return new MockTFile(path);
	}

	/**
	 * @param {any} file
	 */
	async readBinary(file) {
		const bytes = this.files.get(file.path);
		if (!bytes) throw new Error(`missing ${file.path}`);
		return bytes;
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
		this.file = null;
	}

	/**
	 * @param {any} _state
	 * @param {unknown} _result
	 */
	async setState(_state, _result) {}
}

/** The real plugin extends FileView; the mock stands in for it. */
class FileView extends StubView {}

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
		/** @type {((leaf: MockLeaf) => unknown) | null} */
		this.pluginViewFactory = null;
		/** @type {string[]} */
		this.registeredExtensions = [];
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

	/**
	 * @param {string[]} extensions
	 * @param {string} _viewType
	 */
	registerExtensions(extensions, _viewType) {
		this.registeredExtensions.push(...extensions);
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

/** @type {any[]} */
const openedModals = [];
class FuzzySuggestModal {
	constructor(app) {
		this.app = app;
		openedModals.push(this);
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
	ItemView: StubView,
	FileView,
	Notice,
	TFile: MockTFile,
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
	require("/Users/bergie/Projects/obsidian-volvelle-runtime/test/tmp/bundle-under-test.cjs")
);

// ---------------------------------------------------------------- fixture

const calculatorBytes = new Uint8Array(
	readFileSync("test/fixtures/calculator.rom"),
);

/**
 * A workspace whose vault holds one .rom file at the runtime install
 * layout, and whose (separate) working root starts empty.
 *
 * @returns {{ vault: MockVault, workspace: any }}
 */
function makeWorkspace(options = {}) {
	const vault = new MockVault();
	if (options.roms !== false) {
		vault.seedFile("apps/calculator/calculator.rom", calculatorBytes);
	}
	/** @type {MockLeaf[]} */
	const leaves = [];
	/** @type {Map<string, ((...args: any[]) => unknown)[]>} */
	const listeners = new Map();
	const workspace = {
		leaves,
		listeners,
		getLeavesOfType: () =>
			leaves.filter(
				(leaf) => leaf.view?.getViewType?.() === "volvelle-rom-view",
			),
		getLeaf: () => {
			if (!leaves[0]) {
				leaves.push(new MockLeaf({ vault, workspace }));
			}
			return leaves[0];
		},
		revealLeaf() {},
		detachLeavesOfType() {},
		on(name, handler) {
			const arr = listeners.get(name) ?? [];
			arr.push(handler);
			listeners.set(name, arr);
			return handler;
		},
	};
	return { vault, workspace };
}

/**
 * Load the plugin with one calculator ROM in the vault.
 *
 * @returns {Promise<{plugin: any, vault: MockVault, workspace: any, leaf: MockLeaf, calculator: MockTFile}>}
 */
async function makeLoadedPlugin() {
	const { vault, workspace } = makeWorkspace();
	const app = { vault, workspace };
	const plugin = new bundle.default(app, { id: "volvelle-runtime" });
	await plugin.onload();
	// Script loading is browser glue; fake it as already settled AFTER
	// onload, which initializes the field.
	plugin.scriptsReady = Promise.resolve();
	const calculator = /** @type {MockTFile} */ (
		vault.getAbstractFileByPath("apps/calculator/calculator.rom")
	);
	return {
		plugin,
		vault,
		workspace,
		leaf: workspace.getLeaf(),
		calculator,
	};
}

/**
 * A booted ROM view over the calculator fixture.
 *
 * @param {any} plugin
 * @param {MockLeaf} leaf
 * @param {MockTFile} file
 * @returns {Promise<any>}
 */
async function bootView(plugin, leaf, file) {
	const view = /** @type {any} */ (plugin.pluginViewFactory(leaf));
	view.file = file;
	await view.onOpen();
	return view;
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

await test("plugin: registers the rom extension, the view, and the command", async () => {
	const { plugin } = await makeLoadedPlugin();
	assert.deepEqual(plugin.registeredExtensions, ["rom"]);
	assert.equal(typeof plugin.pluginViewFactory, "function");
	assert.equal(plugin.commands.length, 1);
	assert.equal(plugin.commands[0].id, "open-rom-leaf");
});

await test("file menu: offers Open in ROM leaf for .rom files only", async () => {
	const { plugin, calculator } = await makeLoadedPlugin();
	const handlers = plugin.app.workspace.listeners.get("file-menu") ?? [];
	assert.equal(handlers.length, 1);

	const menu = {
		items: [],
		/**
		 * @param {(item: any) => void} build
		 */
		addItem(build) {
			const item = {
				title: "",
				icon: "",
				onClickFn: null,
				/**
				 * @param {string} t
				 */
				setTitle(t) {
					this.title = t;
					return this;
				},
				/**
				 * @param {string} i
				 */
				setIcon(i) {
					this.icon = i;
					return this;
				},
				/**
				 * @param {() => void} fn
				 */
				onClick(fn) {
					this.onClickFn = fn;
					return this;
				},
			};
			build(item);
			this.items.push(item);
		},
	};
	for (const handler of handlers) handler(menu, calculator);
	assert.equal(menu.items.length, 1);
	assert.equal(menu.items[0].title, "Open in ROM leaf");

	const note = new MockTFile("notes/a.md");
	for (const handler of handlers) handler(menu, note);
	assert.equal(menu.items.length, 1, "no menu entry for non-ROM files");
});

await test("openRomFile: opens the file on the single ROM leaf", async () => {
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	await plugin.openRomFile(calculator);
	assert.equal(leaf.openedFiles.length, 1);
	assert.equal(leaf.openedFiles[0].path, "apps/calculator/calculator.rom");
});

await test("pickRom: lists vault ROMs by metadata name", async () => {
	const { plugin, calculator } = await makeLoadedPlugin();
	await plugin.pickRom();
	const modal = openedModals.at(-1);
	assert.ok(modal, "the picker opened");
	assert.deepEqual(
		modal.roms.map((/** @type {any} */ r) => r.name),
		["Calculator"],
	);
	assert.equal(modal.roms[0].file.path, calculator.path);
});

await test("pickRom: reports honestly when the vault holds no ROMs", async () => {
	const { vault, workspace } = makeWorkspace({ roms: false });
	const app = { vault, workspace };
	const plugin = new bundle.default(app, { id: "volvelle-runtime" });
	await plugin.onload();
	plugin.scriptsReady = Promise.resolve();
	await plugin.pickRom();
	assert.equal(notices.at(-1), "No .rom files in the vault");
});

await test("leaf: boots the vendored runner over the working-root snapshot", async () => {
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	const view = await bootView(plugin, leaf, calculator);
	assert.equal(view.getViewType(), "volvelle-rom-view");
	assert.equal(view.getDisplayText(), "Volvelle: Calculator");
	const runner = view.runner;
	assert.ok(runner instanceof FakeRunner);
	assert.equal(runner.runs.length, 1);
	const run = runner.runs[0];
	// the ROM sees the working root directly (utility.md §7.6), and the
	// snapshot syncs through the plugin, not OPFS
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
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	const view = await bootView(plugin, leaf, calculator);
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
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	const view = await bootView(plugin, leaf, calculator);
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
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	const view = await bootView(plugin, leaf, calculator);
	await view.runner.fire("launch", { detail: { id: "notes" } });
	assert.ok(notices.at(-1).includes("unavailable in a leaf"));
	await view.runner.fire("launch", { detail: { id: "launcher" } });
	assert.equal(leaf.detached, true);
});

await test("leaf: close flushes the snapshot to the working root", async () => {
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	const view = await bootView(plugin, leaf, calculator);
	assert.ok(
		view.fs.write("var/cache/probe.txt", new TextEncoder().encode("hello")),
	);
	assert.equal(view.fs.dirty.size, 1);
	await view.onClose();
	const stored = /** @type {Uint8Array} */ (
		view.plugin.backend.adapter.files.get("var/cache/probe.txt")
	);
	assert.equal(new TextDecoder().decode(stored), "hello");
});

await test("leaf: a runtime boot failure renders the honest state", async () => {
	const { plugin, leaf, calculator } = await makeLoadedPlugin();
	const view = /** @type {any} */ (plugin.pluginViewFactory(leaf));
	view.file = calculator;
	plugin.scriptsReady = Promise.reject(new Error("script load failed"));
	await view.onOpen();
	const text = view.contentEl.children
		.map((/** @type {any} */ el) => el.textContent ?? "")
		.join(" ");
	assert.ok(text.includes("failed to load"), `fallback note rendered: ${text}`);
	assert.ok(view.runner === null, "no runner booted");
});
