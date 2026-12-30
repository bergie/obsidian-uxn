// SPDX-License-Identifier: EUPL-1.2
/**
 * File-device backend for the runtime plugin (docs/platform_obsidian.md).
 *
 * The Varvara File device drives a synchronous VolvelleFs contract, so the
 * ROM-facing layer is the vendored in-memory VolvelleFs, and this module
 * syncs that snapshot with the persistence backend: the vault adapter
 * (vault mode) or Node fs at the working root (gateway mode). The web
 * shell uses the same snapshot architecture with OPFS persistence
 * (platform/web/js/opfs-fs.js); only the persistence layer differs, and
 * the file contracts are byte-identical in all three.
 *
 * Vendored imports resolve through sibling .d.ts declaration shims
 * (see vendor/volvelle-web/VENDOR.md), so the vendored files themselves
 * stay outside the type-checked program.
 */

import {
	normalizePath,
	VolvelleFs,
} from "../../../vendor/volvelle-web/js/volvelle-fs.js";

/**
 * Electron exposes CommonJS `require` in the renderer; Capacitor mobile
 * does not. The bundle keeps `node:*` external, so this resolves against
 * Electron's Node at runtime and returns null on mobile (vault mode).
 *
 * @returns {NodeRequire | null}
 */
function nodeRequire() {
	try {
		return typeof require === "function" ? require : null;
	} catch {
		return null;
	}
}

/**
 * Persistence backend contract: one flat POSIX-ish path namespace rooted
 * at the working root. All methods degrade honestly (never throw).
 *
 * @typedef {Object} PersistenceBackend
 * @property {() => Promise<string[]>} listRecursive
 * @property {(p: string) => Promise<Uint8Array | null>} readFile
 * @property {(p: string, bytes: Uint8Array) => Promise<void>} writeFile
 * @property {(p: string) => Promise<void>} removePath
 */

/**
 * Vault mode backend: the vault adapter under a vault-relative working
 * root ("" is the vault root).
 */
class VaultBackend {
	/**
	 * @param {import('obsidian').DataAdapter} adapter
	 * @param {string} root
	 */
	constructor(adapter, root) {
		this.adapter = adapter;
		this.root = root.replace(/^\/+|\/+$/g, "");
	}

	/**
	 * @param {string} p
	 * @returns {string}
	 */
	resolve(p) {
		return this.root ? `${this.root}/${p}` : p;
	}

	/**
	 * @param {string} listed
	 * @returns {string}
	 */
	#relativize(listed) {
		const stripped = listed.replace(/^\//, "");
		const base = this.root;
		return base && stripped.startsWith(`${base}/`)
			? stripped.slice(base.length + 1)
			: stripped;
	}

	/**
	 * @param {string} dir
	 * @param {string[]} out
	 * @returns {Promise<void>}
	 */
	async #walk(dir, out) {
		let listing;
		try {
			listing = await this.adapter.list(this.resolve(dir) || "/");
		} catch {
			return;
		}
		for (const file of listing.files ?? []) {
			const rel = this.#relativize(file);
			if (rel) out.push(rel);
		}
		for (const folder of listing.folders ?? []) {
			await this.#walk(this.#relativize(folder), out);
		}
	}

	/**
	 * @returns {Promise<string[]>}
	 */
	async listRecursive() {
		/** @type {string[]} */
		const out = [];
		await this.#walk("", out);
		return out;
	}

	/**
	 * @param {string} p
	 * @returns {Promise<Uint8Array | null>}
	 */
	async readFile(p) {
		try {
			const buffer = await this.adapter.readBinary(this.resolve(p));
			return new Uint8Array(buffer);
		} catch {
			return null;
		}
	}

	/**
	 * @param {string} p
	 * @param {Uint8Array} bytes
	 * @returns {Promise<void>}
	 */
	async writeFile(p, bytes) {
		const parts = this.resolve(p).split("/");
		parts.pop();
		if (parts.length > 0) {
			for (let i = 1; i <= parts.length; i++) {
				const dir = parts.slice(0, i).join("/");
				if (!(await this.adapter.exists(dir))) {
					await this.adapter.mkdir(dir);
				}
			}
		}
		const copy = new Uint8Array(bytes.byteLength);
		copy.set(bytes);
		await this.adapter.writeBinary(this.resolve(p), copy.buffer);
	}

	/**
	 * @param {string} p
	 * @returns {Promise<void>}
	 */
	async removePath(p) {
		try {
			await this.adapter.remove(this.resolve(p));
		} catch {
			// already gone
		}
	}

	/**
	 * The vault-relative path for a working-root path; vault mode always
	 * resolves inside the vault.
	 *
	 * @param {string} p
	 * @returns {string | null}
	 */
	vaultPath(p) {
		return this.resolve(p);
	}
}

/**
 * Gateway mode backend: Node fs at an absolute working root.
 */
class NodeBackend {
	/**
	 * @param {typeof import('node:fs')} fs
	 * @param {typeof import('node:path')} path
	 * @param {string} root
	 */
	constructor(fs, path, root) {
		this.fs = fs;
		this.path = path;
		this.root = root;
	}

	/**
	 * @param {string} p
	 * @returns {string}
	 */
	resolve(p) {
		return this.path.join(this.root, p);
	}

