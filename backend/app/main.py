from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import socketio
import os

from app.core.config import settings
from app.api.v1.router import api_router
from app.core.database import engine, Base, SessionLocal

Base.metadata.create_all(bind=engine)


# Lightweight ad-hoc migrations. SQLite + Postgres compatible.
def _ensure_columns():
    from sqlalchemy import inspect, text
    insp = inspect(engine)
    is_pg = settings.is_postgres
    bool_ddl = "BOOLEAN DEFAULT TRUE" if is_pg else "BOOLEAN DEFAULT 1"
    json_ddl = "JSONB" if is_pg else "TEXT"
    additions = [
        ("jobs", "integrity_threshold", "INTEGER DEFAULT 50"),
        ("jobs", "enable_auto_terminate", bool_ddl),
        ("jobs", "face_check_interval_sec", "INTEGER DEFAULT 60"),
        ("jobs", "per_question_seconds", "INTEGER DEFAULT 180"),
        ("jobs", "idle_nudge_seconds", "INTEGER DEFAULT 60"),
        ("jobs", "idle_skip_seconds", "INTEGER DEFAULT 180"),
        ("jobs", "ai_avatar_style", "VARCHAR DEFAULT 'orb'"),
        ("jobs", "enable_phone_detection", bool_ddl),
        ("jobs", "is_publicly_listed", bool_ddl),
        ("interviews", "hire_decision", "VARCHAR DEFAULT 'pending'"),
        ("interviews", "decision_note", "TEXT"),
        ("interviews", "decided_at", "TIMESTAMP" if is_pg else "DATETIME"),
        ("interviews", "end_reason", "VARCHAR"),
        ("interviews", "end_reason_detail", "TEXT"),
        ("interviews", "access_code", "VARCHAR(8)"),
        # RAG / interview brain / JD matching
        ("jobs", "interview_mode", "VARCHAR DEFAULT 'ai_interactive'"),
        ("jobs", "enable_resume_brain", bool_ddl),
        ("candidates", "resume_profile", json_ddl),
        ("candidates", "resume_chunks", json_ddl),
        ("candidates", "rag_status", "VARCHAR DEFAULT 'none'"),
        ("candidates", "rag_updated_at", "TIMESTAMP" if is_pg else "DATETIME"),
        ("interviews", "jd_match_score", "FLOAT"),
        ("interviews", "jd_match", json_ddl),
    ]
    with engine.begin() as conn:
        for table, col, ddl in additions:
            try:
                existing = {c["name"] for c in insp.get_columns(table)}
            except Exception:
                continue
            if col not in existing:
                try:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}"))
                    print(f"[migrate] Added column {table}.{col}")
                except Exception as e:
                    print(f"[migrate] Skipped {table}.{col}: {e}")


_ensure_columns()


def _backfill_access_codes():
    """Ensure every existing interview has an access_code. Runs once on startup."""
    import secrets, string
    from sqlalchemy import text
    try:
        with engine.begin() as conn:
            try:
                rows = conn.execute(text("SELECT id FROM interviews WHERE access_code IS NULL OR access_code = ''")).fetchall()
            except Exception:
                return
            for (iid,) in rows:
                code = "".join(secrets.choice(string.digits) for _ in range(6))
                conn.execute(text("UPDATE interviews SET access_code = :c WHERE id = :i"), {"c": code, "i": iid})
            if rows:
                print(f"[migrate] backfilled access codes for {len(rows)} interview(s)")
    except Exception as e:
        print(f"[migrate] backfill skipped: {e}")


_backfill_access_codes()


