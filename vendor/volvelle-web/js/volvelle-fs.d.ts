// SPDX-License-Identifier: EUPL-1.2
// LOCAL ADDITION (obsidian-volvelle-runtime): declaration shim for the
// vendored volvelle-fs.js. The sibling .d.ts takes precedence over the JS
// source in the type-checked program, so the vendored file itself never
// enters tsc. The shapes mirror the JS loosely; consumers treat the
// vendored classes as opaque.

export declare class VolvelleFs {
	constructor();
	stat(path: string): { dir: boolean; size: number } | null;
	list(prefix: string): [string, { dir: boolean; size: number }][] | null;
	read(path: string): Uint8Array | null;
	write(path: string, data: Uint8Array, opts?: { append?: boolean }): boolean;
	mkdir(path: string): boolean;
	remove(path: string): boolean;
}

export declare function normalizePath(path: unknown): string[] | null;

export declare class SubFs {
	constructor(fs: VolvelleFs, prefix: string);
	stat(path: string): { dir: boolean; size: number } | null;
	list(prefix: string): [string, { dir: boolean; size: number }][] | null;
	read(path: string): Uint8Array | null;
	write(path: string, data: Uint8Array, opts?: { append?: boolean }): boolean;
	mkdir(path: string): boolean;
	remove(path: string): boolean;
}
