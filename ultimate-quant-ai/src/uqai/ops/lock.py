"""One trading process per data directory.

Two bots sharing one database and one exchange account would each believe they own the positions and could double every order.
The lock is an OS-level advisory lock (flock): it disappears by itself when the process dies, so a crash never leaves a stale lock behind.
"""
from __future__ import annotations

import os
from pathlib import Path

try:                                    # POSIX only; on other platforms the lock is a no-op and the README says "run one process"
    import fcntl
except ImportError:                     # pragma: no cover
    fcntl = None                        # type: ignore[assignment]


class AlreadyRunning(Exception):
    """Another trading process holds this data directory."""


class ProcessLock:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self._fh = None

    def acquire(self) -> "ProcessLock":
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fh = open(self.path, "a+")
        if fcntl is not None:
            try:
                fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                fh.seek(0)
                owner = fh.read().strip() or "?"
                fh.close()
                raise AlreadyRunning(f"another bot process (pid {owner}) already uses {self.path.parent}: stop it first, never run two bots on one account") from None
        fh.seek(0)
        fh.truncate()
        fh.write(str(os.getpid()))
        fh.flush()
        self._fh = fh
        return self

    def release(self) -> None:
        if self._fh is not None:
            try:
                if fcntl is not None:
                    fcntl.flock(self._fh.fileno(), fcntl.LOCK_UN)
            finally:
                self._fh.close()
                self._fh = None

    def __enter__(self) -> "ProcessLock":
        return self.acquire()

    def __exit__(self, *exc) -> None:
        self.release()
