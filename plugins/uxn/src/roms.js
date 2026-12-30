// SPDX-License-Identifier: EUPL-1.2
/**
 * Vendored ROM discovery (docs/platform_obsidian.md ROM leaves). The
 * plugin ships no ROMs: it loads whatever `.rom` files the vault holds,
 * wherever they live (for example `apps/<id>/<id>.rom`, mirroring the
 * runtime's own install layout).
 */

import {
	displayName,
	parseMetadata,
} from "../../../vendor/volvelle-web/js/rom-meta.js";

/**
 * @typedef {Object} VaultRom
 * @property {import('obsidian').TFile} file
 * @property {string} name - Display name from the ROM metadata.
 */

/**
 * Enumerate the `.rom` files of the vault. Reads run through the vault,
 * so every file the file explorer shows is a candidate; the display name
 * comes from the ROM's own metadata block.
 *
 * @param {import('obsidian').Vault} vault
 * @returns {Promise<VaultRom[]>}
 */
export async function listVaultRoms(vault) {
	/** @type {VaultRom[]} */
	const roms = [];
	for (const file of vault.getFiles()) {
		if (file.extension !== "rom") continue;
		try {
			const bytes = new Uint8Array(await vault.readBinary(file));
			if (bytes.length === 0) continue;
			const meta = parseMetadata(bytes);
			roms.push({ file, name: displayName(meta) ?? file.basename });
		} catch {
			// unreadable ROM: skip it honestly
		}
	}
	return roms.sort((a, b) => a.name.localeCompare(b.name));
}
