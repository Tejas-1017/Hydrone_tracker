import os
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

REAL_DATA = Path(os.environ.get("APPDATA", Path.home())) / "CALLY"
os.environ.setdefault("CALLY_MODELS_DIR", str(REAL_DATA / "models"))
os.environ["CALLY_DATA_DIR"] = tempfile.mkdtemp(prefix="cally-test-")  # never touch real data
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cally import clock  # noqa: E402
from cally.db import Database  # noqa: E402

IST = ZoneInfo("Asia/Kolkata")
NOW = datetime(2026, 3, 10, 10, 0, tzinfo=IST)  # a Tuesday


@pytest.fixture
def now():
    clock.set_override(NOW)
    yield NOW
    clock.set_override(None)


@pytest.fixture
def db(tmp_path, now):
    database = Database(tmp_path / "test.db")
    database.migrate()
    yield database
    database.engine.dispose()
