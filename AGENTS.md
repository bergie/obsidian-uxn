# AGENTS.md — obsidian-volvelle-runtime

Guidelines for coding agents working in this repository.

## Git

- Commits are allowed in this repo. Keep them **atomic**: one logical change per commit.
- Use **clear one-liner messages** (imperative mood, no body required).
- Keep the build green: every commit passes `make check` and `make test`.

## Project

- This repository holds the **Volvelle Runtime** Obsidian plugin (`volvelle-runtime`). It runs Volvelle ROMs in workspace leaves: one leaf runs one ROM, chromeless, over the File-device contracts of the working root. The plugin ships no ROMs; it opens whatever `.rom` files the vault holds, through the `rom` extension registration (explorer click, embed, and the Open ROM leaf command all end in the same FileView).
- Normative sources, in the `volvelle` repository:
  - `docs/platform_obsidian.md`: the ROM runtime plugin contract (ROM leaves, File-device backends, plumb translation, ledger projection), the storage topology, and the degradation ladder.
  - `docs/platform_web.md`: the vendored web runtime this plugin vendors (`platform/web/`), the single-ROM semantics (restart on halt, Alt+Esc host intercept, fixed hardware screen), and the runtime file list.
  - `docs/reader.md` §5.2: the provenance-ledger elision the ledger projection follows (not yet implemented here).
  - `docs/utility.md` §7.6: the working root and the File-device contract.
  - `SPEC.md` §10: the File-device semantic conformance the backends must pass.
- Source is vanilla ES2022 JavaScript with inline JSDoc type annotations; type-checked with `tsc --checkJs`, bundled with esbuild. No TypeScript transpile step.
- Vendoring rules:
  - `vendor/volvelle-web/` is vendored from `volvelle/platform/web` with the upstream tool; its `VENDOR.md` pins the source commit and the local deltas. Re-vendoring is a deliberate act (utility.md §6.6).
  - The vendored uxn5 core and devices load as classic scripts (byte-identical with upstream, same mechanism as the generated PWA); the ESM glue (runner, emu, file device, controller wrapper, fs) is bundled into `main.js`.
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
