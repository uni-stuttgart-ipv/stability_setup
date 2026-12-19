# models.py

from datetime import datetime
from enum import Enum
from typing import Any

from sqlalchemy import (
    Boolean,
    String,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Integer,
    Text
)
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.database import Base
from app.timeutils import utc_now_naive


class ExperimentStatus(str, Enum):
    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"
    INACTIVE = "INACTIVE"
    STOPPING = "STOPPING"
    STOPPED = "STOPPED"
    COMPLETING = "COMPLETING"
    COMPLETED = "COMPLETED"


class Procedure(Base):
    """A reusable template defining the solar simulator's illumination steps
    (blocks/actions), independent of any device. Experiments are instances of a
    procedure: each one keeps a frozen copy (Experiment.procedure_json) of the
    procedure's blocks as they were at the moment the experiment was created, so
    later edits to the procedure never retroactively change an existing experiment."""

    __tablename__ = "procedures"

    procedure_id: Mapped[str] = mapped_column(
        String,
        primary_key=True
    )

    name: Mapped[str] = mapped_column(
        String,
        nullable=False
    )

    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True
    )

    procedure_json: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utc_now_naive
    )


class Experiment(Base):

    __tablename__ = "experiments"

    experiment_id: Mapped[str] = mapped_column(
        String,
        primary_key=True
    )

    experiment_json: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False
    )

    procedure_id: Mapped[str] = mapped_column(
        ForeignKey("procedures.procedure_id"),
        nullable=False,
        index=True
    )

    # Frozen copy of the referenced procedure's blocks at creation time -- not a
    # live reference, so editing the procedure later never changes this experiment.
    procedure_json: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False
    )

    status: Mapped[ExperimentStatus] = mapped_column(
        SAEnum(ExperimentStatus, validate_strings=True, create_constraint=True),
        default=ExperimentStatus.INACTIVE,
        nullable=False
    )

    # Set when the scheduler auto-pauses this experiment after an event exhausts its
    # retries, so the UI can show "wait for admin" instead of a generic paused state.
    # Distinct from status=PAUSED alone, which also covers an ordinary user-initiated pause.
    needs_admin: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False
    )

    failure_reason: Mapped[str | None] = mapped_column(
        Text,
        nullable=True
    )

    # Total wall-clock time this experiment has spent PAUSED so far, across every
    # pause/resume cycle. Added to each pending event's original scheduled_at (and to
    # end_time) on resume, so the remaining schedule shifts forward by exactly the
    # paused interval instead of staying pinned to its original (now-stale) times.
    paused_seconds: Mapped[float] = mapped_column(
        Float,
        default=0,
        nullable=False
    )

    # Set when this experiment enters PAUSED, cleared on resume. Lets /activate
    # compute how long this particular pause lasted (utc_now_naive() - paused_at).
    paused_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        nullable=True
    )

    # Mirrors experiment_json["end_time"] at creation, but -- unlike that frozen JSON
    # field -- shifts forward by paused_seconds on every resume, so register_completion
    # always schedules the shutdown job against the real, pause-adjusted end time.
    effective_end_time: Mapped[datetime] = mapped_column(
        DateTime,
        nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utc_now_naive
    )


class ScheduleEvent(Base):

    __tablename__ = "schedule_events"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        autoincrement=True
    )

    experiment_id: Mapped[str] = mapped_column(
        ForeignKey("experiments.experiment_id"),
        nullable=False,
        index=True
    )

    device_id: Mapped[str] = mapped_column(
        String,
        nullable=False
    )

    scheduled_at: Mapped[datetime] = mapped_column(
        DateTime,
        nullable=False,
        index=True
    )

    # Starts out equal to scheduled_at. scheduled_at stays immutable (the procedure's
    # as-designed timeline); this is what the live scheduler actually fires against,
    # and it shifts forward on resume by however long the experiment was paused.
    effective_scheduled_at: Mapped[datetime] = mapped_column(
        DateTime,
        nullable=False,
        index=True
    )

    action: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False
    )

    status: Mapped[str] = mapped_column(
        String,
        default="PENDING",
        nullable=False
    )

    attempt_count: Mapped[int] = mapped_column(
        Integer,
        default=0
    )

    executed_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        nullable=True
    )

    error_message: Mapped[str | None] = mapped_column(
        Text,
        nullable=True
    )


class EventLog(Base):
    """Append-only audit trail of experiment/event lifecycle transitions (created,
    activated, paused, resumed, an action executing/failing, completed...). Purely
    for history/debugging/display -- nothing in the scheduler reads from this to
    decide when anything fires; that's driven entirely by Experiment.paused_seconds /
    ScheduleEvent.effective_scheduled_at. Rows are never updated or deleted."""

    __tablename__ = "event_log"

    # Autoincrement already gives a strictly increasing global sequence across every
    # experiment (like a WAL) -- no separate LSN counter needed.
    log_id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        autoincrement=True
    )

    experiment_id: Mapped[str] = mapped_column(
        ForeignKey("experiments.experiment_id"),
        nullable=False,
        index=True
    )

    # Set for an entry about one specific action (e.g. EVENT_EXECUTED); null for an
    # experiment-level transition (e.g. EXPERIMENT_PAUSED) that isn't about any single event.
    event_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedule_events.id"),
        nullable=True,
        index=True
    )

    event_type: Mapped[str] = mapped_column(
        String,
        nullable=False
    )

    recorded_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utc_now_naive,
        nullable=False
    )

    # Freeform context for this entry. Shape is a convention per event_type, not a
    # DB-enforced schema -- see the append_log() call sites for what each type stores.
    details: Mapped[dict[str, Any] | None] = mapped_column(
        JSON,
        nullable=True
    )