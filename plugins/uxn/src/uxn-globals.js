// SPDX-License-Identifier: EUPL-1.2
/**
 * Pin the vendored uxn5 constructors on globalThis. The vendored
 * `volvelle-emu.js` resolves `Uxn` / `UxnWASM` and the device
 * constructors as classic-script globals — the generated PWA loads them
 * with script tags, and this bundle replaces the script tags with static
 * imports whose `export` statements are injected at build time
 * (scripts/build.mjs, onLoad transform; the vendored files on disk stay
 * byte-identical). This module must evaluate before the first Volvelle
 * instance boots.
 */

// @ts-expect-error vendored uxn5 ships without typings
import { Console } from "volvelle-web/vendor/uxn5/src/devices/console.js";
// @ts-expect-error vendored uxn5 ships without typings
import { DateTime } from "volvelle-web/vendor/uxn5/src/devices/datetime.js";
// @ts-expect-error vendored uxn5 ships without typings
import { Mouse } from "volvelle-web/vendor/uxn5/src/devices/mouse.js";
// @ts-expect-error vendored uxn5 ships without typings
import { Screen } from "volvelle-web/vendor/uxn5/src/devices/screen.js";
// @ts-expect-error vendored uxn5 ships without typings
import { System } from "volvelle-web/vendor/uxn5/src/devices/system.js";
// @ts-expect-error vendored uxn5 ships without typings
import { Uxn } from "volvelle-web/vendor/uxn5/src/uxn.js";
// @ts-expect-error vendored uxn5 ships without typings
import { UxnWASM } from "volvelle-web/vendor/uxn5/src/uxn-wasm.js";

globalThis.UxnWASM = UxnWASM;
globalThis.Uxn = Uxn;
globalThis.System = System;
globalThis.Console = Console;
globalThis.Screen = Screen;
globalThis.DateTime = DateTime;
globalThis.Mouse = Mouse;
