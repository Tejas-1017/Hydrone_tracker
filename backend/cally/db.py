"""Engine, sessions, migrations and backups."""

from __future__ import annotations

import logging
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker

from . import clock, config, models

log = logging.getLogger("cally.db")


class Database:
    def __init__(self, path: Path | None = None):
        self.path = Path(path) if path else config.data_dir() / "cally.db"
        self.engine = create_engine(
            f"sqlite:///{self.path.as_posix()}",
            connect_args={"check_same_thread": False, "timeout": 15},
        )

        @event.listens_for(self.engine, "connect")
        def _pragmas(conn, _record):
            cur = conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=FULL")  # reminders must survive power loss
            cur.close()

        self._sessions = sessionmaker(self.engine, expire_on_commit=False)

    @contextmanager
    def session(self):
        s: Session = self._sessions()
        try:
            yield s
            s.commit()
        except BaseException:
            s.rollback()
            raise
        finally:
            s.close()

    def migrate(self) -> None:
        from alembic import command
        from alembic.config import Config

        cfg = Config()
        cfg.set_main_option("script_location", str(config.resource_dir() / "migrations"))
        with self.engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "head")
        with self.session() as s:
            if s.scalar(select(models.Setting)) is None:
                s.add(models.Setting(id=1))
            if s.scalar(select(models.User)) is None:
                s.add(models.User(id=1))

    def backup(self, keep: int = 7, force: bool = False) -> Path | None:
        """Online backup, at most one per day unless forced."""
        folder = self.path.parent / "backups"
        folder.mkdir(exist_ok=True)
        stamp = clock.now_utc().strftime("%Y%m%d" + ("-%H%M%S" if force else ""))
        target = folder / f"cally-{stamp}.db"
        if target.exists() or not self.path.exists():
            return None
        src = sqlite3.connect(self.path)
        dst = sqlite3.connect(target)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        for old in sorted(folder.glob("cally-*.db"))[:-keep]:
            old.unlink(missing_ok=True)
        log.info("database backed up to %s", target)
        return target

    def check_integrity(self) -> bool:
        if not self.path.exists():
            return True
        try:
            conn = sqlite3.connect(self.path)
            try:
                return conn.execute("PRAGMA quick_check").fetchone()[0] == "ok"
            finally:
                conn.close()
        except sqlite3.DatabaseError:
            return False


def get_settings(s: Session) -> models.Setting:
    return s.get(models.Setting, 1)
