# Uxn for Obsidian

Uxn is an [Obsidian](https://obsidian.md) plugin. It runs [Uxn](https://wiki.xxiivv.com/site/uxn.html) and [Varvara](https://wiki.xxiivv.com/site/varvara.html) ROMs in Obsidian workspace leaves and note embeds.

The plugin embeds the [uxn5](https://git.sr.ht/~rabbits/uxn5) core and the Varvara device set, with a File device over a working directory. The plugin ships no ROMs: it opens whatever `.rom` files the vault holds.

## How it works

Pick a ROM with the **Open ROM** command, click a `.rom` file in the file explorer, or embed one in a note. The leaf hosts the ROM on a canvas:

- The leaf resize maps to `Screen/resize`. The ROM lays out for the real pane size.
- Key capture is leaf-scoped. Keys reach the ROM while the canvas holds focus. Bare `Esc` reaches the ROM.
- `Alt+Esc` and a halt restart the ROM. Closing the leaf is the exit.
- The File device reads and writes the working directory. The layout follows the [Volvelle working-directory contract](https://github.com/bergie/volvelle/blob/main/docs/utility.md), so Volvelle utilities see `spool/`, `var/`, and `notes/` like on any other host.

The ROM writes go through an in-memory snapshot that syncs to the working directory. The Volvelle web shell uses the same snapshot architecture with OPFS. The file contracts are byte-identical.

## ROMs come from the vault

A natural spot mirrors the runtime's own install layout:

```text
apps/calculator/calculator.rom
```

A ROM opens three ways:

| Entry | Action |
| --- | --- |
| File explorer | Click a `.rom` file, or right-click and pick `Open in ROM leaf` |
| Embed | Put `![[calculator.rom]]` in a note; the ROM renders in the embed |
| Command | `Open ROM` picks a ROM by its metadata name |

The ROM still runs against the working directory as its File root, not against the ROM file's folder.

## Working directory

One setting names the working directory:

| Mode | Where | Working directory |
| --- | --- | --- |
| Vault mode (default) | Desktop and mobile | Inside the vault. Default: the vault root |
| Gateway mode | Desktop with Node.js | An absolute path to a [Volvelle gateway](https://github.com/bergie/volvelle-gateway) working root. The vault stays clean |

## Vendored runtime

The plugin vendors the [Volvelle web runtime](https://github.com/bergie/volvelle/blob/main/docs/platform_web.md) from the volvelle repository: the vendored uxn5 core, the Varvara devices, and the runner component. `vendor/volvelle-web/VENDOR.md` pins the source commits. The vendored files are never edited; local deltas live in one documented stub.

## Host bridges

The plugin acts as the host for the synthetic files a ROM writes:

| File | Bridge |
| --- | --- |
| `sys/plumb` | One write is one message (`key: value` headers, optional body). `to: read` opens the path natively (anchor aware), `to: edit` opens the editor, `to: launcher` closes the leaf, and `queued:` toasts `[ QUEUED VIA SPOOL ]`. `cursor` and `return` drop. The message is consumed on dispatch |
| `.snarf` | A ROM snarf write carries the text to the OS clipboard. Paste rides the Controller paste event into the ROM |
| `.theme` | Generated from the Obsidian theme preference at boot when the working root carries none. A `.theme` you install wins. The ROM can still flip with Alt+I |

## Honest absence

| Capability | State |
| --- | --- |
| Console transport (`nc`) | Not fulfilled. Index ROMs make no `nc` requests, and `sys/ctl` reports the absent state |
| Launcher and app switching | No launcher. A `launch` file write shows a notice |
| Host graphs | A bundle without `graphs/host.json` runs standalone. Graph boot is not implemented yet |
| Volvelle projections | No provenance-ledger projection yet |

One view runs at a time. The vendored runtime resolves element ids by document lookup, so an embed and a leaf would race for them.

## Commands

| Command | Action |
| --- | --- |
| Open ROM | Picks a `.rom` file from the vault and opens it in a leaf. One leaf stays active; a second pick reuses it |

## Related plugins

- [obsidian-volvelle-annotations](https://github.com/bergie/obsidian-volvelle-annotations): Annotations in Volvelle recfile sidecars. The plugin never edits the note text.
- [obsidian-volvelle-progress](https://github.com/bergie/obsidian-volvelle-progress): Progress sidecars from the scroll position.
- [obsidian-volvelle-fetch-url](https://github.com/bergie/obsidian-volvelle-fetch-url): Queues a URL for later reading.
