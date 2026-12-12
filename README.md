# Buddy

A voice-first personal calendar assistant for Windows. Speech, language understanding and your calendar stay on your PC.

## Requirements

- Windows 11
- Python 3.11, Node.js 20 or newer
- [Ollama](https://ollama.com/download) with `llama3.2:3b` (about 2 GB)
- About 1 GB for speech models, plus a few GB for the build
- No API keys and no paid services

## Install and run

```powershell
Set-ExecutionPolicy -Scope Process Bypass   # if scripts are blocked
.\scripts\setup.ps1                         # once: dependencies, database, models
.\scripts\dev.ps1                           # start Buddy
```

`.\scripts\dev.ps1 -Hot` gives hot reload. `.\scripts\test.ps1` runs all tests.

## Build the installer

```powershell
.\scripts\build.ps1                         # creates release\Buddy Setup 1.0.0.exe
```

The installer includes the Python service, so the target PC needs neither Python nor Node. It still needs Ollama and the model. Download the speech models from **Settings → Speech models** on first run. The installer is not code signed, so Windows SmartScreen will warn: choose **More info → Run anyway**.

## Using Buddy

Closing the window keeps Buddy in the system tray. Say **"Hey Buddy"**, **"Buddy"**, **"Hi Buddy"**, **"Buddy dude"** and the like, wait for the chime or carry straight on, and speak. You can also press the microphone button or type.

While Buddy is in the tray or behind other windows, a small bar at the bottom of the screen shows **Listening**, **Thinking**, what it heard and its answer, without taking keyboard focus.

"Hey", "Hi" or "Okay" plus the name wakes at once. Other forms are checked against the full transcript first, so the bar appears after you pause. In **Settings** you can add your own wake phrases or turn off waking on the name alone.

| You say | Buddy does |
|---|---|
| "Schedule a meeting with Rahul tomorrow at 3 PM" | asks what it is about and whether to remind you, then saves |
| "Move my Rahul meeting to 5 PM" | asks you to confirm, then reschedules |
| "What meetings do I have tomorrow?" | lists them |
| "Change the reminder for my project meeting to 30 minutes before" | updates the reminder |
| "Cancel my meeting with Rahul" | asks you to confirm, then deletes |
| "Rename the design review to sprint planning" | edits it |
| "never mind" | drops the current question |

If several events match, Buddy lists them and asks which. If an hour could be AM or PM, it asks.

Everything can also be done by hand: click a date or time slot to create, drag or resize to reschedule, click an event to edit or delete.

## Reminders: when they fire

| Buddy state | What you get |
|---|---|
| Window open or in the tray | notification, sound and spoken reminder |
| Quit, with **Settings → Remind me even when Buddy is closed** on | notification only, checked once a minute |
| Quit, with that switch off | shown as missed the next time you start Buddy |
| PC asleep, off, or signed out | delivered as missed when you are back |

If Windows notifications are turned off, Buddy opens a small pop-up window instead.

The wake word works only while Buddy is running (window or tray), never after you quit it.

## Language models

The default is Ollama on this PC. To use another local model, run `ollama pull <name>` and set it in **Settings → Language model**.

For a cloud model, choose **OpenAI-compatible cloud API**, set the base URL and model, and put `CALLY_LLM_API_KEY=...` in `%APPDATA%\CALLY\.env`. Your requests are then sent to that provider.

## Privacy and security

- Audio is processed in memory and never written to disk.
- **Mic off** releases the microphone entirely.
- The service listens only on `127.0.0.1`, needs a random per-launch token, and rejects other host names.
- Conversation text is stored locally; delete it in Settings.
- The calendar database is not encrypted. Anyone using your Windows account can read it.

Data lives in `%APPDATA%\CALLY`: `cally.db`, daily `backups\` (last 7), `logs\`, `models\`.

## How it is built

```
Electron shell (tray, window, autostart)
   └─ starts → Python service (FastAPI on 127.0.0.1)
                 ├─ microphone → Vosk wake word → faster-whisper → assistant → Piper speech
                 ├─ assistant: Ollama decides intent; plain code resolves dates and times
                 ├─ reminder scheduler → Windows notification
                 └─ SQLite (SQLAlchemy + Alembic)
React + TypeScript + shadcn/ui + FullCalendar (served by the service)
```

Choices that differ from the obvious ones:

- **Audio is handled in Python, not the browser window**, so the wake word works while the window is hidden.
- **Vosk instead of openWakeWord**: there is no ready-made "Hey Buddy" model for openWakeWord. Vosk listens for the a few sound-alikes ("buddy", "body"); anything unclear is confirmed against the full transcript before Buddy wakes.
- **The language model never does date arithmetic.** It picks the intent and the names; `nlu/temporal.py` computes dates, and anything the model returns that you did not say is discarded.
- **Whisper runs on the CPU** to leave the 4 GB GPU to the language model.
- **Times are stored in UTC** as `start_at`/`end_at`; the API presents date and time in your timezone.

A future Android app can reuse the REST API's data model; it would need its own sync and authentication, which do not exist yet.

```
backend/   cally/ (app, nlu, voice, services), migrations/, tests/
frontend/  src/ (pages, components, components/ui)
desktop/   main.js, preload.js, installer config
scripts/   setup, dev, test, build, startup
```

The shadcn MCP server is registered in `.mcp.json` for editing the UI with an AI assistant.

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md) and [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).
