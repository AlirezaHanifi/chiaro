# Chiaro: one command to set up, build and run.
#
#   make            install what is missing, build the web app if it changed, open the dashboard
#   make demo       the same, on a small synthetic library (no films needed)
#   make dev        API + Vite dev server with hot reload
#   make check      everything CI would run
#   make dist       build the web app, then dist/*.whl and dist/*.tar.gz (see RELEASING.md)
#   make version V=x.y.z   set the version in the three places that hold it
#
# Variables: PORT=8765, DATA=<data dir>, ARGS=<extra serve flags, e.g. --no-open>
#
# Each step runs only when its inputs changed, so a second `make` starts in about a second.

PORT ?= 8765
DATA ?=
ARGS ?=
DEMO_DIR := .demo
UV := uv
NPM := npm --prefix web

DATA_ARG := $(if $(DATA),--data-dir "$(DATA)",)
STATIC := src/chiaro/api/static/index.html
WEB_SRC := $(shell find web/src -type f 2>/dev/null) web/index.html web/vite.config.ts web/tsconfig.json

.DEFAULT_GOAL := run
.PHONY: run demo dev check test lint format doctor clean help prerequisites readme-assets dist version

help:
	@sed -n '1,13p' Makefile | sed 's/^# \{0,1\}//'

prerequisites:
	@command -v $(UV) >/dev/null || { echo "Chiaro needs uv: https://docs.astral.sh/uv/ (macOS: brew install uv)"; exit 1; }
	@command -v ffmpeg >/dev/null || { echo "Chiaro needs FFmpeg to analyze films (macOS: brew install ffmpeg)"; exit 1; }

# Python environment: re-synced only when the lock file changes.
.venv/.synced: pyproject.toml uv.lock
	$(UV) sync --quiet
	@touch $@

# Web dependencies and build: npm only when the lock file changes, Vite only when sources change.
web/node_modules/.installed: web/package.json web/package-lock.json
	@command -v npm >/dev/null || { echo "Building the web app needs Node 22.22+ (macOS: brew install node)"; exit 1; }
	$(NPM) ci --silent --no-audit --no-fund
	@touch $@

$(STATIC): web/node_modules/.installed $(WEB_SRC)
	$(NPM) run --silent build

run: prerequisites .venv/.synced $(STATIC)
	$(UV) run chiaro $(DATA_ARG) serve --port $(PORT) $(ARGS)

demo: prerequisites .venv/.synced $(STATIC)
	@test -d $(DEMO_DIR)/films || $(UV) run python scripts/make_demo_library.py $(DEMO_DIR)/films --data-dir $(DEMO_DIR)/data
	$(UV) run chiaro --data-dir $(DEMO_DIR)/data serve --port $(PORT) $(ARGS)

dev: prerequisites .venv/.synced web/node_modules/.installed
	@echo "API on :$(PORT), web app with hot reload on http://127.0.0.1:5173"
	@trap 'kill 0' INT TERM EXIT; \
	  $(UV) run chiaro $(DATA_ARG) serve --no-open --port $(PORT) & \
	  CHIARO_API=http://127.0.0.1:$(PORT) $(NPM) run dev -- --open; wait

lint: .venv/.synced
	$(UV) run ruff check
	$(UV) run ruff format --check

format: .venv/.synced
	$(UV) run ruff check --fix
	$(UV) run ruff format

test: .venv/.synced web/node_modules/.installed
	$(UV) run pytest -q
	$(NPM) test --silent

check: lint test $(STATIC)
	$(NPM) run --silent typecheck

# Source archive and wheel, both with the built web app (see [tool.hatch.build] in pyproject.toml).
dist: prerequisites .venv/.synced $(STATIC)
	rm -rf dist
	$(UV) build
	@$(UV) run python -c "import glob,sys,zipfile; w=glob.glob('dist/*.whl')[0]; sys.exit(0 if 'chiaro/api/static/index.html' in zipfile.ZipFile(w).namelist() else w+' lacks the web app')"
	@ls -l dist

# make version V=0.1.0 : edits pyproject.toml, src/chiaro/__init__.py and web/package.json
version:
	@test -n "$(V)" || { echo "usage: make version V=x.y.z"; exit 1; }
	@$(UV) run python scripts/set_version.py "$(V)"

doctor: .venv/.synced
	$(UV) run chiaro $(DATA_ARG) doctor

readme-assets: prerequisites .venv/.synced $(STATIC)
	$(UV) run python scripts/make_readme_assets.py $(if $(CATALOG),--catalog "$(CATALOG)")

clean:
	rm -rf $(DEMO_DIR) web/dist web/node_modules/.installed .venv/.synced
	find src/chiaro/api/static -mindepth 1 ! -name .gitkeep -exec rm -rf {} +
