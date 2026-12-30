// SPDX-License-Identifier: EUPL-1.2
// Regenerate roms/index.json from the vendored ROM directories. The plugin
// enumerates its ROMs through this manifest instead of adapter.list,
// because listings under the .obsidian config tree are unreliable.

import { readdirSync, writeFileSync } from "node:fs";

const romsDir = new URL("../roms/", import.meta.url);
const ids = readdirSync(romsDir, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name)
	.sort();
writeFileSync(
	new URL("index.json", romsDir),
	`${JSON.stringify({ roms: ids.map((id) => ({ id })) }, null, 2)}\n`,
);
console.log(`roms/index.json: ${ids.length} ROMs (${ids.join(", ")})`);
