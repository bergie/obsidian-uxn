// SPDX-License-Identifier: EUPL-1.2
/**
 * The ROM leaf (docs/platform_obsidian.md): one Obsidian workspace leaf
 * that runs one ROM, chromeless. The vendored `volvelle-runner` element
 * owns the Varvara screen, the 60 Hz frame loop, the resize fitting, and
 * the Alt+Esc host intercept; this view wires it to the leaf, scopes key
 * capture to the leaf, and syncs the File-device snapshot to the
 * persistence backend.
 *
 * The view extends FileView and is registered as the opener for the
 * `rom` extension, so a ROM opens from the file explorer, from an embed
 * (`![[calculator.rom]]`), and from the Open ROM leaf command alike.
 */

import { FileView, Notice, TFile } from "obsidian";
// Pin the vendored uxn5 constructors on globalThis before any boot.
import "./uxn-globals.js";
import {
	displayName,
	parseMetadata,
} from "../../../vendor/volvelle-web/js/rom-meta.js";
import "../../../vendor/volvelle-web/js/components/volvelle-runner.js";
import { loadSnapshot, SnapshotFs } from "./backend.js";
import { parsePlumbMessage } from "./plumb.js";

export const VIEW_TYPE_UXN_ROM = "uxn-rom-view";

export class RomLeafView extends FileView {
	/**
	 * @param {import('obsidian').WorkspaceLeaf} leaf
	 * @param {UxnPluginApi} plugin
	 */
	constructor(leaf, plugin) {
		super(leaf);
		this.plugin = plugin;
		this.navigation = true;
		this.allowNoFile = true;
		/** @type {string | null} */
		this.romLabel = null;
		/** @type {string | null} */
		this.romPath = null;
		/** @type {string | null} */
		this.bootedFor = null;
		/** @type {any} */
		this.runner = null;
		/** @type {SnapshotFs | null} */
		this.fs = null;
		/** @type {number | { unref?: () => void } | undefined} */
		this.flushTimer = undefined;
		/** @type {(() => void)[]} */
		this.keyDetachers = [];
		/** @type {string | null} */
		this.lastSnarf = null;
		/** @type {boolean} */
		this.closed = false;
		/** @type {Promise<void> | null} */
		this.bootPromise = null;
		/** @type {Promise<void> | null} */
		this.bootChain = null;
	}

	getViewType() {
		return VIEW_TYPE_UXN_ROM;
	}

	getDisplayText() {
		return this.romLabel ? `Uxn: ${this.romLabel}` : "Volvelle ROM";
	}

	getIcon() {
		return "cpu";
	}

	/**
	 * @param {string} extension
	 * @returns {boolean}
	 */
	canAcceptExtension(extension) {
		return extension === "rom";
	}

	/**
	 * The FileView base resolves an attached TFile, but some open paths
	 * deliver the file as a path string in the leaf state instead. Capture
	 * both shapes and resolve lazily, so every open path boots the ROM.
	 *
	 * @param {any} state
	 * @param {any} result
	 * @returns {Promise<void>}
	 */
	async setState(state, result) {
		console.debug(
			`[uxn] setState: file=${String(state?.file)} type=${state?.type ?? "n/a"}`,
		);
		const raw = state?.file;
		if (typeof raw === "string") {
			this.romPath = raw;
		} else if (raw?.path) {
			this.romPath = raw.path;
			this.file = raw;
		}
		await super.setState(state, result);
		await this.resolveRomPath();
	}

	/**
	 * @returns {Record<string, unknown>}
	 */
	getState() {
		return { file: this.file?.path ?? null };
	}

	/**
	 * Resolve a captured path into the attached file, if not set yet.
	 */
	resolveRomPath() {
		if (!this.file && this.romPath) {
			const resolved = this.app.vault.getAbstractFileByPath(this.romPath);
			if (resolved instanceof TFile) {
				this.file = resolved;
			}
		}
	}

	async onOpen() {
		this.contentEl.empty();
		const loading = document.createElement("p");
		loading.textContent = "Loading ROM…";
		loading.className = "uxn-rom-loading";
		this.contentEl.appendChild(loading);
		this.resolveRomPath();
		// Layout restore loads deferred views with a deadline, so onOpen
		// must resolve promptly. The attach watch and the boot run
		// detached: extension opens, embeds, session restores, and
		// openFile attach the file at different times, sometimes long
		// after onOpen, and "Loading ROM…" stays visible meanwhile.
		this.bootPromise = this.bootCycle().catch((error) => {
			console.error("[uxn] boot cycle failed", error);
		});
	}

