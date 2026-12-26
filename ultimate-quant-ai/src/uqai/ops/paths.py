"""Where things live inside the data directory. Kept dependency-free so the supervision API can import it without pulling in any exchange code."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from ..config import Config


@dataclass(frozen=True)
class Paths:
    root: Path
    db: Path
    kill: Path
    vault: Path
    token: Path
    models: Path
    backups: Path


def paths(cfg: Config) -> Paths:
    r = Path(cfg.runtime.data_dir)
    return Paths(r, r / "uqai.db", r / "KILL", r / "secrets.enc", r / "api_token.sha256", r / "models", r / "backups")
