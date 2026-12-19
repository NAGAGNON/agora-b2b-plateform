"""Lecture SEULE de la base du robot (`mode=ro` + `PRAGMA query_only`). Une connexion par appel : rien n'est garde ouvert, rien ne peut etre ecrit."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any
from urllib.parse import quote


class ReaderError(Exception):
    """La base du robot est absente ou illisible."""


class TradingReader:
    def __init__(self, path: str | Path):
        self.path = Path(path)

    def _connect(self) -> sqlite3.Connection:
        if not self.path.exists():
            raise ReaderError("base du robot introuvable")
        try:
            c = sqlite3.connect(f"file:{quote(str(self.path))}?mode=ro", uri=True, timeout=2.0)
            c.row_factory = sqlite3.Row
            c.execute("PRAGMA query_only=ON")
            return c
        except sqlite3.Error as e:
            raise ReaderError(f"base illisible : {e}") from e

    def query(self, sql: str, args: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        c = self._connect()
        try:
            return [dict(r) for r in c.execute(sql, list(args)).fetchall()]
        except sqlite3.Error as e:
            raise ReaderError(f"lecture impossible : {e}") from e
        finally:
            c.close()

    def one(self, sql: str, args: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        r = self.query(sql, args)
        return r[0] if r else None

    def kv(self, key: str, default: Any = None) -> Any:
        r = self.one("SELECT v FROM kv WHERE k=?", (key,))
        if not r:
            return default
        try:
            return json.loads(r["v"])
        except (ValueError, TypeError):
            return default

    def table_exists(self, name: str) -> bool:
        return bool(self.one("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?", (name,)))