	/**
	 * The attach watch and boot, detached from onOpen (see above). There
	 * is no expiry: "Loading ROM…" stays until a file attaches or the
	 * view closes, so a slow attach never flashes an absence note.
	 *
	 * @returns {Promise<void>}
	 */
	async bootCycle() {
		while (!this.closed) {
			this.resolveRomPath();
			if (this.file) {
				if (this.closed) return;
				await this.bootSafe();
				return;
			}
			await new Promise((resolve) => window.setTimeout(resolve, 25));
		}
	}

	/**
	 * The FileView file hook: fires when the view gains a file, including
	 * the first open and a later file switch on the same leaf.
	 *
	 * @param {TFile} file
	 * @returns {Promise<void>}
	 */
	async onLoadFile(file) {
		console.debug(`[uxn] onLoadFile: ${file?.path ?? String(file)}`);
		this.romLabel = null;
		this.file = file instanceof TFile ? file : this.file;
		await this.boot();
	}

	/**
	 * Boot (or re-boot) the vendored ROM for the attached file, serialized
	 * behind any boot already in flight: the attach paths (the detached
	 * watch, onLoadFile) can race, and two boots must never interleave on
	 * one view.
	 *
	 * @returns {Promise<void>}
	 */
	boot() {
		const next = (this.bootChain ?? Promise.resolve()).then(() =>
			this.bootNow(),
		);
		this.bootChain = next.catch(() => {});
		return next;
	}

	/**
	 * @returns {Promise<void>}
	 */
	async bootNow() {
		const file = this.file;
		if (!(file instanceof TFile) || file.extension !== "rom") {
			new Notice("The attached file is not a Uxn ROM");
			return;
		}
		if (this.bootedFor === file.path && this.runner?.isConnected) {
			return; // already running this ROM (setState + onLoadFile ordering)
		}
		this.bootedFor = file.path;
		// Replace any stale view content (a late attach lands on the
		// "Loading ROM…" placeholder of a previous state) immediately, so
		// the loading state covers the script and snapshot load.
		this.contentEl.empty();
		const loading = document.createElement("p");
		loading.textContent = "Loading ROM…";
		loading.className = "uxn-rom-loading";
		this.contentEl.appendChild(loading);
		console.debug(`[uxn] boot: ${file.path}`);
		const bytes = await this.plugin.readRomFile(file);
		if (!bytes || bytes.length === 0) {
			new Notice(`The ${file.name} ROM could not be loaded.`);
			return;
		}
		const meta = parseMetadata(bytes);
		this.romLabel = displayName(meta) ?? file.basename;

		if (!this.fs) {
			this.fs = new SnapshotFs(this.plugin.backend);
			await loadSnapshot(this.fs, this.plugin.backend);
		}
		// Host bridges ride the snapshot write hook: sys/plumb dispatch
		// (launcher.md §2.8), the .snarf clipboard bridge (app.md §4.3),
		// and the .theme generation from Obsidian preferences (app.md
		// §5.2). The runner only writes .theme when it is missing, so a
		// theme generated here wins over the matchMedia fallback.
		if (!this.fs.read(".theme")) {
			this.fs.write(".theme", this.themeForConfig());
		}
		this.fs.onWrite = (path) => this.onSnapshotWrite(path);

		if (this.runner?.isConnected) {
			this.runner.stop();
			this.runner.remove();
		}
		this.runner = document.createElement("volvelle-runner");
		this.runner.className = "uxn-runner";
		// Single-ROM semantics (platform_web.md): halt or the Alt+Esc host
		// intercept restarts the ROM. Closing the leaf is the host exit.
		this.runner.addEventListener("exit", () => {
			this.restart().catch(() => {});
		});
		this.runner.addEventListener(
			"launch",
			(/** @type {CustomEvent} */ event) => {
				if (event.detail?.id === "launcher") {
					this.leaf.detach();
					return;
				}
				new Notice(
					`App switching is unavailable in a leaf (${event.detail?.id})`,
				);
			},
		);
		this.contentEl.empty();
		this.contentEl.appendChild(this.runner);
		await this.waitForDom();
		// The ROM sees the working root directly, per utility.md §7.6.
		// persistable is false: the snapshot syncs through the plugin's
		// flush, not OPFS.
		await this.runner.run(bytes, "", { fs: this.fs, persistable: false });
		this.scopeKeys();
		if (this.flushTimer === undefined) {
			// Node tests return a Timeout object; unref it so the suite exits.
			// Obsidian returns a number and the guard is a no-op.
			const id = /** @type {any} */ (
				window.setInterval(() => {
					this.flush().catch(() => {});
				}, 5000)
			);
			if (typeof id?.unref === "function") {
				id.unref();
			}
			this.flushTimer = id;
		}
	}

