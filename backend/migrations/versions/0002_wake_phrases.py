"""configurable wake phrases"""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"


def upgrade() -> None:
    op.add_column("settings", sa.Column("wake_on_name", sa.Boolean, nullable=False, server_default=sa.true()))
    op.add_column("settings", sa.Column("wake_phrases", sa.String(300), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("wake_phrases")
        batch.drop_column("wake_on_name")
