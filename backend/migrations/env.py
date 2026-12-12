from alembic import context
from sqlalchemy import create_engine

from cally import config as cally_config
from cally.models import Base

target_metadata = Base.metadata


def run(connection):
    context.configure(connection=connection, target_metadata=target_metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


connection = context.config.attributes.get("connection")
if connection is not None:
    run(connection)
else:  # `alembic` command line
    engine = create_engine(f"sqlite:///{(cally_config.data_dir() / 'cally.db').as_posix()}")
    with engine.connect() as conn:
        run(conn)
        conn.commit()
