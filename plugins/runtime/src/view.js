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
import {
	displayName,
	parseMetadata,
} from "../../../vendor/volvelle-web/js/rom-meta.js";
import "../../../vendor/volvelle-web/js/components/volvelle-runner.js";
import { loadSnapshot, SnapshotFs } from "./backend.js";

export const VIEW_TYPE_VOLVELLE_ROM = "volvelle-rom-view";

export class RomLeafView extends FileView {
	/**
	 * @param {import('obsidian').WorkspaceLeaf} leaf
	 * @param {VolvelleRuntimePluginApi} plugin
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
	}

	getViewType() {
		return VIEW_TYPE_VOLVELLE_ROM;
	}

	getDisplayText() {
		return this.romLabel ? `Volvelle: ${this.romLabel}` : "Volvelle ROM";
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
			`[volvelle-runtime] setState: file=${String(state?.file)} type=${state?.type ?? "n/a"}`,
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
		loading.className = "volvelle-rom-loading";
		this.contentEl.appendChild(loading);
		this.resolveRomPath();
		// Extension opens, embeds, session restores, and openFile attach
		// the file at different times, sometimes after onOpen. Watch
		// briefly for the attachment; "Loading ROM…" stays visible while
		// the scripts and the working-root snapshot load.
		for (let i = 0; i < 40; i++) {
			this.resolveRomPath();
			if (this.file) {
				await this.bootSafe();
				return;
			}
			await new Promise((resolve) => window.setTimeout(resolve, 25));
		}
		// Nothing attached within the settle window: honest absence.
		loading.textContent = `No ROM attached.${this.romPath ? ` (${this.romPath})` : ""}`;
		loading.className = "volvelle-rom-empty";
		console.debug(
			`[volvelle-runtime] no ROM attached: file=${String(this.file)} romPath=${String(this.romPath)}`,
		);
	}

	/**
	 * The FileView file hook: fires when the view gains a file, including
	 * the first open and a later file switch on the same leaf.
	 *
	 * @param {TFile} file
	 * @returns {Promise<void>}
	 */
	async onLoadFile(file) {
		console.debug(
			`[volvelle-runtime] onLoadFile: ${file?.path ?? String(file)}`,
		);
		this.romLabel = null;
		this.file = file instanceof TFile ? file : this.file;
		await this.boot();
	}

	/**
	 * Boot (or re-boot) the vendored ROM for the attached file.
	 *
	 * @returns {Promise<void>}
	 */
	async boot() {
		const file = this.file;
		if (!(file instanceof TFile) || file.extension !== "rom") {
			new Notice("The attached file is not a Volvelle ROM");
			return;
		}
		if (this.bootedFor === file.path && this.runner?.isConnected) {
			return; // already running this ROM (setState + onLoadFile ordering)
		}
		this.bootedFor = file.path;
		console.debug(`[volvelle-runtime] boot: ${file.path}`);
		const bytes = await this.plugin.readRomFile(file);
		if (!bytes || bytes.length === 0) {
			new Notice(`The ${file.name} ROM could not be loaded.`);
			return;
		}
		const meta = parseMetadata(bytes);
		this.romLabel = displayName(meta) ?? file.basename;
		await this.plugin.ensureRuntimeScripts();

		if (!this.fs) {
			this.fs = new SnapshotFs(this.plugin.backend);
			await loadSnapshot(this.fs, this.plugin.backend);
		}

		if (this.runner?.isConnected) {
			this.runner.stop();
			this.runner.remove();
		}
		this.runner = document.createElement("volvelle-runner");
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
			console.error("[volvelle-runtime] boot failed", error);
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
 * @typedef {Object} VolvelleRuntimePluginApi
 * @property {(file: TFile) => Promise<Uint8Array | null>} readRomFile
 * @property {() => Promise<void>} ensureRuntimeScripts
 * @property {import('./backend.js').WorkingRootBackend} backend
 */
