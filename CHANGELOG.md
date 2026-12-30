# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.0] - 2026-12-30

## [0.3.0] - 2026-12-30

### Added

- Uxn plugin: runs `.rom` files from the vault in chromeless workspace leaves and note embeds over the vendored web runtime of `platform_web.md` (uxn5 core, `volvelle-runner`, File device). The plugin ships no ROMs.
- ROM leaf semantics per `platform_web.md` single-ROM apps: restart on halt and `Alt+Esc`, leaf close as the host exit, leaf-scoped key capture, leaf resize mapped to the fixed hardware screen.
- Three ROM entry points through one registered view: a `.rom` click or context-menu pick in the file explorer, a `![[calculator.rom]]` embed in a note, and the Open ROM leaf command (fuzzy picker by metadata name).
- File-device backend: an in-memory `VolvelleFs` snapshot with dirty tracking, synced to the vault adapter (vault mode) or Node fs at the working root (gateway mode). The Varvara File device keeps its synchronous vendored contract unchanged.
- Host bridges over the snapshot write hook: `sys/plumb` dispatch through the translation table (read/edit/launcher/queued), the `.snarf` clipboard bridge to the OS clipboard, and `.theme` generation from the Obsidian theme preference.
- Working-root setting shared with the other Volvelle plugins; `make install` installs the bundle into an Obsidian vault.
- Vendored runtime with pinned provenance (`vendor/volvelle-web/VENDOR.md`), including the documented host-graph stub.
- Smoketests that run with no network: backend semantics, vault ROM discovery, and the plugin bundle against a mock vault.
