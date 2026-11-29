from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../../.env"), extra="ignore")

    app_env: str = "development"
    app_mode: str = "local"
    database_url: str = "postgresql+psycopg://venture:venture@127.0.0.1:5432/venture_os"
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_market_model: str = ""
    ollama_skeptic_model: str = ""
    hosted_model_enabled: bool = False
    hosted_model_provider: str = "openrouter"
    hosted_model_name: str = ""
    openrouter_api_key: str = ""
    fred_api_key: str = ""
    allowed_source_domains: str = (
        "api.worldbank.org,data.worldbank.org,fred.stlouisfed.org,bls.gov,census.gov,data.imf.org"
    )
    snapshot_dir: str = "./data/snapshots"
    analytics_duckdb_path: str = "./data/analytics/venture_os.duckdb"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    max_source_bytes: int = 2_000_000
    run_worker_in_process: bool = True

    @property
    def allowed_domains(self) -> list[str]:
        return [d.strip().lower() for d in self.allowed_source_domains.split(",") if d.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
