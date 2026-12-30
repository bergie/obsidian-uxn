# Vendored Volvelle web runtime

Vendored with `volvelle/platform/web/tools/vendor-runtime.mjs` (20 files).

- Source: `bergie/volvelle` repository, `platform/web/` tree at commit
  `f4c9029` ("Pop").
- Vendored upstream: [uxn5](https://git.sr.ht/~rabbits/uxn5) at `4f097f3`
  (2026-11-11), with the Volvelle device deltas described in the upstream
  `VENDOR.md` notes of the volvelle repository (`vendor/uxn5/VENDOR.md`).
- License: EUPL-1.2 (Volvelle runtime); uxn5 files MIT.

## Local additions in this copy

- `js/*.d.ts` and `js/components/*.d.ts` are declaration shims: the plugin
  sources are type-checked with `tsc --checkJs`, and the sibling
  declarations keep the vendored JS out of the type-checked program. The
  `.js` files stay byte-identical with upstream.
- The plugin build (`scripts/build.mjs`) bundles the uxn5 core and
  devices instead of loading them as script tags: an esbuild onLoad
  transform appends one `export` statement per vendored file at build
  time, and `plugins/uxn/src/uxn-globals.js` pins the constructors on
  globalThis where `volvelle-emu.js` resolves them. The files on disk
  stay byte-identical; no code is injected at runtime.

## Local deltas in this copy

- `js/host-graph.js` is an interface stub: the vendored runner imports the
  host-graph entry points, but this runtime does not boot NoFlo graphs yet.
  ROMs without `graphs/host.json` run standalone, and the stub keeps the
  standalone behavior byte-identical. Bringing the real host-graph wiring is
  a deliberate re-vendoring act (utility.md §6.6).

## Updating

Re-run the vendoring tool from the volvelle repository, then re-apply the
stub above:

```sh
node platform/web/tools/vendor-runtime.mjs ../obsidian-volvelle-runtime/vendor/volvelle-web
```
