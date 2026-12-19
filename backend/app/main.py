"""FastAPI application entrypoint for the AI-Powered Multi-Agent Collaboration Platform."""

from contextlib import asynccontextmanager
from typing import AsyncIterator, Dict

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.ai_client import AIClient
from app.config import get_settings
from app.database import db_manager
from app.routes_agents import router as agents_router
from app.routes_auth import router as auth_router
from app.routes_tasks import router as tasks_router


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await db_manager.connect()
    yield
    await db_manager.disconnect()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description=(
            "Centralized workspace where specialized AI agents collaborate, delegate subtasks, "
            "share information, and deliver results under human monitoring and approval."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list or ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health", tags=["Health"])
    async def health() -> Dict[str, str]:
        return {
            "status": "ok",
            "storage": db_manager.mode,
            "ai_provider": AIClient(settings).active_provider,
        }

    app.include_router(auth_router)
    app.include_router(agents_router)
    app.include_router(tasks_router)
    return app


app = create_app()
