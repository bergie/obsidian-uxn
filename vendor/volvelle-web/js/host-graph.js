// SPDX-License-Identifier: EUPL-1.2
// LOCAL DELTA (obsidian-volvelle-runtime): interface stub for the host-graph
// entry points of platform/web js/host-graph.js.
//
// The vendored runner imports startAppHostGraph / stopAppHostGraph to boot a
// bundle's NoFlo graph beside the ROM. Bundles without `graphs/host.json`
// run standalone either way, and this runtime does not boot host graphs yet:
// re-vendoring the real host-graph.js plus the NoFlo runtime is a deliberate
// act (utility.md §6.6), pinned through vendor/volvelle-web/VENDOR.md.

/**
 * @returns {Promise<null>} no graph handle: ROMs run standalone
 */
export async function startAppHostGraph() {
	return null;
}

/**
 * @returns {Promise<void>}
 */
export async function stopAppHostGraph() {}