	/**
	 * Host bridges for snapshot writes. The ROM's own File-device write
	 * lands here synchronously; the bridges defer to the next event
	 * boundary, per the plumb contract.
	 *
	 * @param {string} path
	 * @returns {void}
	 */
	onSnapshotWrite(path) {
		if (path === "sys/plumb") {
			queueMicrotask(() => {
				this.drainPlumb().catch(() => {});
			});
		} else if (path === ".snarf") {
			queueMicrotask(() => {
				this.syncSnarf().catch(() => {});
			});
		}
	}

	/**
	 * Drain one plumb message: parse, consume the file, and dispatch
	 * through the translation table (docs/platform_obsidian.md). One
	 * write is one message; a fresh write replaces the pending one.
	 *
	 * @returns {Promise<void>}
	 */
	async drainPlumb() {
		if (!this.fs) return;
		const bytes = this.fs.read("sys/plumb");
		if (!bytes || bytes.length === 0) return;
		const text = new TextDecoder().decode(bytes);
		this.fs.remove("sys/plumb");
		const message = parsePlumbMessage(text);
		if (!message) {
			console.debug("[uxn] plumb dropped: malformed message");
			return;
		}
		await this.dispatchPlumb(message);
	}

	/**
	 * The plumb translation table: `to: read` opens natively (anchor
	 * aware), `to: edit` opens the editor, `to: launcher` closes the
	 * leaf, `queued:` toasts. `cursor` and `return` drop (byte-offset
	 * restore and round trips are ROM concerns); unknown destinations
	 * drop with a host log.
	 *
	 * @param {{ headers: Record<string, string>, body: string }} message
	 * @returns {Promise<void>}
	 */
	async dispatchPlumb(message) {
		const { headers } = message;
		const to = headers.to ?? "";
		const path = headers.path ?? "";
		if (headers.queued) {
			new Notice("[ QUEUED VIA SPOOL ]");
			return;
		}
		if (to === "launcher") {
			this.leaf.detach();
			return;
		}
		if ((to === "read" || to === "edit") && path) {
			const vaultPath = this.plugin.backend.vaultPath?.(path) ?? null;
			const resolved = vaultPath
				? this.app.vault.getAbstractFileByPath(vaultPath)
				: null;
			if (!(resolved instanceof TFile)) {
				console.debug(`[uxn] plumb target missing: ${to} ${path}`);
				return;
			}
			if (to === "edit") {
				await this.app.workspace.getLeaf(true).openFile(resolved, {
					state: { mode: "source" },
				});
				return;
			}
			const anchor = headers.anchor ?? "";
			const link =
				anchor && resolved.extension === "md"
					? `${resolved.path.replace(/\.md$/, "")}#${anchor}`
					: resolved.path;
			await this.app.workspace.openLinkText(link, "");
			return;
		}
		if (to) {
			console.debug(`[uxn] plumb dropped: to=${to}`);
		}
	}