def _seed_demo_users():
    """
    Auto-create demo accounts on first boot so the credentials advertised on
    the home page actually work. Idempotent — does nothing if the users already
    exist. Safe to ship: passwords are bcrypt-hashed, demo accounts are just
    a sandbox for evaluators.
    """
    from app.models.models import User, Company, UserRole
    from app.core.auth import get_password_hash
    from app.core.database import SessionLocal
    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.email == "recruiter@demo.com").first()
        if existing:
            return
        company = db.query(Company).filter(Company.name == "Demo Co").first()
        if not company:
            company = Company(name="Demo Co", domain="demo.com")
            db.add(company)
            db.flush()
        db.add(User(
            email="recruiter@demo.com",
            hashed_password=get_password_hash("password123"),
            full_name="Demo Recruiter",
            role=UserRole.recruiter,
            is_active=True,
            company_id=company.id,
        ))
        db.add(User(
            email="candidate@demo.com",
            hashed_password=get_password_hash("password123"),
            full_name="Demo Candidate",
            role=UserRole.candidate,
            is_active=True,
        ))
        db.commit()
        print("[seed] created demo users: recruiter@demo.com / candidate@demo.com (password: password123)")
    except Exception as e:
        print(f"[seed] demo user creation skipped: {e}")
    finally:
        db.close()


_seed_demo_users()

app = FastAPI(title=settings.APP_NAME, version="1.0.0", docs_url="/api/docs")

# CORS — strict origins in production, permissive in dev
if settings.is_production:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins=settings.ALLOWED_ORIGINS if settings.is_production else "*",
    logger=False,
    engineio_logger=False,
)
socket_app = socketio.ASGIApp(sio, other_asgi_app=app)

app.include_router(api_router, prefix="/api/v1")

# Serve uploads ONLY when using local storage driver
if settings.STORAGE_DRIVER == "local":
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")


@sio.event
async def connect(sid, environ, auth):
    print(f"Socket: {sid}")


@sio.event
async def disconnect(sid):
    pass


@sio.event
async def join_interview(sid, data):
    await sio.enter_room(sid, f"interview_{data['interview_id']}")


@sio.event
async def cheat_flag(sid, data):
    await sio.emit("cheat_event", data, room=f"interview_{data['interview_id']}")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/healthz")
async def healthz():
    """Deep health check — used by Render / uptime monitors."""
    from sqlalchemy import text
    status = {"app": "ok", "db": "unknown", "llm_provider": settings.LLM_PROVIDER}
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        status["db"] = "ok"
    except Exception as e:
        status["db"] = f"error: {e}"
    finally:
        db.close()
    return status


@app.on_event("startup")
async def warm_and_recover():
    """Pre-load Ollama (dev only) and resume orphaned question-generation jobs."""
    import asyncio
    from app.services import ai_service
    from app.models.models import Interview, InterviewStatus
    from app.api.v1.endpoints.interviews import _generate_questions_bg

    async def _warm():
        # Only warm Ollama in dev. In production we use Groq/OpenAI — no warm-up needed.
        if settings.LLM_PROVIDER != "ollama":
            print(f"LLM provider: {settings.LLM_PROVIDER} — no warm-up needed.")
            return
        try:
            print(f"Warming Ollama model: {settings.OLLAMA_MODEL} ...")
            await ai_service.call_llm([{"role": "user", "content": "hi"}], temperature=0.1)
            print(f"Ollama model {settings.OLLAMA_MODEL} loaded and ready.")
        except Exception as e:
            print(f"Ollama warm-up skipped: {e}")

    async def _recover_orphaned_question_jobs():
        db = SessionLocal()
        try:
            # Recover both jobs that were mid-flight when the server died AND ones
            # that failed (e.g. LLM timeout) — a restart is the natural retry point.
            orphans = db.query(Interview).filter(
                Interview.status.in_([
                    InterviewStatus.questions_generating,
                    InterviewStatus.questions_failed,
                ])
            ).all()
            if orphans:
                print(f"Recovering {len(orphans)} orphaned/failed question-generation jobs...")
                ids = [iv.id for iv in orphans]
                for iid in ids:
                    asyncio.create_task(_generate_questions_bg(iid))
        finally:
            db.close()

    asyncio.create_task(_warm())
    asyncio.create_task(_recover_orphaned_question_jobs())
