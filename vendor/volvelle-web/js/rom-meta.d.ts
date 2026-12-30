// SPDX-License-Identifier: EUPL-1.2
// LOCAL ADDITION (obsidian-volvelle-runtime): declaration shim for the
// vendored rom-meta.js. See volvelle-fs.d.ts for the rationale.

export declare function parseMetadata(
	rom: Uint8Array,
): { fields: Record<number, unknown> } | null;

export declare function displayName(meta: unknown): string | null;
