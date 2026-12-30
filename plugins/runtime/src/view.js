// SPDX-License-Identifier: EUPL-1.2
/**
 * The ROM leaf (docs/platform_obsidian.md): one Obsidian workspace leaf
 * that runs one ROM, chromeless. The vendored `volvelle-runner` element
 * owns the Varvara screen, the 60 Hz frame loop, the resize fitting, and
 * the Alt+Esc host intercept; this view wires it to the leaf, scopes key
 * capture to the leaf, and syncs the File-device snapshot to the
 * persistence backend.
 */

import { ItemView, Notice } from "obsidian";
import {
	displayName,
	parseMetadata,
} from "../../../vendor/volvelle-web/js/rom-meta.js";
import "../../../vendor/volvelle-web/js/components/volvelle-runner.js";
import { loadSnapshot, SnapshotFs } from "./backend.js";

export const VIEW_TYPE_VOLVELLE_ROM = "volvelle-rom-view";

/**
 * The plugin surface the leaf view uses.
 *
 * @typedef {Object} VolvelleRuntimePluginApi
 * @property {(id: string | null) => Promise<Uint8Array | null>} readRom
 * @property {() => Promise<void>} ensureRuntimeScripts
 * @property {import('./backend.js').WorkingRootBackend} backend
 */

export class RomLeafView extends ItemView {
	/**
	 * @param {import('obsidian').WorkspaceLeaf} leaf
	 * @param {VolvelleRuntimePluginApi} plugin
	 */
	constructor(leaf, plugin) {
		super(leaf);
		this.plugin = plugin;
		/** @type {string | null} */
		this.romId = null;
		/** @type {string | null} */
		this.romLabel = null;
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
	 * @param {any} state
	 * @param {any} result
	 * @returns {Promise<void>}
	 */
	async setState(state, result) {
		this.romId = state?.rom ?? this.romId;
		await super.setState(state, result);
	}

	/**
	 * @returns {any}
	 */
	getState() {
		return { rom: this.romId };
	}

	async onOpen() {
		this.navigation = false;
		this.contentEl.empty();
		this.contentEl.addClass("volvelle-rom-leaf");
		if (!this.romId) {
			const note = document.createElement("p");
			note.textContent = "No ROM selected. Use the Open ROM leaf command.";
			this.contentEl.appendChild(note);
			return;
		}
		await this.boot();
	}

	/**
	 * Boot (or re-boot) the vendored ROM in this leaf.
	 *
	 * @returns {Promise<void>}
	 */
	async boot() {
		const bytes = await this.plugin.readRom(this.romId);
		if (!bytes || bytes.length === 0) {
			new Notice(`The ${this.romId} ROM could not be loaded.`);
			return;
		}
		const meta = parseMetadata(bytes);
		this.romLabel = displayName(meta) ?? this.romId;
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
		this.contentEl.appendChild(this.runner);
		await this.waitForDom();
		// Workdir is empty: the ROM sees the working root directly, per
		// utility.md §7.6. persistable is false: the snapshot syncs through
		// the plugin's flush, not OPFS.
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
		if (this.romId) {
			await this.boot();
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
