import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.devices import send_intensity
from app.event_log import append_log
from app.models import EventLog, Experiment, ExperimentStatus, Procedure, ScheduleEvent
from app.scheduler import register_completion, register_events, unregister_completion, unregister_events
from app.scheduling import compile_schedule, save_schedule_events, total_duration_hours
from app.schemas import ExperimentCreate, ExperimentOut
from app.timeutils import to_utc_naive, utc_now_naive

router = APIRouter(prefix="/experiments", tags=["experiments"])


@router.post("", response_model=ExperimentOut, status_code=201)
async def create_experiment(payload: ExperimentCreate, db: AsyncSession = Depends(get_db)):
    procedure = await db.get(Procedure, payload.procedure_id)
    if procedure is None:
        raise HTTPException(status_code=404, detail=f"Procedure '{payload.procedure_id}' not found")

    # end_time is derived, not client-supplied: the client only has a procedure_id,
    # not the procedure's own blocks, so it can't compute this itself.
    total_hours = total_duration_hours(procedure.procedure_json)
    if total_hours <= 0:
        raise HTTPException(status_code=422, detail="Procedure has no actions with a duration greater than zero")
    end_time = payload.start_time + timedelta(hours=total_hours)

    experiment_json = payload.model_dump(mode="json", exclude={"procedure_id"})
    experiment_json["end_time"] = end_time.isoformat()

    experiment = Experiment(
        experiment_id=uuid.uuid4().hex,
        experiment_json=experiment_json,
        procedure_id=procedure.procedure_id,
        # Frozen snapshot: later edits to the procedure must never change this
        # experiment's already-compiled schedule.
        procedure_json=procedure.procedure_json,
        status=ExperimentStatus.INACTIVE,
        # Starts equal to end_time (normalized to naive UTC, same as scheduled_at);
        # shifts forward on resume by paused_seconds, same as each event's
        # effective_scheduled_at.
        effective_end_time=to_utc_naive(end_time),
    )
    db.add(experiment)

    # Compile the procedure's blocks into concrete, timestamped events and persist
    # them, but do NOT hand them to the live scheduler yet — the experiment is still
    # INACTIVE, and only an explicit /activate call should ever cause real hardware
    # commands to fire.
    events_data = compile_schedule(procedure.procedure_json, payload.device_id, payload.start_time)
    await save_schedule_events(db, experiment.experiment_id, events_data)

    append_log(db, experiment.experiment_id, "EXPERIMENT_CREATED", details={
        "procedure_id": procedure.procedure_id,
        "device_id": payload.device_id,
        "start_time": payload.start_time.isoformat(),
    })
    await db.commit()
    await db.refresh(experiment)
    return experiment


@router.get("", response_model=list[ExperimentOut])
async def list_experiments(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Experiment).order_by(Experiment.created_at.desc()))
    return result.scalars().all()


@router.get("/{experiment_id}", response_model=ExperimentOut)
async def get_experiment(experiment_id: str, db: AsyncSession = Depends(get_db)):
    experiment = await db.get(Experiment, experiment_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail=f"Experiment '{experiment_id}' not found")
    return experiment


@router.delete("/{experiment_id}", status_code=204)
async def delete_experiment(experiment_id: str, db: AsyncSession = Depends(get_db)):
    """Delete an experiment that is no longer in flight, along with its schedule
    events and audit log rows. Experiments still running or mid-transition must be
    stopped first -- deleting out from under a live scheduler job would leave it
    referencing a row that no longer exists."""
    experiment = await db.get(Experiment, experiment_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail=f"Experiment '{experiment_id}' not found")
    if experiment.status not in (ExperimentStatus.INACTIVE, ExperimentStatus.STOPPED, ExperimentStatus.COMPLETED):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete an experiment with status {experiment.status.value} -- stop it first",
        )

    await db.execute(delete(EventLog).where(EventLog.experiment_id == experiment_id))
    await db.execute(delete(ScheduleEvent).where(ScheduleEvent.experiment_id == experiment_id))
    await db.delete(experiment)
    await db.commit()


async def _pending_events(db: AsyncSession, experiment_id: str) -> list[ScheduleEvent]:
    result = await db.execute(
        select(ScheduleEvent).where(
            ScheduleEvent.experiment_id == experiment_id,
            ScheduleEvent.status == "PENDING",
        )
    )
    return list(result.scalars().all())


