"""API v1 package."""

from fastapi import APIRouter

from app.api.v1.routes import router as influx_router
from app.api.v1.experiments import router as experiments_router
from app.api.v1.procedures import router as procedures_router

router = APIRouter()
router.include_router(influx_router)
router.include_router(experiments_router)
router.include_router(procedures_router)
