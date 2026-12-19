# event_log.py
#
# Writes to the append-only EventLog audit trail. Purely descriptive -- nothing in
# the scheduler reads from this table, so a missing or delayed log write can never
# affect whether/when an experiment actually runs.

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import EventLog


def append_log(
    db: AsyncSession,
    experiment_id: str,
    event_type: str,
    *,
    event_id: int | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """Stage one audit row. Caller is responsible for committing -- call this right
    before the same db.commit() that applies the state change it's describing, so
    the log entry lands in the same transaction."""
    db.add(EventLog(
        experiment_id=experiment_id,
        event_id=event_id,
        event_type=event_type,
        details=details,
    ))
