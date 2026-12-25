# Short names for the scripts in package.json, which do the work.
# On Windows, run make from Git Bash.
.PHONY: help setup doctor build start dev check check-rust lint format test e2e pages desktop clean

help:
	@echo "make setup    install packages and the test browser, then build"
	@echo "make doctor   find out what is wrong and how to fix it"
	@echo "make start    build and open NullPointer"
	@echo "make dev      serve the pages with live reload (needs make start)"
	@echo "make check    lint, build, unit tests and browser tests, like CI"
	@echo "make check-rust   check desktop formatting, Clippy and Rust tests"
	@echo "make lint     check layout, mistakes and types"
	@echo "make format   fix the layout"
	@echo "make test     unit tests"
	@echo "make e2e      browser tests"
	@echo "make pages    build the project site in dist/pages"
	@echo "make desktop  build the desktop app to try (needs Rust)"
	@echo "make clean    delete build output"

setup:
	npm ci
	npx playwright install chromium
	npm run build
	@hugo version 2>/dev/null | grep -q "v0.172.3-" || echo "Note: publishing and the full tests need Hugo 0.172.3 on PATH. Everything else is ready."

# Fine without make too: node server/doctor.mjs
doctor:
	@node server/doctor.mjs

build:
	npm run build

start: build
	npm start

dev:
	npm run dev

lint:
	npm run lint

format:
	npm run format

test:
	npm test

e2e: build
	npm run e2e

# In this order, so a quick failure comes first.
check:
	npm run lint
	npm run build
	npm test
	npm run e2e

# Tauri embeds the pages and checks the bundled engine at compile time.
check-rust:
	cargo fmt --check --manifest-path src-tauri/Cargo.toml
	npm run build
	node desktop/build.ts --prepare
	cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
	cargo test --locked --manifest-path src-tauri/Cargo.toml

pages:
	npm run pages

desktop: build
	npm run desktop

clean:
	rm -rf dist coverage test-results
