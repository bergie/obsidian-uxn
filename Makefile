# obsidian-volvelle-runtime — POSIX make entry point
# Layout: plugins/runtime/ (the plugin), vendor/volvelle-web/ (vendored
# runtime, see its VENDOR.md). ROMs are not shipped: the plugin loads
# whatever .rom files the vault holds.
# Targets: plugins/runtime/main.js, check (tsc --checkJs), test, lint,
#          install (into an Obsidian vault), clean

NODE ?= node
BIN := node_modules/.bin
BIOME ?= $(BIN)/biome
VAULT ?= $(HOME)/Vault

PLUG := plugins/runtime
UI := $(wildcard $(PLUG)/src/*.js)
TESTS := $(wildcard test/test-*.mjs)

.PHONY: all check test lint install clean

all: $(PLUG)/main.js

$(PLUG)/main.js: $(UI) vendor/volvelle-web node_modules/.install-stamp
	$(BIN)/esbuild $(PLUG)/src/main.js --bundle --outfile=$@ \
		--format=cjs --platform=browser --charset=utf8 \
		--external:obsidian --external:electron \
		--external:node:fs --external:node:path --external:node:os

node_modules/.install-stamp: package.json
	npm install --no-audit --no-fund
	@npm install-scripts approve esbuild >/dev/null 2>&1 || true
	@npm rebuild esbuild >/dev/null 2>&1 || true
	touch $@

check: node_modules/.install-stamp
	$(BIN)/tsc --noEmit --checkJs --target es2022 --module nodenext \
		--moduleResolution nodenext --strict --allowJs --types node

test: node_modules/.install-stamp $(PLUG)/main.js
	@for t in $(TESTS); do \
		echo "== $$t"; $(NODE) $$t || exit 1; \
	done

lint:
	$(BIOME) check --write $(PLUG)/src test

UXN5 := vendor/volvelle-web/vendor/uxn5/src
DEST := $(VAULT)/.obsidian/plugins/volvelle-runtime

install: all
	mkdir -p $(DEST)/vendor/uxn5/src/devices
	cp manifest.json $(PLUG)/main.js $(PLUG)/styles.css $(DEST)/
	# The uxn5 core and devices load as classic scripts at boot and must
	# ship next to main.js under the same vendor layout.
	cp $(UXN5)/uxn-wasm.js $(UXN5)/uxn.js $(DEST)/vendor/uxn5/src/
	cp $(UXN5)/devices/system.js $(UXN5)/devices/console.js $(UXN5)/devices/screen.js $(UXN5)/devices/datetime.js $(UXN5)/devices/mouse.js $(DEST)/vendor/uxn5/src/devices/
	@echo "installed volvelle-runtime into $(DEST)"

clean:
	rm -f $(PLUG)/main.js
