# AGENTS.md — obsidian-uxn

Guidelines for coding agents working in this repository.

## Git

- Commits are allowed in this repo. Keep them **atomic**: one logical change per commit.
- Use **clear one-liner messages** (imperative mood, no body required).
- Keep the build green: every commit passes `make check` and `make test`.

## Project

- This repository holds the **Uxn** Obsidian plugin (`uxn`, repository `obsidian-uxn`). It runs Uxn and Varvara ROMs in workspace leaves and note embeds: one view runs one ROM, chromeless, with a File device over a working directory. The plugin ships no ROMs; it opens whatever `.rom` files the vault holds, through the `rom` extension registration (explorer click, embed, and the Open ROM command all end in the same FileView).
- Normative sources, in the `volvelle` repository:
  - `docs/platform_web.md` is the primary contract for the vendored runtime (single-ROM semantics, Alt+Esc host intercept, fixed hardware screen, runtime file list).
  - `docs/platform_obsidian.md`: the Obsidian platform contract (projection hosts, ROM leaves, storage topology, degradation ladder). The Volvelle-specific layers it describes (plumb translation, ledger projection) are future work for a Volvelle projection plugin, not this repository.
  - `docs/platform_web.md`: the vendored web runtime this plugin vendors (`platform/web/`), the single-ROM semantics (restart on halt, Alt+Esc host intercept, fixed hardware screen), and the runtime file list.
  - `docs/reader.md` §5.2: the provenance-ledger elision the ledger projection follows (not yet implemented here).
  - `docs/utility.md` §7.6: the working root and the File-device contract.
  - `docs/launcher.md` §2.8: the `sys/plumb` message contract and the translation table (also `docs/reader.md` §10).
  - `docs/app.md` §4.3: the `.snarf` clipboard bridge; `docs/app.md` §5.2: the `.theme` palette and precedence.

  - `SPEC.md` §10: the File-device semantic conformance the backends must pass.
- Source is vanilla ES2022 JavaScript with inline JSDoc type annotations; type-checked with `tsc --checkJs`, bundled with esbuild. No TypeScript transpile step.
- Vendoring rules:
  - `vendor/volvelle-web/` is vendored from `volvelle/platform/web` with the upstream tool; its `VENDOR.md` pins the source commit and the local deltas. Re-vendoring is a deliberate act (utility.md §6.6).
  - The vendored uxn5 core and devices are bundled into `main.js` by `scripts/build.mjs`: an esbuild onLoad transform appends one `export` statement per vendored file at build time (files on disk stay byte-identical), and `plugins/uxn/src/uxn-globals.js` pins the constructors on globalThis for the vendored emu. No script elements and no runtime code injection (community review requirement).
  - Exclude `vendor/` from lint and typecheck; never edit vendored files. The `.d.ts` shims next to vendored modules are local additions, not edits.
  - `test/fixtures/calculator.rom` is a test fixture, not a shipped ROM.
- Layout: `manifest.json` sits at the repository root (the community directory reads it from HEAD of the default branch). `plugins/runtime/` holds the plugin source, `styles.css`, and built `main.js`.
- Build/test/lint entry points are `make` targets (`make plugins/runtime/main.js`, `make check`, `make test`, `make lint`, `make install` to install into an Obsidian vault, `VAULT=~/Other make install` to pick another) — see `Makefile`.
- Tests run with no network. They cover the plugin glue and the snapshot backend; the vendored runtime keeps its own browser test suite upstream.

## Known limits (honest absence)

- One active ROM leaf at a time: the vendored runtime resolves console and screen element ids by document lookup, so two live leaves would race for them.
- No host graphs: `vendor/volvelle-web/js/host-graph.js` is an interface stub; ROMs without `graphs/host.json` run standalone.
- No Console transport and no `sys/ctl`: the plugin reports the honest absent state.
- No plumb translation and no ledger projection yet.
