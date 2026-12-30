# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Volvelle Runtime plugin: runs vendored Volvelle ROMs (`Calculator`, `Volvelle Status`) in chromeless workspace leaves over the vendored web runtime of `platform_web.md` (uxn5 core, `volvelle-runner`, File device).
- ROM leaf semantics per `platform_web.md` single-ROM apps: restart on halt and `Alt+Esc`, leaf close as the host exit, leaf-scoped key capture, leaf resize mapped to the fixed hardware screen.
- File-device backend: an in-memory `VolvelleFs` snapshot with dirty tracking, synced to the vault adapter (vault mode) or Node fs at the working root (gateway mode). The Varvara File device keeps its synchronous vendored contract unchanged.
- Working-root setting shared with the other Volvelle plugins; `make install` installs the bundle into an Obsidian vault.
- Vendored runtime with pinned provenance (`vendor/volvelle-web/VENDOR.md`), including the documented host-graph stub, plus the vendored `Calculator` and `Volvelle Status` ROM artifacts.
- Smoketests that run with no network: backend semantics, ROM metadata parsing, and the plugin bundle against a mock vault.
