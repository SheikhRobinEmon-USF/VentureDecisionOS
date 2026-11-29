# Backend image for `docker compose up`. Ollama is NOT bundled; it runs on the host.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_LINK_MODE=copy
RUN pip install --no-cache-dir uv==0.11.32
WORKDIR /app
COPY apps/api/pyproject.toml apps/api/uv.lock apps/api/
RUN cd apps/api && uv sync --frozen --no-dev --no-install-project
COPY apps/api apps/api
COPY packages/fixtures packages/fixtures
COPY scripts/seed_data.py scripts/seed_data.py
RUN cd apps/api && uv sync --frozen --no-dev
RUN useradd --create-home app && chown -R app /app
USER app
EXPOSE 8000
CMD ["sh", "-c", "cd /app/apps/api && uv run --no-sync alembic upgrade head && uv run --no-sync python /app/scripts/seed_data.py && uv run --no-sync uvicorn venture_os.main:app --app-dir src --host 0.0.0.0 --port 8000"]
