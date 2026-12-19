import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Experiment, Procedure
from app.schemas import ProcedureCreate, ProcedureOut

router = APIRouter(prefix="/procedures", tags=["procedures"])


@router.post("", response_model=ProcedureOut, status_code=201)
async def create_procedure(payload: ProcedureCreate, db: AsyncSession = Depends(get_db)):
    procedure = Procedure(
        procedure_id=uuid.uuid4().hex,
        name=payload.name,
        description=payload.description,
        procedure_json={"blocks": [block.model_dump(mode="json") for block in payload.blocks]},
    )
    db.add(procedure)
    await db.commit()
    await db.refresh(procedure)
    return procedure


@router.get("", response_model=list[ProcedureOut])
async def list_procedures(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Procedure).order_by(Procedure.created_at.desc()))
    return result.scalars().all()


@router.get("/{procedure_id}", response_model=ProcedureOut)
async def get_procedure(procedure_id: str, db: AsyncSession = Depends(get_db)):
    procedure = await db.get(Procedure, procedure_id)
    if procedure is None:
        raise HTTPException(status_code=404, detail=f"Procedure '{procedure_id}' not found")
    return procedure


@router.patch("/{procedure_id}", response_model=ProcedureOut)
async def update_procedure(procedure_id: str, payload: ProcedureCreate, db: AsyncSession = Depends(get_db)):
    procedure = await db.get(Procedure, procedure_id)
    if procedure is None:
        raise HTTPException(status_code=404, detail=f"Procedure '{procedure_id}' not found")

    # Experiments keep a frozen snapshot (Experiment.procedure_json) taken at
    # creation time, so editing a procedure's blocks here never retroactively
    # changes an experiment that already referenced it.
    procedure.name = payload.name
    procedure.description = payload.description
    procedure.procedure_json = {"blocks": [block.model_dump(mode="json") for block in payload.blocks]}
    await db.commit()
    await db.refresh(procedure)
    return procedure


@router.delete("/{procedure_id}", status_code=204)
async def delete_procedure(procedure_id: str, db: AsyncSession = Depends(get_db)):
    procedure = await db.get(Procedure, procedure_id)
    if procedure is None:
        raise HTTPException(status_code=404, detail=f"Procedure '{procedure_id}' not found")

    in_use = await db.scalar(
        select(func.count()).select_from(Experiment).where(Experiment.procedure_id == procedure_id)
    )
    if in_use:
        raise HTTPException(
            status_code=409,
            detail=f"Procedure is referenced by {in_use} experiment(s) and can't be deleted",
        )

    await db.delete(procedure)
    await db.commit()
