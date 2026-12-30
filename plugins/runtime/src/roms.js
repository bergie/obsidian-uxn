// SPDX-License-Identifier: EUPL-1.2
/**
 * Vendored ROM discovery (docs/platform_obsidian.md ROM leaves). The ROMs
 * are committed artifacts under `roms/<id>/<id>.rom` in the plugin
 * directory, re-vendored deliberately like the runtime itself.
 */

import {
	displayName,
	parseMetadata,
} from "../../../vendor/volvelle-web/js/rom-meta.js";

/**
 * @typedef {Object} VendoredRom
 * @property {string} id
 * @property {string} name - Display name from the ROM metadata.
 * @property {Uint8Array} bytes
 */

/**
 * Enumerate the vendored ROMs of a plugin directory through the
 * `roms/index.json` manifest. The manifest is the enumeration source of
 * truth: adapter listings under the .obsidian config tree are unreliable,
 * while direct reads of plugin files work on every platform.
 *
 * @param {import('obsidian').DataAdapter} adapter
 * @param {string} pluginDir - Vault-relative plugin directory.
 * @returns {Promise<VendoredRom[]>}
 */
export async function listRoms(adapter, pluginDir) {
	/** @type {VendoredRom[]} */
	const roms = [];
	let indexText;
	try {
		indexText = await adapter.read(`${pluginDir}/roms/index.json`);
	} catch {
		return roms;
	}
	/** @type {{ roms?: ({ id?: unknown } | string)[] }} */
	let index;
	try {
		index = JSON.parse(indexText);
	} catch {
		return roms;
	}
	for (const entry of index.roms ?? []) {
		const id = typeof entry === "string" ? entry : entry?.id;
		if (typeof id !== "string" || id === "") continue;
		try {
			const buffer = await adapter.readBinary(
				`${pluginDir}/roms/${id}/${id}.rom`,
			);
			const bytes = new Uint8Array(buffer);
			if (bytes.length === 0) continue;
			const meta = parseMetadata(bytes);
			roms.push({ id, name: displayName(meta) ?? id, bytes });
		} catch {
			// unreadable ROM: skip it honestly
		}
	}
	return roms.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Vault path of a vendored ROM.
 *
 * @param {string} configDir
 * @param {string} pluginId
 * @param {string} id
 * @returns {string}
 */
export function romPath(configDir, pluginId, id) {
	return `${configDir}/plugins/${pluginId}/roms/${id}/${id}.rom`;
}
