"""initial schema"""

from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("preferences", sa.JSON, nullable=False),
    )
    op.create_table(
        "events",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("start_at", sa.DateTime, nullable=False),
        sa.Column("end_at", sa.DateTime, nullable=False),
        sa.Column("participants", sa.JSON, nullable=False),
        sa.Column("location", sa.String(300), nullable=False),
        sa.Column("meeting_link", sa.String(500), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("client_key", sa.String(80), nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
    )
    op.create_index("ix_events_start_at", "events", ["start_at"])
    op.create_index("ix_events_status", "events", ["status"])
    op.create_table(
        "reminders",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("event_id", sa.Integer, sa.ForeignKey("events.id", ondelete="CASCADE"), nullable=False),
        sa.Column("offset_minutes", sa.Integer, nullable=False),
        sa.Column("remind_at", sa.DateTime, nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("claimed_at", sa.DateTime, nullable=True),
        sa.Column("delivered_at", sa.DateTime, nullable=True),
        sa.Column("attempts", sa.Integer, nullable=False),
        sa.Column("acknowledged", sa.Boolean, nullable=False),
        sa.UniqueConstraint("event_id", "offset_minutes", name="uq_reminder_event_offset"),
    )
    op.create_index("ix_reminders_due", "reminders", ["status", "remind_at"])
    op.create_table(
        "conversations",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("session_id", sa.String(64), nullable=False),
        sa.Column("user_message", sa.Text, nullable=False),
        sa.Column("assistant_response", sa.Text, nullable=False),
        sa.Column("timestamp", sa.DateTime, nullable=False),
        sa.Column("input_method", sa.String(10), nullable=False),
    )
    op.create_index("ix_conversations_session_id", "conversations", ["session_id"])
    op.create_index("ix_conversations_timestamp", "conversations", ["timestamp"])
    op.create_table(
        "settings",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("wake_word_enabled", sa.Boolean, nullable=False),
        sa.Column("microphone_enabled", sa.Boolean, nullable=False),
        sa.Column("voice_enabled", sa.Boolean, nullable=False),
        sa.Column("review_transcript", sa.Boolean, nullable=False),
        sa.Column("speech_speed", sa.Float, nullable=False),
        sa.Column("speech_volume", sa.Float, nullable=False),
        sa.Column("voice_name", sa.String(80), nullable=False),
        sa.Column("input_device", sa.String(200), nullable=False),
        sa.Column("silence_timeout", sa.Float, nullable=False),
        sa.Column("default_reminder", sa.Integer, nullable=False),
        sa.Column("default_event_duration", sa.Integer, nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("theme", sa.String(10), nullable=False),
        sa.Column("llm_provider", sa.String(30), nullable=False),
        sa.Column("llm_base_url", sa.String(300), nullable=False),
        sa.Column("llm_model", sa.String(100), nullable=False),
        sa.Column("stt_model", sa.String(40), nullable=False),
        sa.Column("stt_device", sa.String(10), nullable=False),
    )


def downgrade() -> None:
    for table in ("settings", "conversations", "reminders", "events", "users"):
        op.drop_table(table)
