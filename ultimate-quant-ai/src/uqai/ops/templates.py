"""Starter files written by `uqai init`.

The configuration template is RENDERED from the dataclass defaults, so it can never drift from what the code really uses:
a test loads it back and checks it equals the defaults.
"""
from __future__ import annotations

import dataclasses
from typing import Any

from ..config import Config

HEADER = """# ULTIMATE QUANT AI - configuration (one person, one account).
# Every value below is the built-in default. Change only what you understand; the risk limits are protected:
# strategies, models and the learning engine can never modify them, and the dashboard shows their fingerprint.
#
# SAFETY SWITCHES (leave off until the paper results convince you):
#   [live] spot_enabled = false          -> real orders are impossible while this is false
#   [live] derivatives_enabled = false   -> real derivatives are blocked in this version regardless
"""

EXAMPLE_EVENTS = """[
  {"ts": "2030-01-01T13:30:00Z", "name": "EXEMPLE - remplacez par un vrai evenement (CPI, FOMC, emploi US...)", "impact": "high", "before_min": 30, "after_min": 60}
]
"""


def _lit(v: Any) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, str):
        return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'
    if isinstance(v, (tuple, list)):
        return "[" + ", ".join(_lit(x) for x in v) + "]"
    raise TypeError(f"cannot render {type(v).__name__} to TOML")


def render_default_toml(cfg: Config | None = None) -> str:
    cfg = cfg or Config()
    out = [HEADER]
    for sec in ("risk", "ind", "universe", "costs", "adaptive", "validation", "news", "live", "runtime"):
        dc = getattr(cfg, sec)
        out.append(f"\n[{sec}]")
        for f in dataclasses.fields(dc):
            out.append(f"{f.name} = {_lit(getattr(dc, f.name))}")
    out.append("\n# Per-strategy overrides, e.g.:\n# [strategies.trend_following]\n# enabled = true\n")
    return "\n".join(out)
