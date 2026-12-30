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
 * Enumerate the vendored ROMs of a plugin directory.
 *
 * @param {import('obsidian').DataAdapter} adapter
 * @param {string} pluginDir - Vault-relative plugin directory.
 * @returns {Promise<VendoredRom[]>}
 */
export async function listRoms(adapter, pluginDir) {
	/** @type {VendoredRom[]} */
	const roms = [];
	let listing;
	try {
		listing = await adapter.list(`${pluginDir}/roms`);
	} catch {
		return roms;
	}
	for (const folder of listing.folders ?? []) {
		const id = folder.split("/").pop() ?? "";
		if (!id) continue;
		try {
			const buffer = await adapter.readBinary(`${folder}/${id}.rom`);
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
