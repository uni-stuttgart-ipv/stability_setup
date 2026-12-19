# scheduling.py
#
# Turns a procedure's declarative JSON (ordered blocks of repeat x actions) into
# a flat, time-ordered list of concrete ScheduleEvent rows, and persists them.
# Does NOT talk to the live scheduler — that only happens once an experiment is
# activated (see app.scheduler.register_events), so a freshly created, still-INACTIVE
# experiment never fires real hardware commands.

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ScheduleEvent
from app.timeutils import to_utc_naive


def total_duration_hours(procedure_json: dict[str, Any]) -> float:
    """Total span of a procedure's blocks, run back-to-back in order (repeats
    included). Mirrors the frontend's totalExperimentDurationHours() -- used to
    derive an experiment's end_time from its start_time without the client needing
    to fetch and re-sum the procedure's blocks itself."""
    total = 0.0
    for block in procedure_json["blocks"]:
        repeat = max(1, block.get("repeat", 1))
        block_hours = sum(action["duration_hours"] for action in block["actions"])
        total += block_hours * repeat
    return total


def compile_schedule(procedure_json: dict[str, Any], device_id: str, start_time: datetime) -> list[dict[str, Any]]:
    """Expand ordered blocks of (repeat, actions[]) into a flat list of {device_id, scheduled_at, action} dicts."""
    events: list[dict[str, Any]] = []
    cursor = to_utc_naive(start_time)

    for block in procedure_json["blocks"]:
        repeat = max(1, block.get("repeat", 1))
        for _ in range(repeat):
            for action in block["actions"]:
                events.append({
                    "device_id": device_id,
                    "scheduled_at": cursor,
                    # Starts equal to scheduled_at; shifted forward on resume by
                    # however long the experiment has spent paused (see Experiment.
                    # paused_seconds / activate_experiment).
                    "effective_scheduled_at": cursor,
                    "action": {"set_intensity_percent": action["set_intensity_percent"]},
                })
                cursor += timedelta(hours=action["duration_hours"])

    return events


async def save_schedule_events(
    db: AsyncSession, experiment_id: str, events: list[dict[str, Any]]
) -> list[ScheduleEvent]:
    """Persist compiled events against an experiment. Caller is responsible for committing."""
    rows = [ScheduleEvent(experiment_id=experiment_id, **event) for event in events]
    db.add_all(rows)
    await db.flush()
    return rows
