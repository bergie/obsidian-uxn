// SPDX-License-Identifier: EUPL-1.2
// Build the plugin bundle (plugins/uxn/main.js) with esbuild's JS API.
//
// The vendored uxn5 core and devices publish their constructors as
// classic-script globals (the generated PWA loads them with script
// tags). Bundling replaces the script tags: this build appends an
// `export` statement to each vendored file at load time (an onLoad
// transform; the files on disk stay byte-identical), and
// plugins/uxn/src/uxn-globals.js pins the constructors on globalThis,
// where the vendored volvelle-emu.js resolves them.

import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import esbuild from "esbuild";

const vendoredExports = {
	"vendor/volvelle-web/vendor/uxn5/src/uxn-wasm.js": "UxnWASM",
	"vendor/volvelle-web/vendor/uxn5/src/uxn.js": "Uxn",
	"vendor/volvelle-web/vendor/uxn5/src/devices/system.js": "System",
	"vendor/volvelle-web/vendor/uxn5/src/devices/console.js": "Console",
	"vendor/volvelle-web/vendor/uxn5/src/devices/screen.js": "Screen",
	"vendor/volvelle-web/vendor/uxn5/src/devices/datetime.js": "DateTime",
	"vendor/volvelle-web/vendor/uxn5/src/devices/mouse.js": "Mouse",
};

const vendorExports = {
	name: "uxn5-exports",
	setup(build) {
		build.onLoad(
			{
				filter:
					/vendor[\\/]volvelle-web[\\/]vendor[\\/]uxn5[\\/]src[\\/](uxn-wasm|uxn)\.js|vendor[\\/]volvelle-web[\\/]vendor[\\/]uxn5[\\/]src[\\/]devices[\\/](system|console|screen|datetime|mouse)\.js/,
			},
			async (args) => {
				const contents = await readFile(args.path, "utf8");
				const rel = relative(process.cwd(), args.path).replaceAll("\\", "/");
				const names = vendoredExports[rel];
				if (!names) return undefined;
				return {
					contents: `${contents}\nexport { ${names} };\n`,
					loader: "js",
				};
			},
		);
	},
};

await esbuild.build({
	entryPoints: ["plugins/uxn/src/main.js"],
	bundle: true,
	outfile: "plugins/uxn/main.js",
	format: "cjs",
	platform: "browser",
	charset: "utf8",
	external: ["obsidian", "electron", "node:fs", "node:path", "node:os"],
	alias: { "volvelle-web": "./vendor/volvelle-web" },
	plugins: [vendorExports],
});
