from datetime import datetime, timedelta
from pydantic import BaseModel, field_validator
from typing import Any, Optional

from app.models import ExperimentStatus
from app.timeutils import to_utc_naive, utc_now_naive, validate_naive_local

# How much clock/network skew to tolerate between the moment "Run Now" captures the
# current time client-side and the moment this request is validated server-side.
# Anything older than this is treated as a genuinely stale "Run At" pick, not latency.
START_TIME_GRACE = timedelta(seconds=60)


class Item(BaseModel):
    id: int
    name: str
    description: Optional[str] = None

class Registration(BaseModel):
    device_id: str
    ip: str

class SetRequest(BaseModel):
    ch0: int
    ch1: int

class Heartbeat(BaseModel):
    device_id: str
    ip: str

class ESPAlert(BaseModel):
    device_id: str
    alert: str

class ExperimentAction(BaseModel):
    set_intensity_percent: float
    duration_hours: float

class ExperimentBlock(BaseModel):
    repeat: int = 1
    actions: list[ExperimentAction]

class ProcedureCreate(BaseModel):
    name: str
    description: Optional[str] = None
    blocks: list[ExperimentBlock]

class ProcedureOut(BaseModel):
    procedure_id: str
    name: str
    description: Optional[str] = None
    procedure_json: dict[str, Any]
    created_at: datetime

    class Config:
        from_attributes = True

class ExperimentCreate(BaseModel):
    name: str
    device_id: str
    start_time: datetime
    procedure_id: str

    @field_validator("start_time")
    @classmethod
    def _reject_invalid_dst_times(cls, value: datetime) -> datetime:
        # Only meaningful for a naive value (a raw local time with no UTC offset) —
        # validate_naive_local() is a no-op for anything already timezone-aware.
        validate_naive_local(value)
        return value

    @field_validator("start_time")
    @classmethod
    def _reject_stale_start_time(cls, value: datetime) -> datetime:
        # Without this, a past start_time produces a schedule whose every event is
        # already "due" -- the scheduler clamps each one to fire immediately instead
        # of skipping it, collapsing the whole procedure into a near-simultaneous
        # burst instead of running it at its intended pace.
        if to_utc_naive(value) < utc_now_naive() - START_TIME_GRACE:
            raise ValueError(
                "start_time is too far in the past -- pick the current time for Run Now, "
                "or a time in the future for Run At."
            )
        return value

class ExperimentOut(BaseModel):
    experiment_id: str
    experiment_json: dict[str, Any]
    procedure_id: str
    procedure_json: dict[str, Any]
    status: ExperimentStatus
    needs_admin: bool
    failure_reason: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True