@router.post("/{experiment_id}/activate", response_model=ExperimentOut)
async def activate_experiment(experiment_id: str, db: AsyncSession = Depends(get_db)):
    experiment = await db.get(Experiment, experiment_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail=f"Experiment '{experiment_id}' not found")
    if experiment.status not in (ExperimentStatus.INACTIVE, ExperimentStatus.PAUSED):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot activate an experiment with status {experiment.status.value}",
        )

    events = await _pending_events(db, experiment_id)
    experiment.status = ExperimentStatus.ACTIVE
    # An explicit (re)activation is treated as acknowledgement that an admin has
    # looked into any prior auto-pause, so clear that signal.
    experiment.needs_admin = False
    experiment.failure_reason = None

    # Resuming from a real pause: shift every still-pending event's
    # effective_scheduled_at (and the experiment's effective_end_time) forward by
    # however long this pause lasted, so the remaining schedule picks up where it
    # left off instead of firing as a burst of now-overdue events.
    if experiment.paused_at is not None:
        pause_duration = utc_now_naive() - experiment.paused_at
        experiment.paused_seconds += pause_duration.total_seconds()
        experiment.effective_end_time += pause_duration
        for event in events:
            event.effective_scheduled_at += pause_duration
        experiment.paused_at = None
        append_log(db, experiment_id, "EXPERIMENT_RESUMED", details={
            "pause_duration_seconds": pause_duration.total_seconds(),
            "paused_seconds_total": experiment.paused_seconds,
        })
    else:
        append_log(db, experiment_id, "EXPERIMENT_ACTIVATED")

    await db.commit()
    await db.refresh(experiment)

    register_events(events)
    register_completion(experiment.experiment_id, experiment.effective_end_time)
    return experiment


@router.post("/{experiment_id}/pause", response_model=ExperimentOut)
async def pause_experiment(experiment_id: str, db: AsyncSession = Depends(get_db)):
    experiment = await db.get(Experiment, experiment_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail=f"Experiment '{experiment_id}' not found")
    if experiment.status != ExperimentStatus.ACTIVE:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot pause an experiment with status {experiment.status.value}",
        )

    events = await _pending_events(db, experiment_id)
    experiment.status = ExperimentStatus.PAUSED
    experiment.paused_at = utc_now_naive()
    append_log(db, experiment_id, "EXPERIMENT_PAUSED")
    await db.commit()
    await db.refresh(experiment)

    unregister_events(events)
    unregister_completion(experiment_id)
    return experiment


@router.post("/{experiment_id}/stop", response_model=ExperimentOut)
async def stop_experiment(experiment_id: str, db: AsyncSession = Depends(get_db)):
    """Stop a running experiment: block any further scheduled events, turn the
    device off, then either mark the experiment STOPPED (device confirmed off) or
    PAUSED + needs_admin (the shutdown command itself couldn't be confirmed)."""
    experiment = await db.get(Experiment, experiment_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail=f"Experiment '{experiment_id}' not found")
    if experiment.status != ExperimentStatus.ACTIVE:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot stop an experiment with status {experiment.status.value}",
        )

    # Mark STOPPING first and pull every pending job out of the live scheduler right
    # away, so nothing new can start firing while the shutdown command is in flight.
    # execute_event() also re-checks the experiment's status itself as a backstop for
    # anything that was already about to run in this same instant.
    events = await _pending_events(db, experiment_id)
    experiment.status = ExperimentStatus.STOPPING
    await db.commit()
    unregister_events(events)
    unregister_completion(experiment_id)

    device_id = experiment.experiment_json["device_id"]
    try:
        await send_intensity(device_id, ch0=0, ch1=0)
    except Exception as exc:
        # No confirmation the device actually turned off — don't claim STOPPED.
        # Same "wait for admin" state as an event that exhausted its retries.
        experiment.status = ExperimentStatus.PAUSED
        experiment.needs_admin = True
        experiment.failure_reason = f"Stop command failed to get a confirmation from the device: {exc}"
        append_log(db, experiment_id, "EXPERIMENT_AUTO_PAUSED", details={"reason": experiment.failure_reason})
        await db.commit()
        await db.refresh(experiment)
        return experiment

    # Device confirmed off: the remaining not-yet-fired events never will fire now.
    for event in events:
        event.status = "CANCELLED"
    experiment.status = ExperimentStatus.STOPPED
    append_log(db, experiment_id, "EXPERIMENT_STOPPED")
    await db.commit()
    await db.refresh(experiment)
    return experiment