	/**
	 * The .snarf clipboard bridge (app.md §4.3): a ROM snarf write
	 * carries the text to the OS clipboard. The reverse direction rides
	 * the paste event, which the vendored controller delivers as
	 * Console input.
	 *
	 * @returns {Promise<void>}
	 */
	async syncSnarf() {
		if (!this.fs) return;
		const bytes = this.fs.read(".snarf");
		if (!bytes) return;
		const text = new TextDecoder().decode(bytes);
		if (text === this.lastSnarf) return;
		this.lastSnarf = text;
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			try {
				// Electron's clipboard works without web permissions.
				// @ts-expect-error electron ships no renderer typings here
				const electron = require("electron");
				electron?.clipboard?.writeText?.(text);
			} catch {
				console.debug("[uxn] clipboard bridge unavailable");
			}
		}
	}

	/**
	 * The 6-byte Varvara palette from Obsidian's own theme preference
	 * (app.md §5.2), falling back to the OS color scheme. The HIG §3
	 * Day/Night built-ins match lib/theme.tal's Alt+I built-ins.
	 *
	 * @returns {Uint8Array}
	 */
	themeForConfig() {
		const config = /** @type {any} */ (this.app.vault).getConfig?.("theme");
		const dark = config
			? config === "obsidian"
			: typeof window.matchMedia === "function"
				? window.matchMedia("(prefers-color-scheme: dark)").matches
				: false;
		return dark
			? Uint8Array.of(0x0f, 0x5c, 0x0f, 0x5c, 0x0f, 0x5c)
			: Uint8Array.of(0xf0, 0xa4, 0xf0, 0xa4, 0xf0, 0xa4);
	}

	/**
	 * The vendored console and screen devices resolve their elements by
	 * document id at init; make sure the runner's DOM is attached first.
	 *
	 * @returns {Promise<void>}
	 */
	async waitForDom() {
		for (let i = 0; i < 10; i++) {
			if (this.contentEl.isConnected && document.getElementById("display")) {
				return;
			}
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
	}

	/**
	 * Leaf-scoped key capture: the vendored controller binds window
	 * listeners, so the leaf replaces them with contentEl listeners. Keys
	 * reach the ROM only while the leaf's canvas holds focus, and bare
	 * Esc reaches the ROM (HIG §5.2).
	 */
	scopeKeys() {
		const emu = this.runner?.emu;
		if (!emu) return;
		emu.controller.dispose();
		const forward = (/** @type {Event} */ event) => {
			if (event.type === "paste") {
				emu.controller.on_paste(event);
				return;
			}
			emu.controller.on_keybutton(event);
		};
		this.contentEl.addEventListener("keydown", forward, true);
		this.contentEl.addEventListener("keyup", forward, true);
		this.contentEl.addEventListener("paste", forward, true);
		this.keyDetachers = [
			() => this.contentEl.removeEventListener("keydown", forward, true),
			() => this.contentEl.removeEventListener("keyup", forward, true),
			() => this.contentEl.removeEventListener("paste", forward, true),
		];
		this.runner.canvas?.focus();
	}

	/**
	 * Restart the ROM on halt (System/state) or Alt+Esc.
	 *
	 * @returns {Promise<void>}
	 */
	async restart() {
		if (this.file) {
			// An explicit restart (halt, Alt+Esc) re-boots even though the
			// same file is attached; the boot guard covers only the
			// setState + onLoadFile double-attach ordering.
			this.bootedFor = null;
			await this.bootSafe();
		}
	}

	/**
	 * Boot wrapper: failures render the honest state in the view instead
	 * of a blank leaf, and log to the console.
	 *
	 * @returns {Promise<void>}
	 */
	async bootSafe() {
		try {
			await this.boot();
		} catch (error) {
			console.error("[uxn] boot failed", error);
			this.contentEl.empty();
			const note = document.createElement("p");
			note.textContent =
				"The Volvelle runtime failed to load. See the developer console.";
			this.contentEl.appendChild(note);
		}
	}

	/**
	 * Sync dirty snapshot paths to the persistence backend.
	 *
	 * @returns {Promise<void>}
	 */
	async flush() {
		if (!this.fs) return;
		await this.fs.flush();
	}

	async onClose() {
		this.closed = true;
		await this.bootPromise?.catch(() => {});
		if (this.flushTimer !== undefined) {
			window.clearInterval(/** @type {any} */ (this.flushTimer));
			this.flushTimer = undefined;
		}
		for (const detach of this.keyDetachers) detach();
		this.keyDetachers = [];
		await this.flush().catch(() => {});
		this.runner?.stop();
	}
}

/**
 * The plugin surface the leaf view uses.
 *
 * @typedef {Object} UxnPluginApi
 * @property {(file: TFile) => Promise<Uint8Array | null>} readRomFile
 * @property {() => Promise<void>} ensureRuntimeScripts
 * @property {import('./backend.js').WorkingRootBackend} backend
 */
