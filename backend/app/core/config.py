from pydantic_settings import BaseSettings
from typing import List
import secrets


class Settings(BaseSettings):
    # App
    APP_NAME: str = "AI Interview Platform"
    DEBUG: bool = False
    ENVIRONMENT: str = "development"  # development | production
    # Generated per-process if not provided. OVERRIDE in production via env.
    SECRET_KEY: str = secrets.token_urlsafe(48)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Database — sqlite for dev, postgres for prod. Both work via same URL.
    DATABASE_URL: str = "sqlite:///./interview.db"

    # Redis (Upstash works with the same URL scheme)
    REDIS_URL: str = "redis://localhost:6379"

    # CORS — comma-separated list of allowed origins in production
    ALLOWED_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    # LLM provider: "ollama" (local dev) | "groq" (cloud free tier) | "openai" | "anthropic"
    LLM_PROVIDER: str = "ollama"

    # Ollama (dev only)
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3.2:3b"

    # Groq — free tier ~14k req/day, fast llama-3 inference
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "llama-3.3-70b-versatile"
    # Optional separate model for end-of-interview scoring (more thorough reasoning)
    GROQ_SCORING_MODEL: str = ""

    # Speech-to-text. "browser" = use browser SpeechRecognition (free, default).
    # "groq" = upload 30s audio chunks to Groq Whisper API for premium accuracy.
    STT_PROVIDER: str = "browser"
    GROQ_WHISPER_MODEL: str = "whisper-large-v3-turbo"

    # OpenAI (for RAG embeddings + gpt-4o-mini scoring)
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-small"

    # Anthropic (premium tier)
    ANTHROPIC_API_KEY: str = ""

    # Voice AI (voice.foliofyx.in) — natural neural TTS. Preferred provider for
    # turn-based-mode TTS. The live voice-agent WS runs client-side and needs no key.
    VOICE_API_KEY: str = ""                       # vk_... — keep server-side
    VOICE_BASE_URL: str = "https://voice.foliofyx.in"
    VOICE_TTS_VOICE: str = "af_heart"             # default voice; ids from GET /v1/tts/catalog

    # ElevenLabs (secondary TTS fallback)
    ELEVENLABS_API_KEY: str = ""
    ELEVENLABS_VOICE_ID: str = "21m00Tcm4TlvDq8ikWAM"

    # Whisper (installed; not on hot path)
    WHISPER_MODEL: str = "base"

    # ── Object storage ────────────────────────────────────────────────────────
    # Drivers: "local" (./uploads) | "s3" (S3 or any S3-compatible: R2, B2, MinIO)
    STORAGE_DRIVER: str = "local"
    UPLOAD_DIR: str = "./uploads"  # used when STORAGE_DRIVER=local
    MAX_UPLOAD_SIZE: int = 50 * 1024 * 1024  # 50 MB

    # S3 / R2 settings (used when STORAGE_DRIVER=s3)
    S3_BUCKET: str = ""
    S3_REGION: str = "auto"
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    # For R2: https://<account_id>.r2.cloudflarestorage.com
    # For AWS S3: leave blank — boto3 derives from region
    S3_ENDPOINT_URL: str = ""
    # Public base URL for read access (custom domain or *.r2.dev / *.s3.amazonaws.com)
    S3_PUBLIC_BASE_URL: str = ""

    # Email
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    FROM_EMAIL: str = "noreply@hireview.app"

    class Config:
        env_file = ".env"
        case_sensitive = True

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.lower() == "production"

    @property
    def is_postgres(self) -> bool:
        return self.DATABASE_URL.startswith(("postgresql://", "postgres://"))


settings = Settings()
