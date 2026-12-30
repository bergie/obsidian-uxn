# Volvelle Runtime

Volvelle Runtime is an [Obsidian](https://obsidian.md) plugin. It runs Volvelle ROMs in Obsidian workspace leaves. One leaf runs one ROM, with no shell chrome.

The plugin runs the same vendored Varvara runtime as the Volvelle web shell: the uxn5 core, the Volvelle File device, and the `volvelle-runner` component. The ROMs stay stock.

## How it works

Pick a ROM with the **Open ROM leaf** command. The leaf hosts the ROM on a canvas:

- The leaf resize maps to `Screen/resize`. The ROM lays out for the real pane size.
- Key capture is leaf-scoped. Keys reach the ROM while the canvas holds focus. Bare `Esc` reaches the ROM.
- The host intercept is the leaf close action. Inside the leaf, `Alt+Esc` and a halt restart the ROM, as in a single-ROM web app.
- The File device reads and writes the working root. The working root follows the [Volvelle working directory contract](https://github.com/bergie/volvelle/blob/main/docs/utility.md), so a ROM sees `spool/`, `var/`, and `notes/` like on any other host.

The ROM writes go through an in-memory snapshot that syncs to the working root. The web shell uses the same snapshot architecture with OPFS. The file contracts are byte-identical.

## Working root

One setting names the working root:

| Mode | Where | Working root |
| --- | --- | --- |
| Vault mode (default) | Desktop and mobile | Inside the vault. Default: the vault root |
| Gateway mode | Desktop with Node.js | An absolute path to the [volvelle-gateway](https://github.com/bergie/volvelle-gateway) working root. The vault stays clean |

## ROMs come from the vault

The plugin ships no ROMs. It opens whatever `.rom` files the vault holds, wherever they live. A natural spot mirrors the runtime's own install layout:

```text
apps/calculator/calculator.rom
```

A ROM opens three ways:

| Entry | Action |
| --- | --- |
| File explorer | Click a `.rom` file, or right-click and pick `Open in ROM leaf` |
| Embed | Put `![[calculator.rom]]` in a note; the ROM renders in the embed |
| Command | `Open ROM leaf` picks a ROM by its metadata name |

The ROM still runs against the working root as its File root, not against the ROM file's folder.

## Honest absence

| Capability | State |
| --- | --- |
| Console transport (`nc`) | Not fulfilled. Index ROMs make no `nc` requests, and `sys/ctl` reports the absent state |
| Launcher and app switching | No launcher. `to: launcher` closes the leaf. Other `launch` ids show a notice |
| Multiple live ROM views | One view at a time. The vendored runtime resolves element ids by document lookup, so an embed and a leaf would race for them |
| Host graphs | A bundle without `graphs/host.json` runs standalone. Graph boot is not implemented yet |
| Plumb translation and ledger projection | Not implemented yet |

## Commands

| Command | Action |
| --- | --- |
| Open ROM leaf | Picks a `.rom` file from the vault and opens it in a leaf. One leaf stays active; a second pick reuses it |

## Related plugins

- [obsidian-volvelle-annotations](https://github.com/bergie/obsidian-volvelle-annotations): Annotations in Volvelle recfile sidecars. The plugin never edits the note text.
- [obsidian-volvelle-progress](https://github.com/bergie/obsidian-volvelle-progress): Progress sidecars from the scroll position.
- [obsidian-volvelle-fetch-url](https://github.com/bergie/obsidian-volvelle-fetch-url): Queues a URL for later reading.
