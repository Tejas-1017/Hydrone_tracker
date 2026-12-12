"""Command line entry point.

python -m cally                 run the assistant service
python -m cally --fallback      deliver due reminders if the app is closed
python -m cally --setup         create the database and download speech models
"""

from __future__ import annotations

import argparse
import logging
import multiprocessing
import os
import sys
import threading

from cally import config


def _exit_with_parent(server) -> None:
    """Electron holds our stdin open; EOF means it is gone, so shut down cleanly."""
    try:
        while sys.stdin.read(1024):
            pass
    except (OSError, ValueError):
        pass
    server.should_exit = True


def main() -> int:
    multiprocessing.freeze_support()
    parser = argparse.ArgumentParser(prog="cally")
    parser.add_argument("--port", type=int, default=int(os.environ.get("CALLY_PORT", config.DEFAULT_PORT)))
    parser.add_argument("--no-audio", action="store_true", help="disable microphone and speech")
    parser.add_argument("--fallback", action="store_true")
    parser.add_argument("--setup", action="store_true")
    parser.add_argument("--remove-task", action="store_true")
    parser.add_argument("--managed", action="store_true", help="exit when stdin closes")
    args = parser.parse_args()

    config.load_env()
    config.setup_logging("fallback" if args.fallback else "cally")

    if args.fallback:
        from cally.services import fallback

        fallback.run_once()
        return 0
    if args.remove_task:
        from cally.services import fallback

        fallback.remove_task()
        return 0
    if args.setup:
        from cally.db import Database, get_settings
        from cally.voice import assets

        db = Database()
        db.migrate()
        with db.session() as s:
            st = get_settings(s)
            voice, stt = st.voice_name, st.stt_model
        assets.ensure(voice, stt, lambda m: print(m, flush=True))
        print(f"Database ready at {db.path}")
        return 0

    import uvicorn

    from cally.app import create_app

    app = create_app(audio=not args.no_audio)
    server = uvicorn.Server(uvicorn.Config(
        app, host=config.HOST, port=args.port, log_config=None, access_log=False,
        timeout_graceful_shutdown=5))
    if args.managed and sys.stdin is not None:
        threading.Thread(target=_exit_with_parent, args=(server,), daemon=True).start()
    server.run()
    # Scheduler, microphone and database are already closed by the app's shutdown handler.
    # Exit here: unloading the native speech libraries can intermittently corrupt the heap.
    logging.shutdown()
    os._exit(0 if server.started else 1)


if __name__ == "__main__":
    sys.exit(main())