	/**
	 * @param {string} rel
	 * @param {string[]} out
	 * @returns {Promise<void>}
	 */
	async #walk(rel, out) {
		const entries = await this.fs.promises
			.readdir(this.resolve(rel), { withFileTypes: true })
			.catch(() => []);
		for (const entry of entries) {
			const child = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isDirectory()) {
				await this.#walk(child, out);
			} else if (entry.isFile()) {
				out.push(child);
			}
		}
	}

	/**
	 * @returns {Promise<string[]>}
	 */
	async listRecursive() {
		/** @type {string[]} */
		const out = [];
		await this.#walk("", out);
		return out;
	}

	/**
	 * @param {string} p
	 * @returns {Promise<Uint8Array | null>}
	 */
	async readFile(p) {
		return this.fs.promises.readFile(this.resolve(p)).catch(() => null);
	}

	/**
	 * @param {string} p
	 * @param {Uint8Array} bytes
	 * @returns {Promise<void>}
	 */
	async writeFile(p, bytes) {
		const target = this.resolve(p);
		await this.fs.promises.mkdir(this.path.dirname(target), {
			recursive: true,
		});
		await this.fs.promises.writeFile(target, bytes);
	}

	/**
	 * @param {string} p
	 * @returns {Promise<void>}
	 */
	async removePath(p) {
		await this.fs.promises
			.rm(this.resolve(p), { recursive: true, force: true })
			.catch(() => {
				// already gone
			});
	}

	/**
	 * Gateway-mode working roots live outside the vault, so plumb targets
	 * cannot resolve to vault files.
	 *
	 * @param {string} _p
	 * @returns {string | null}
	 */
	vaultPath(_p) {
		return null;
	}
}

/**
 * Pick the persistence backend per docs/platform_obsidian.md: Node with a
 * non-empty working-root setting means gateway mode; otherwise vault mode
 * with a vault-relative root (default: the vault root).
 *
 * @param {import('obsidian').App} app
 * @param {{workingRoot: string}} settings
 * @returns {VaultBackend | NodeBackend}
 */
function createBackend(app, settings) {
	const raw = settings.workingRoot.trim();
	const req = nodeRequire();
	if (raw && req) {
		const fs = /** @type {typeof import('node:fs')} */ (req("node:fs"));
		const path = /** @type {typeof import('node:path')} */ (req("node:path"));
		const os = /** @type {typeof import('node:os')} */ (req("node:os"));
		const root = raw.startsWith("~")
			? raw.replace(/^~(?=\/|$)/, os.homedir())
			: raw;
		return new NodeBackend(fs, path, root);
	}
	return new VaultBackend(app.vault.adapter, raw);
}

/**
 * The ROM-facing synchronous filesystem: the vendored VolvelleFs with
 * write/remove tracking, so a flush sends only the changed paths to the
 * persistence backend. All VolvelleFs semantics (sandbox rejections,
 * append, listing shape) are inherited unchanged from the vendored class.
 */
class SnapshotFs extends VolvelleFs {
	/**
	 * @param {PersistenceBackend} backend
	 */
	constructor(backend) {
		super();
		this.backend = backend;
		/** @type {Map<string, boolean>} path -> still present? */
		this.dirty = new Map();
		/** @type {((path: string) => void) | null} write hook (host bridges) */
		this.onWrite = null;
	}

	/**
	 * @param {string} path
	 * @param {Uint8Array} data
	 * @param {{append?: boolean}} [opts]
	 * @returns {boolean}
	 */
	write(path, data, opts = {}) {
		const ok = super.write(path, data, opts);
		if (ok) {
			const key = normalizePath(path)?.join("/") ?? "";
			this.dirty.set(key, true);
			if (this.onWrite) this.onWrite(key);
		}
		return ok;
	}

	/**
	 * @param {string} path
	 * @returns {boolean}
	 */
	remove(path) {
		const ok = super.remove(path);
		if (ok) {
			const key = normalizePath(path)?.join("/") ?? "";
			this.dirty.set(key, false);
		}
		return ok;
	}

	/**
	 * Sync the dirty paths to the persistence backend. A removal clears
	 * the backend path (and any descendants the backend may hold).
	 *
	 * @returns {Promise<void>}
	 */
	async flush() {
		for (const [path, present] of this.dirty) {
			if (present) {
				// read comes from the vendored base class
				const bytes = /** @type {any} */ (this).read(path);
				if (bytes) await this.backend.writeFile(path, bytes);
			} else {
				await this.backend.removePath(path);
			}
		}
		this.dirty.clear();
	}

	/**
	 * Snapshot-only write with no dirty marking: loading the working root
	 * leaves the snapshot in sync with the backend, so a flush must not
	 * rewrite what it just loaded (no vault-sync churn).
	 *
	 * @param {string} path
	 * @param {Uint8Array} data
	 * @returns {boolean}
	 */
	load(path, data) {
		return super.write(path, data);
	}
}

/**
 * Load the whole working root into the snapshot. Write creates missing
 * parent directories, so an empty backend directory needs no mirroring.
 *
 * @param {SnapshotFs} fs
 * @param {PersistenceBackend} backend
 * @returns {Promise<number>} loaded file count
 */
async function loadSnapshot(fs, backend) {
	const files = await backend.listRecursive();
	for (const path of files) {
		const bytes = await backend.readFile(path);
		if (bytes) fs.load(path, bytes);
	}
	return files.length;
}

export { createBackend, loadSnapshot, NodeBackend, SnapshotFs, VaultBackend };

/**
 * @typedef {VaultBackend | NodeBackend} WorkingRootBackend
 */
