"""Runtime settings, read from environment variables (see .env.example)."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = (
        "postgresql+psycopg://prescriptrace:change-me-locally@localhost:5432/prescriptrace"
    )
    cors_origins: str = "http://localhost:5173"
    log_level: str = "info"

    normalise_auto_accept: float = Field(0.90, ge=0, le=1)
    normalise_confirm_min: float = Field(0.60, ge=0, le=1)

    # Ask RxNav for suggestions when nothing local matches (capped below auto-accept).
    normalise_external: bool = True

    rate_limit_enabled: bool = True
    rate_limit_search: str = "120/minute"
    rate_limit_normalise: str = "60/minute"
    rate_limit_check: str = "30/minute"
    rate_limit_ocr: str = "10/minute"
    rate_limit_offline_pack: str = "6/minute"
    offline_pack_prebuild: bool = True  # build the offline pack in the background at startup
    # Live alert watch: re-check the CDSCO alert database every N hours (0 = off).
    live_refresh_hours: float = 6.0
    live_refresh_initial_delay: float = 120.0  # seconds after start-up
    rate_limit_live_refresh: str = "3/hour"
    ocr_max_bytes: int = 8 * 1024 * 1024

    openfda_api_key: str = ""
    ocr_engine: str = "tesseract"
    llm_provider: str = "none"
    llm_api_key: str = ""
    llm_model: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
