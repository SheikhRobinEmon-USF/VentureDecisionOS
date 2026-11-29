# Friendly wrappers around the tested command contract (see README).
SHELL := /bin/bash
API := uv run --project apps/api
.PHONY: bootstrap db migrate seed api worker web dev test test-api test-web test-e2e parity demo serve-demo doctor eval openapi secrets

bootstrap: ## install JS and Python dependencies, create .env
	@test -f .env || cp .env.example .env
	pnpm install --frozen-lockfile
	uv sync --project apps/api

db: ## start PostgreSQL in Docker
	docker compose up -d db

migrate:
	$(API) alembic -c apps/api/alembic.ini upgrade head

seed: ## load the three fictional sample ventures (idempotent)
	$(API) python scripts/seed_data.py

api: ## FastAPI on 127.0.0.1:8000 with the in-process research worker
	$(API) uvicorn venture_os.main:app --app-dir apps/api/src --host 127.0.0.1 --port 8000 --reload

worker: ## optional standalone research worker (set RUN_WORKER_IN_PROCESS=false for the API)
	$(API) python -m venture_os.workers.research_worker

web: ## Next.js UI on http://localhost:3000 in local mode
	pnpm --filter web dev

dev: db migrate seed ## database, migrations and seed; then run `make api` and `make web` in two terminals
	@echo "Now run: make api   (terminal 1)   and   make web   (terminal 2)"

test: test-api test-web ## unit, integration, parity and contract tests

test-api:
	cd apps/api && uv run pytest -q

test-web:
	pnpm test

parity: ## regenerate Python golden fixtures and check the TypeScript engine against them
	$(API) python scripts/build_golden.py
	pnpm --filter @vdos/domain test

test-e2e: ## Playwright against the static demo and the local stack (needs PostgreSQL)
	pnpm --filter web build:e2e
	pnpm --filter web test:e2e

demo: ## build the public static demo into apps/web/out and scan it for secrets
	$(API) python scripts/build_public_demo.py

serve-demo:
	node scripts/serve_static.mjs apps/web/out 4173

eval: ## synthetic review evaluation (add OLLAMA=model to run a live local model)
	$(API) python scripts/model_eval.py $(if $(OLLAMA),--ollama $(OLLAMA),)

openapi: ## export FastAPI OpenAPI into packages/contracts
	$(API) python scripts/export_openapi.py

secrets:
	python3 scripts/check_no_secrets.py .

doctor: ## check prerequisites and services
	@for c in node pnpm uv docker; do command -v $$c >/dev/null && echo "ok   $$c" || echo "MISSING $$c"; done
	@curl -sf http://127.0.0.1:8000/healthz >/dev/null && echo "ok   API on :8000" || echo "down API on :8000 (make api)"
	@curl -sf http://127.0.0.1:11434/api/tags >/dev/null && echo "ok   Ollama on :11434" || echo "info Ollama not running (optional)"
	@$(API) python scripts/verify_fixture_sources.py
