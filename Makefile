# obsidian-volvelle-runtime — POSIX make entry point
# Layout: plugins/runtime/ (the plugin), vendor/volvelle-web/ (vendored
# runtime, see its VENDOR.md), roms/ (vendored ROM artifacts)
# Targets: plugins/runtime/main.js, check (tsc --checkJs), test, lint,
#          install (into an Obsidian vault), clean

NODE ?= node
BIN := node_modules/.bin
BIOME ?= $(BIN)/biome
VAULT ?= $(HOME)/Vault

PLUG := plugins/runtime
UI := $(wildcard $(PLUG)/src/*.js)
TESTS := $(wildcard test/test-*.mjs)
ROMS := $(wildcard roms/*/*.rom)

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

test: node_modules/.install-stamp $(PLUG)/main.js roms/index.json
	@for t in $(TESTS); do \
		echo "== $$t"; $(NODE) $$t || exit 1; \
	done

lint:
	$(BIOME) check --write $(PLUG)/src test scripts

install: all roms/index.json
	mkdir -p $(VAULT)/.obsidian/plugins/volvelle-runtime
	cp manifest.json $(PLUG)/main.js $(PLUG)/styles.css $(VAULT)/.obsidian/plugins/volvelle-runtime/
	cp -R roms $(VAULT)/.obsidian/plugins/volvelle-runtime/roms
	@echo "installed volvelle-runtime into $(VAULT)/.obsidian/plugins/volvelle-runtime"

roms/index.json: $(ROMS) scripts/rom-index.mjs
	$(NODE) scripts/rom-index.mjs

clean:
	rm -f $(PLUG)/main.js
