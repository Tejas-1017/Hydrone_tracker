# Troubleshooting

Logs are in `%APPDATA%\CALLY\logs` (`cally.log`, and `fallback.log` for closed-app reminders).

| Problem | What to check |
|---|---|
| "Microphone unavailable" | Windows Settings â†’ Privacy & security â†’ Microphone: allow microphone access **and** "Let desktop apps access your microphone". Check the input device in Buddy's settings. |
| "Hey Buddy" does nothing | Status at the top must read *Listening for "Hey Buddy"*. Check mic and wake word are on and the speech models are installed. Speak at normal volume, close to the mic. |
| Wakes by accident | "Buddy" is a common word, so it can wake on a sentence that starts with it. Turn off **Wake on the name alone** in Settings, say "Hey Buddy", or turn the wake word off and use the button if this bothers you. |
| Words recognised wrongly | Turn on **Review what I said before running it**. Try `medium.en` (slower). Names already in your calendar are recognised better. |
| It stops listening mid-sentence | Raise the silence timeout in Settings. |
| "I can't reach the language model" | Run `ollama list`. If the model is missing: `ollama pull llama3.2:3b`. The first request after a start can take a while as the model loads. |
| `mkl_malloc: failed to allocate memory` | The PC is low on RAM. Close heavy programs or choose `base.en`. |
| Reminders show as pop-up windows | Windows notifications are off: Settings â†’ System â†’ Notifications. |
| No spoken reminder | Speech needs Buddy running and **Speak responses** on. Closed-app reminders are silent apart from the notification sound. |
| Missed reminders after sleep | Expected: the PC cannot remind you while asleep. They appear on the dashboard. |
| "Buddy service keeps stopping" | Something else may be using port 8765. Set `CALLY_PORT` as a Windows environment variable. |
| Database damaged | On start, Buddy moves a damaged file aside and restores the newest backup. To restore by hand: quit Buddy, copy a file from `backups\` over `cally.db`, delete `cally.db-wal` and `cally.db-shm`. |
| GPU recognition fails | Buddy falls back to the CPU. GPU use needs NVIDIA's cuBLAS and cuDNN libraries, which are not bundled. |
| PyInstaller or antivirus blocks the exe | Unsigned executables are sometimes quarantined. Add an exception for the install folder. |

## Buddy does not hear me, or voice fails with a memory error

- Set the microphone's input volume to 100 in Windows. Buddy boosts quiet input, but not without limit.
- Quit Buddy and run `.ackend\.venv\Scripts\python.exe .\scripts\mic_test.py` to see what the microphone delivers.
- `failed to allocate memory`: the PC is short of memory. Close other programs. Ollama's model alone needs about 3.5 GB. Buddy switches to a smaller speech model when the usual one does not fit.
