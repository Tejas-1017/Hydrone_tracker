"""FastAPI application: REST + WebSocket, bound to localhost and token protected."""

from __future__ import annotations

import asyncio
import logging
import secrets
import threading
from contextlib import asynccontextmanager
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete, select

from . import __version__, clock, config
from .db import Database, get_settings
from .models import Conversation, Reminder, Setting, User
from .nlu.assistant import Assistant
from .nlu.llm import LLM, start_ollama_if_needed
from .schemas import EventCreate, EventUpdate, MessageIn, SettingsUpdate
from .services import events as events_service
from .services import fallback
from .services.notify import notify_user, toasts_enabled
from .services.scheduler import Notice, ReminderScheduler
from .voice import assets
from .voice.pipeline import VoiceService, chime
from .voice.tts import Speaker, Synthesizer

log = logging.getLogger("cally.app")

LOCAL_HOSTS = {"127.0.0.1", "localhost", "testserver"}
SETTING_FIELDS = [c.name for c in Setting.__table__.columns if c.name != "id"]


class Hub:
    """Fan-out of events from worker threads to connected WebSockets."""

    def __init__(self):
        self.loop: asyncio.AbstractEventLoop | None = None
        self.clients: set[asyncio.Queue] = set()
        self.passive: set[asyncio.Queue] = set()  # connected, but never shows reminders

    def emit(self, message: dict) -> None:
        loop = self.loop
        if loop is None or loop.is_closed():
            return
        loop.call_soon_threadsafe(self._push, message)

    def _push(self, message: dict) -> None:
        for client in self.clients:
            if client.qsize() < 500:
                client.put_nowait(message)


class Services:
    def __init__(self, db: Database, *, audio: bool, llm_factory=None):
        self.db = db
        self.audio = audio
        self.hub = Hub()
        self.assistant = Assistant(db, llm_factory=llm_factory, on_change=self.changed)
        self._synth: Synthesizer | None = None
        self._synth_name = ""
        self.speaker = Speaker(self._load_voice, on_state=lambda _s: self.voice.publish_state())
        self.voice = VoiceService(db, self.assistant, self.speaker, self.hub.emit)
        self.scheduler = ReminderScheduler(db, self.deliver, on_change=self.changed)
        self.model_status = ""

    def _load_voice(self):
        with self.db.session() as s:
            st = get_settings(s)
            name, speed, volume = st.voice_name, st.speech_speed, st.speech_volume
        if self._synth is None or name != self._synth_name:
            self._synth, self._synth_name = Synthesizer(assets.voice_path(name)), name
        return self._synth, speed, volume

    def changed(self) -> None:
        self.hub.emit({"type": "data_changed"})

    def deliver(self, notice: Notice) -> bool:
        shown = notify_user(notice.title, notice.body)
        self.hub.emit({"type": "reminder", "title": notice.title, "body": notice.body,
                       "event_id": notice.event_id, "missed": notice.missed})
        # An open window that received the event is a second, visible delivery channel.
        delivered = shown or bool(self.hub.clients - self.hub.passive)
        if delivered and self.audio and self.voice.config["voice_enabled"]:
            def announce():
                chime("reminder")
                self.speaker.say(notice.speech)
            if self.voice.state in {"idle", "speaking"}:
                announce()
            else:
                threading.Timer(8, announce).start()
        return delivered

    def llm(self) -> LLM:
        with self.db.session() as s:
            st = get_settings(s)
            return LLM(st.llm_provider, st.llm_base_url, st.llm_model)

    def download_models(self) -> None:
        if self.model_status and not self.model_status.startswith(("Failed", "Speech models are ready")):
            return
        self.model_status = "Starting download"

        def progress(message: str):
            self.model_status = message
            self.hub.emit({"type": "notice", "message": message})

        def run():
            with self.db.session() as s:
                st = get_settings(s)
                voice, stt = st.voice_name, st.stt_model
            try:
                assets.ensure(voice, stt, progress)
                self.voice.reload()
            except Exception as exc:
                log.exception("model download failed")
                progress(f"Failed to download models: {exc}")

        threading.Thread(target=run, daemon=True).start()

    def start_background(self) -> None:
        self.scheduler.start()
        if self.audio:
            self.voice.start()

        def prepare():
            try:
                llm = self.llm()
                if llm.provider == "ollama":
                    start_ollama_if_needed(llm.base_url)
                if llm.health()["ok"]:
                    llm.warm_up()
                if self.audio and assets.status(*self._model_choice())["stt"]:
                    self.voice._stt().load()
            except Exception:
                log.exception("warm-up failed")

        threading.Thread(target=prepare, daemon=True).start()

    def _model_choice(self) -> tuple[str, str]:
        with self.db.session() as s:
            st = get_settings(s)
            return st.voice_name, st.stt_model

    def stop(self) -> None:
        self.scheduler.stop()
        self.voice.stop()
        self.db.engine.dispose()


