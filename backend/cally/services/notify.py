"""Windows toast notifications, raised from the backend so they work without a window."""

from __future__ import annotations

import base64
import logging
import subprocess
import sys
from xml.sax.saxutils import escape

log = logging.getLogger("cally.notify")
APP_ID = "CALLY.Assistant"

_SCRIPT = r"""
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Classes\AppUserModelId\__APP__'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null; New-ItemProperty -Path $key -Name DisplayName -Value 'Buddy' -Force | Out-Null }
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__XML__')))
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('__APP__')
if ($notifier.Setting -ne 'Enabled') { throw "notifications are disabled: $($notifier.Setting)" }
$notifier.Show($toast)
"""


def build_toast_xml(title: str, body: str) -> str:
    return (
        '<toast scenario="reminder"><visual><binding template="ToastGeneric">'
        f"<text>{escape(title)}</text><text>{escape(body)}</text>"
        "</binding></visual>"
        '<audio src="ms-winsoundevent:Notification.Reminder"/>'
        '<actions><action content="Dismiss" arguments="dismiss" activationType="system"/></actions>'
        "</toast>"
    )


def show_toast(title: str, body: str) -> bool:
    """True only if Windows accepted the notification."""
    if sys.platform != "win32":
        log.warning("notifications are only implemented for Windows")
        return False
    # Text travels as base64 XML, so event titles can never be executed as script.
    xml = base64.b64encode(build_toast_xml(title, body).encode("utf-8")).decode("ascii")
    script = _SCRIPT.replace("__APP__", APP_ID).replace("__XML__", xml)
    encoded = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-OutputFormat", "Text", "-EncodedCommand", encoded],
            capture_output=True,
            timeout=30,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        log.error("toast failed: %s", exc)
        return False
    if result.returncode != 0:
        log.error("toast failed: %s", result.stderr.decode(errors="replace")[:500])
        return False
    return True


_POPUP = r"""
$d = [Text.Encoding]::UTF8
$body = $d.GetString([Convert]::FromBase64String('__BODY__'))
$title = $d.GetString([Convert]::FromBase64String('__TITLE__'))
# 0 = stay until dismissed; 0x40 information icon and sound; 0x40000 on top of other windows
(New-Object -ComObject WScript.Shell).Popup($body, 0, $title, 0x40040) | Out-Null
"""


def show_popup(title: str, body: str) -> bool:
    """A plain window that appears even when Windows notifications are turned off."""
    if sys.platform != "win32":
        return False
    b64 = lambda text: base64.b64encode(text.encode("utf-8")).decode("ascii")
    script = _POPUP.replace("__TITLE__", b64(title)).replace("__BODY__", b64(body))
    encoded = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    try:
        process = subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except OSError as exc:
        log.error("popup failed: %s", exc)
        return False
    try:
        # Still running means the window is up; an early non-zero exit means it never appeared.
        return process.wait(timeout=3) == 0
    except subprocess.TimeoutExpired:
        return True


def notify_user(title: str, body: str) -> bool:
    return show_toast(title, body) or show_popup(title, body)


def toasts_enabled() -> bool:
    """Reads the Windows notification switches without changing them."""
    if sys.platform != "win32":
        return False
    import winreg

    for path, name in (
        (r"Software\Microsoft\Windows\CurrentVersion\PushNotifications", "ToastEnabled"),
        (rf"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\{APP_ID}", "Enabled"),
    ):
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as key:
                if winreg.QueryValueEx(key, name)[0] == 0:
                    return False
        except OSError:
            pass  # value absent means the default, which is enabled
    return True
