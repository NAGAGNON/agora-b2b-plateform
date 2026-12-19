"""The frozen specification of the forward test.  Everything that defines the strategy and the simulation lives in one JSON file whose SHA-256 is
written into the database when the test starts; every step re-checks it and refuses to run if the file has changed.  Nothing in this package can
therefore be tuned while the test is running without the change being visible (and the run being stopped)."""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SPEC_DIR = Path(__file__).resolve().parent


@dataclass(frozen=True)
class Spec:
    raw: dict[str, Any]

    @property
    def id(self) -> str:
        return str(self.raw["id"])

    @property
    def digest(self) -> str:
        return hashlib.sha256(json.dumps(self.raw, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()

    def __getitem__(self, k: str) -> Any:
        return self.raw[k]

    @property
    def bar_s(self) -> int:
        return int(self.raw["bar_minutes"]) * 60

    @property
    def breakout_bars(self) -> int:
        return int(self.raw["breakout_days"]) * (86400 // self.bar_s)

    @property
    def hold_bars(self) -> int:
        return int(self.raw["hold_days"]) * (86400 // self.bar_s)


def load_spec(path: str | Path | None = None) -> Spec:
    p = Path(path) if path else SPEC_DIR / "breakout_4h_n20_h5d.json"
    return Spec(json.loads(p.read_text(encoding="utf-8")))
