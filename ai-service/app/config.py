from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    erp_workspace_root: str = str(Path(__file__).resolve().parents[2])
    chroma_persist_dir: str = str(Path(__file__).resolve().parents[1] / "data" / "chroma")
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5:1.5b-instruct"
    llama_server_url: str = "http://127.0.0.1:11435"
    embedding_model: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    whisper_model: str = "small"

    # Explicit directory allowlist (relative to erp_workspace_root)
    allowed_dirs: tuple[str, ...] = (
        "frontend/src",
        "backend/src",
        "docs",
    )

    # Allowed source/doc extensions
    allowed_extensions: tuple[str, ...] = (
        ".js",
        ".jsx",
        ".ts",
        ".tsx",
        ".sql",
        ".prisma",
        ".md",
        ".json",
    )

    # Strict denylist — never index secrets, dependencies, build artifacts, or binaries
    denied_dir_names: tuple[str, ...] = (
        "node_modules",
        ".git",
        "dist",
        "build",
        ".vite",
        "__pycache__",
        ".venv",
        "venv",
        "coverage",
        "assets",
    )

    denied_file_patterns: tuple[str, ...] = (
        ".env",
        ".pem",
        ".key",
        ".p12",
        ".pfx",
        "package-lock.json",
        "mockSeedData.js",
        "seedData.js",
    )

    max_file_bytes: int = 250_000
    chunk_max_chars: int = 1800
    chunk_overlap_chars: int = 200

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