def create_app(db: Database | None = None, *, token: str | None = None, background: bool = True,
               audio: bool = True, llm_factory=None) -> FastAPI:
    db = db or Database()
    if not db.check_integrity():
        broken = db.path.with_suffix(f".corrupt-{clock.now_utc():%Y%m%d%H%M%S}.db")
        db.path.replace(broken)
        backups = sorted((db.path.parent / "backups").glob("cally-*.db"))
        if backups:
            db.path.write_bytes(backups[-1].read_bytes())
        log.error("database was damaged; moved to %s and restored %s", broken, backups[-1] if backups else "nothing")
    db.migrate()
    token = token or config.api_token()
    services = Services(db, audio=audio, llm_factory=llm_factory)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        services.hub.loop = asyncio.get_running_loop()
        if background:
            services.start_background()
        yield
        if background:
            services.stop()

    app = FastAPI(title="Buddy", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.services = services

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        # Rejects DNS-rebinding: a hostile site cannot use its own hostname to reach us.
        if request.url.hostname not in LOCAL_HOSTS:
            return JSONResponse({"detail": "forbidden host"}, status_code=403)
        return await call_next(request)

    def authorise(authorization: str = Header("")):
        if not secrets.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
            raise HTTPException(401, "missing or invalid token")

    api = APIRouter(prefix="/api", dependencies=[Depends(authorise)])

    def timezone_name(s) -> str:
        return get_settings(s).timezone

    def poke():
        services.scheduler.poke()
        services.changed()

    # ---------------------------------------------------------------- events
    @api.get("/events")
    def list_events(start: date | None = None, end: date | None = None,
                    status: str | None = Query(None, pattern="^(scheduled|completed|cancelled)$"),
                    q: str | None = Query(None, max_length=200), participant: str | None = Query(None, max_length=100)):
        with db.session() as s:
            tz = timezone_name(s)
            zone = ZoneInfo(tz)
            found = events_service.list_events(
                s,
                start=datetime.combine(start, time.min, zone) if start else None,
                end=datetime.combine(end + timedelta(days=1), time.min, zone) if end else None,
                status=status, q=q, participant=participant)
            return [events_service.serialize(e, tz) for e in found]

    @api.post("/events", status_code=201)
    def create_event(data: EventCreate):
        try:
            with db.session() as s:
                ev, skipped, created = events_service.create_event(s, data)
                result = events_service.serialize(ev, timezone_name(s))
        except events_service.DuplicateEvent as exc:
            raise HTTPException(409, str(exc)) from exc
        poke()
        return {**result, "skipped_reminders": skipped, "created": created}

    @api.get("/events/{event_id}")
    def get_event(event_id: int):
        with db.session() as s:
            return events_service.serialize(events_service.get_event(s, event_id), timezone_name(s))

    @api.patch("/events/{event_id}")
    def update_event(event_id: int, data: EventUpdate):
        with db.session() as s:
            ev, skipped = events_service.update_event(s, event_id, data)
            result = events_service.serialize(ev, timezone_name(s))
        poke()
        return {**result, "skipped_reminders": skipped}

    @api.delete("/events/{event_id}")
    def delete_event(event_id: int):
        with db.session() as s:
            events_service.delete_event(s, event_id)
        poke()
        return {"deleted": event_id}

    # ------------------------------------------------------------- reminders
    @api.get("/reminders")
    def reminders(scope: str = Query("upcoming", pattern="^(upcoming|history|missed)$")):
        with db.session() as s:
            tz = timezone_name(s)
            stmt = select(Reminder)
            if scope == "upcoming":
                stmt = stmt.where(Reminder.status.in_(["pending", "delivering"])).order_by(Reminder.remind_at)
            elif scope == "missed":
                stmt = stmt.where(Reminder.status == "missed", Reminder.acknowledged.is_(False)).order_by(Reminder.remind_at.desc())
            else:
                stmt = stmt.where(Reminder.status.in_(["delivered", "missed"])).order_by(Reminder.remind_at.desc()).limit(100)
            return [{**events_service.serialize_reminder(r, tz), "event": events_service.serialize(r.event, tz)}
                    for r in s.scalars(stmt).unique()]

    @api.post("/reminders/{reminder_id}/acknowledge")
    def acknowledge(reminder_id: int):
        with db.session() as s:
            reminder = s.get(Reminder, reminder_id)
            if reminder is None:
                raise HTTPException(404, "reminder not found")
            reminder.acknowledged = True
        services.changed()
        return {"ok": True}

    # -------------------------------------------------------------- settings
    def settings_payload() -> dict:
        with db.session() as s:
            st = get_settings(s)
            payload = {name: getattr(st, name) for name in SETTING_FIELDS}
            payload["user_name"] = s.get(User, 1).name
        return payload

    @api.get("/settings")
    def read_settings():
        return settings_payload()

    @api.patch("/settings")
    def write_settings(data: SettingsUpdate):
        changes = data.model_dump(exclude_unset=True, exclude_none=True)
        with db.session() as s:
            st, user = get_settings(s), s.get(User, 1)
            if "user_name" in changes:
                user.name = changes.pop("user_name").strip()
            for key, value in changes.items():
                setattr(st, key, value)
            user.timezone = st.timezone
        services.voice.reload()
        services.changed()
        return settings_payload()

    # ------------------------------------------------------------- assistant
    @api.post("/assistant/message")
    def message(data: MessageIn):
        reply = services.assistant.handle(data.text, data.session_id, data.input_method)
        if data.speak and services.audio:
            services.voice.session_id = data.session_id
            services.voice.speak_response(reply.text, reply.expects_reply)
        return reply.as_dict()

    @api.post("/assistant/reset")
    def reset(session_id: str = "ui"):
        services.assistant.reset(session_id)
        return {"ok": True}

    @api.get("/conversations")
    def conversations(limit: int = Query(100, ge=1, le=500)):
        with db.session() as s:
            tz = ZoneInfo(timezone_name(s))
            rows = s.scalars(select(Conversation).order_by(Conversation.id.desc()).limit(limit))
            return [{"id": c.id, "session_id": c.session_id, "user_message": c.user_message,
                     "assistant_response": c.assistant_response, "input_method": c.input_method,
                     "timestamp": c.timestamp.astimezone(tz).isoformat()} for c in rows][::-1]

    @api.delete("/conversations")
    def clear_conversations():
        with db.session() as s:
            s.execute(delete(Conversation))
        services.assistant.sessions.clear()
        return {"ok": True}

    # ----------------------------------------------------------------- voice
    @api.post("/voice/listen")
    def listen():
        if not services.audio:
            raise HTTPException(503, "audio is disabled")
        services.voice.session_id = "voice"
        services.voice.listen()
        return services.voice.snapshot()

    @api.post("/voice/cancel")
    def cancel():
        services.voice.cancel()
        return services.voice.snapshot()

    @api.post("/voice/stop-speaking")
    def stop_speaking():
        services.speaker.stop()
        return {"ok": True}

    @api.post("/voice/test")
    def test_voice():
        services.speaker.say("Hi, I'm Buddy. This is how I sound.")
        return {"ok": True}

    @api.get("/voice/devices")
    def devices():
        try:
            import sounddevice as sd

            default_api = sd.default.hostapi
            return [d["name"] for d in sd.query_devices()
                    if d["max_input_channels"] > 0 and d["hostapi"] == default_api]
        except Exception as exc:
            log.warning("cannot list audio devices: %s", exc)
            return []

    # ---------------------------------------------------------------- system
    @api.get("/system/status")
    def system_status():
        voice_name, stt = services._model_choice()
        return {
            "version": __version__,
            "notifications": toasts_enabled(),
            "llm": services.llm().health(),
            "models": assets.status(voice_name, stt),
            "model_status": services.model_status,
            "voices": assets.VOICES,
            "voice": services.voice.snapshot(),
            "data_dir": str(config.data_dir()),
        }

    @api.post("/system/models")
    def download_models():
        services.download_models()
        return {"ok": True}

    @api.post("/system/backup")
    def backup():
        return {"path": str(db.backup(keep=20, force=True))}

    @api.get("/system/fallback")
    def fallback_status():
        return {"installed": fallback.task_installed()}

    @api.post("/system/fallback")
    def set_fallback(enabled: bool):
        try:
            fallback.install_task() if enabled else fallback.remove_task()
        except RuntimeError as exc:
            raise HTTPException(500, str(exc)) from exc
        return {"installed": fallback.task_installed()}

    app.include_router(api)

    @app.exception_handler(events_service.NotFound)
    async def not_found(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "version": __version__}

    @app.websocket("/ws")
    async def websocket(ws: WebSocket):
        # The token travels as a subprotocol so it never appears in URLs or logs.
        offered = [p.strip() for p in ws.headers.get("sec-websocket-protocol", "").split(",")]
        host = (ws.url.hostname or "")
        if host not in LOCAL_HOSTS or len(offered) != 2 or offered[0] != "cally" or not secrets.compare_digest(offered[1].encode(), token.encode()):
            await ws.close(code=4401)
            return
        await ws.accept(subprotocol="cally")
        outbox: asyncio.Queue = asyncio.Queue()
        services.hub.clients.add(outbox)
        if ws.query_params.get("view") == "overlay":
            services.hub.passive.add(outbox)
        outbox.put_nowait(services.voice.snapshot())

        async def sender():
            while True:
                await ws.send_json(await outbox.get())

        task = asyncio.create_task(sender())
        try:
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            task.cancel()
            services.hub.clients.discard(outbox)
            services.hub.passive.discard(outbox)

    ui = config.resource_dir() / "ui"
    if not ui.is_dir():
        ui = config.resource_dir().parent / "frontend" / "dist"
    if ui.is_dir():
        app.mount("/", StaticFiles(directory=ui, html=True), name="ui")

    return app
