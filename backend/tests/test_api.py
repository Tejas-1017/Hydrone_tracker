"""The REST calls behind every manual dashboard operation."""

import pytest
from fastapi.testclient import TestClient

from cally.app import create_app

AUTH = {"Authorization": "Bearer secret"}
BODY = {"title": "Planning", "date": "2026-03-11", "start_time": "15:00", "reminders": [1440, 10],
        "participants": ["Asha"], "description": "Roadmap", "location": "Room 1",
        "meeting_link": "https://example.com/x"}


@pytest.fixture
def client(db):
    app = create_app(db, token="secret", background=False, audio=False)
    with TestClient(app) as c:
        yield c


def test_requires_token_and_local_host(client):
    assert client.get("/api/events").status_code == 401
    assert client.get("/api/events", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get("/api/events", headers={**AUTH, "host": "evil.example"}).status_code == 403
    assert client.get("/api/health").status_code == 200


def test_manual_crud_and_reminders(client):
    created = client.post("/api/events", json=BODY, headers=AUTH)
    assert created.status_code == 201
    event_id = created.json()["id"]
    assert created.json()["end_time"] == "16:00"
    assert client.post("/api/events", json=BODY, headers=AUTH).status_code == 409
    assert len(client.get("/api/reminders", headers=AUTH).json()) == 2

    moved = client.patch(f"/api/events/{event_id}", json={"date": "2026-03-12", "start_time": "11:00"}, headers=AUTH)
    assert moved.json()["reminders"][0]["remind_at"].startswith("2026-03-11T11:00")
    found = client.get("/api/events?q=roadmap&start=2026-03-12&end=2026-03-12", headers=AUTH).json()
    assert [e["id"] for e in found] == [event_id]

    assert client.delete(f"/api/events/{event_id}", headers=AUTH).status_code == 200
    assert client.get(f"/api/events/{event_id}", headers=AUTH).status_code == 404
    assert client.get("/api/reminders", headers=AUTH).json() == []


@pytest.mark.parametrize("patch", [
    {"title": "   "}, {"date": "2026-13-01"}, {"meeting_link": "javascript:alert(1)"},
    {"reminders": [-5]}, {"unexpected": 1},
])
def test_validation(client, patch):
    assert client.post("/api/events", json={**BODY, **patch}, headers=AUTH).status_code == 422


def test_settings_and_history(client):
    updated = client.patch("/api/settings", json={"timezone": "Europe/London", "default_event_duration": 30,
                                                  "user_name": "Sam"}, headers=AUTH).json()
    assert (updated["timezone"], updated["default_event_duration"], updated["user_name"]) == ("Europe/London", 30, "Sam")
    assert client.patch("/api/settings", json={"timezone": "Mars/Base"}, headers=AUTH).status_code == 422
    assert client.delete("/api/conversations", headers=AUTH).status_code == 200


def test_websocket_needs_token(client):
    with client.websocket_connect("/ws", subprotocols=["cally", "secret"]) as ws:
        assert ws.receive_json()["type"] == "voice_state"
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws", subprotocols=["cally", "wrong"]) as ws:
            ws.receive_json()


@pytest.mark.parametrize("path,counts", [("/ws", True), ("/ws?view=overlay", False)])
def test_hidden_overlay_does_not_count_as_a_delivered_reminder(client, monkeypatch, path, counts):
    from cally import app as module
    from cally.services.scheduler import Notice

    monkeypatch.setattr(module, "notify_user", lambda *a: False)
    with client.websocket_connect(path, subprotocols=["cally", "secret"]) as ws:
        ws.receive_json()
        notice = Notice(reminder_id=1, event_id=1, title="t", body="b", speech="s", missed=False)
        assert client.app.state.services.deliver(notice) is counts
