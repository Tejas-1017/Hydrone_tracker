"""Reminder delivery while CALLY is closed, driven by Windows Task Scheduler.

The task runs once a minute while the user is signed in. It exits immediately when
the app is alive, otherwise it shows due reminders as toasts (no speech).
"""

from __future__ import annotations

import logging
import subprocess
import sys
from pathlib import Path

from ..db import Database
from .notify import notify_user
from .scheduler import ReminderScheduler, app_is_running

log = logging.getLogger("cally.fallback")
TASK_NAME = "CALLY Reminder Fallback"


def run_once() -> int:
    if app_is_running():
        return 0
    db = Database()
    if not db.path.exists():
        return 0
    db.migrate()
    scheduler = ReminderScheduler(db, lambda n: notify_user(n.title, n.body), heartbeat=False)
    count = scheduler.tick()
    if count:
        log.info("delivered %s reminder(s) while the app was closed", count)
    return count


def _command() -> tuple[str, str, str]:
    if getattr(sys, "frozen", False):
        exe = Path(sys.executable)
        return str(exe), "--fallback", str(exe.parent)
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    return str(pythonw), "-m cally --fallback", str(Path(__file__).resolve().parents[2])


def _powershell(script: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        capture_output=True,
        text=True,
        timeout=60,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def _quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def install_task() -> None:
    exe, args, cwd = _command()
    script = f"""
$ErrorActionPreference = 'Stop'
$action = New-ScheduledTaskAction -Execute {_quote(exe)} -Argument {_quote(args)} -WorkingDirectory {_quote(cwd)}
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 3)
Register-ScheduledTask -TaskName {_quote(TASK_NAME)} -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
"""
    result = _powershell(script)
    if result.returncode != 0:
        raise RuntimeError(f"Could not create the scheduled task: {result.stderr.strip()[:400]}")


def remove_task() -> None:
    _powershell(f"Unregister-ScheduledTask -TaskName {_quote(TASK_NAME)} -Confirm:$false -ErrorAction SilentlyContinue")


def task_installed() -> bool:
    return _powershell(f"if (Get-ScheduledTask -TaskName {_quote(TASK_NAME)} -ErrorAction SilentlyContinue) {{ exit 0 }} else {{ exit 1 }}").returncode == 0
