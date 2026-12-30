// SPDX-License-Identifier: EUPL-1.2
/**
 * Volvelle Runtime for Obsidian (docs/platform_obsidian.md, plugin
 * inventory). Runs the vendored Volvelle web runtime in workspace leaves:
 * one leaf runs one ROM, chromeless, over the File-device contracts of the
 * working root. The plugin fulfills no Console transport; `sys/ctl`
 * reports its honest absent state, and index ROMs make no `nc` requests.
 */

import {
	FuzzySuggestModal,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
} from "obsidian";
import { createBackend } from "./backend.js";
import { listRoms, romPath } from "./roms.js";
import { RomLeafView, VIEW_TYPE_VOLVELLE_ROM } from "./view.js";

/**
 * The vendored uxn5 core and devices load as classic scripts, exactly as
 * the generated PWA loads them: they publish the `Uxn` / `UxnWASM` and
 * device constructor globals the vendored `volvelle-emu.js` resolves, and
 * the files stay byte-identical with upstream. The ESM glue (runner, emu,
 * file device, controller wrapper, fs) is bundled into main.js instead.
 */
const VENDOR_SCRIPTS = [
	"vendor/uxn5/src/uxn-wasm.js",
	"vendor/uxn5/src/uxn.js",
	"vendor/uxn5/src/devices/system.js",
	"vendor/uxn5/src/devices/console.js",
	"vendor/uxn5/src/devices/screen.js",
	"vendor/uxn5/src/devices/datetime.js",
	"vendor/uxn5/src/devices/mouse.js",
];

/**
 * Plugin settings.
 *
 * @typedef {Object} VolvelleRuntimeSettings
 * @property {string} workingRoot - Absolute path (gateway mode) or
 *   vault-relative directory (vault mode). Empty means the vault root.
 */

/**
 * Main plugin class.
 */
export default class VolvelleRuntimePlugin extends Plugin {
	async onload() {
		/** @type {VolvelleRuntimeSettings} */
		this.settings = Object.assign({ workingRoot: "" }, await this.loadData());
		this.backend = createBackend(this.app, this.settings);
		/** @type {Promise<void> | null} */
		this.scriptsReady = null;

		this.registerView(
			VIEW_TYPE_VOLVELLE_ROM,
			(leaf) => new RomLeafView(leaf, this),
		);

		this.addCommand({
			id: "open-rom-leaf",
			name: "Open ROM leaf",
			icon: "cpu",
			callback: () => {
				this.pickRom().catch(() => {});
			},
		});

		this.addSettingTab(new VolvelleRuntimeSettingTab(this.app, this));
	}

	onunload() {
		this.app.workspace.detachLeavesOfType(VIEW_TYPE_VOLVELLE_ROM);
	}

	/**
	 * Rebuild the backend after a settings change.
	 */
	rebuildBackend() {
		this.backend = createBackend(this.app, this.settings);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	/**
	 * Vault-relative plugin directory (ROMs and vendored scripts ship
	 * there as plugin files).
	 *
	 * @returns {string}
	 */
	pluginDir() {
		return `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
	}

	/**
	 * @param {string} id
	 * @returns {Promise<Uint8Array | null>}
	 */
	async readRom(id) {
		try {
			const buffer = await this.app.vault.adapter.readBinary(
				romPath(this.app.vault.configDir, this.manifest.id, id),
			);
			return new Uint8Array(buffer);
		} catch {
			return null;
		}
	}

	/**
	 * Load the vendored uxn5 scripts once per session.
	 *
	 * @returns {Promise<void>}
	 */
	ensureRuntimeScripts() {
		if (!this.scriptsReady) {
			this.scriptsReady = this.loadRuntimeScripts();
		}
		return this.scriptsReady;
	}

	/**
	 * @returns {Promise<void>}
	 */
	async loadRuntimeScripts() {
		const adapter = this.app.vault.adapter;
		for (const file of VENDOR_SCRIPTS) {
			await new Promise((resolve, reject) => {
				const script = document.createElement("script");
				script.src = adapter.getResourcePath(`${this.pluginDir()}/${file}`);
				script.onload = () => resolve();
				script.onerror = () =>
					reject(new Error(`Volvelle runtime script failed: ${file}`));
				document.head.appendChild(script);
			});
		}
	}

	/**
	 * Pick a vendored ROM and open it in a leaf.
	 *
	 * @returns {Promise<void>}
	 */
	async pickRom() {
		const roms = await listRoms(this.app.vault.adapter, this.pluginDir());
		if (roms.length === 0) {
			new Notice("No ROMs vendored in the plugin directory");
			return;
		}
		new RomSuggestModal(this.app, roms, (rom) => {
			this.openLeaf(rom).catch(() => {});
		}).open();
	}

	/**
	 * Open (or reveal) the single active ROM leaf. One leaf at a time: the
	 * vendored runtime resolves console and screen element ids by
	 * document lookup, so two live leaves would race for them.
	 *
	 * @param {{ id: string }} rom
	 * @returns {Promise<void>}
	 */
	async openLeaf(rom) {
		const existing = this.app.workspace.getLeavesOfType(
			VIEW_TYPE_VOLVELLE_ROM,
		)[0];
		const leaf = existing ?? this.app.workspace.getLeaf(true);
		await leaf.setViewState({
			type: VIEW_TYPE_VOLVELLE_ROM,
			state: { rom: rom.id },
			active: true,
		});
		this.app.workspace.revealLeaf(leaf);
	}
}

/**
 * ROM picker.
 */
class RomSuggestModal extends FuzzySuggestModal {
	/**
	 * @param {import('obsidian').App} app
	 * @param {{ id: string, name: string }[]} roms
	 * @param {(rom: { id: string }) => void} onPick
	 */
	constructor(app, roms, onPick) {
		super(app);
		this.roms = roms;
		this.onPick = onPick;
	}

	/**
	 * @returns {{ id: string, name: string }[]}
	 */
	getItems() {
		return this.roms;
	}

	/**
	 * @param {{ id: string, name: string }} rom
	 * @returns {string}
	 */
	getItemText(rom) {
		return `${rom.name} (${rom.id})`;
	}

	/**
	 * @param {{ id: string, name: string }} rom
	 * @param {unknown} _event
	 * @returns {void}
	 */
	onChooseItem(rom, _event) {
		this.onPick(rom);
	}
}

/**
 * Settings tab.
 */
class VolvelleRuntimeSettingTab extends PluginSettingTab {
	/**
	 * @param {import('obsidian').App} app
	 * @param {VolvelleRuntimePlugin} plugin
	 */
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		new Setting(containerEl)
			.setName("Working root")
			.setDesc(
				"Directory the ROM File device sees as its working directory (spool/, var/, notes/). Default: the vault root. Desktop with a local gateway: an absolute path to the gateway working root. Mobile: a vault-relative folder.",
			)
			.addText((text) =>
				text
					.setPlaceholder("~/volvelle or notes/volvelle")
					.setValue(this.plugin.settings.workingRoot)
					.onChange(async (value) => {
						this.plugin.settings.workingRoot = value.trim();
						await this.plugin.saveSettings();
						this.plugin.rebuildBackend();
					}),
			);
	}
}

// Exported for tests; not part of the plugin surface.
export { createBackend, loadSnapshot, SnapshotFs } from "./backend.js";
