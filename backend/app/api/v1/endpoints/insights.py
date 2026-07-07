"""
Cost / API-usage insights for recruiters. Reads from the api_call_log table.

Endpoints:
  GET  /insights/summary       — top-line totals (calls, tokens, cost) for the company
  GET  /insights/by-interview  — per-interview breakdown
  GET  /insights/recent        — recent N call rows (live feed)
  GET  /insights/by-provider   — cost split by provider/model
  GET  /insights/events        — non-LLM system events (browser errors, etc.)
  POST /insights/event         — log a system event (no auth — candidates can write
                                  during their interview too)
"""
from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, desc, or_
from typing import Optional
from datetime import datetime, timedelta

from app.core.database import get_db
from app.core.auth import require_recruiter
from app.models.models import ApiCallLog, User, Interview, Candidate

router = APIRouter()


# ── System event logging ──────────────────────────────────────────────────────
# Sources we recognise. Used purely for display labels + filtering.
SYSTEM_SOURCES = {"browser", "system", "mic", "camera", "stt", "face", "phone", "resume", "ui", "voice_agent"}


@router.post("/event")
def log_system_event(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    """
    Public event logger — no auth required so candidates can write events during
    their interview (mic permission denied, face-api errors, etc.). The row is
    tagged with interview_id when available so the recruiter sees per-interview
    operational logs in the Usage page.

    Expected payload:
      { source: "mic", operation: "permission_denied", status: "error",
        message: "...", interview_id?: "..." }
    """
    source = (payload.get("source") or "browser").lower()
    if source not in SYSTEM_SOURCES:
        source = "browser"
    operation = (payload.get("operation") or "event")[:128]
    status = (payload.get("status") or "ok")[:32]
    message = (payload.get("message") or "")[:2000]
    interview_id = payload.get("interview_id")
    company_id = None
    if interview_id:
        iv = db.query(Interview).filter(Interview.id == interview_id).first()
        if iv and iv.job:
            company_id = iv.job.company_id

    row = ApiCallLog(
        provider=source,
        model="event",
        operation=operation,
        input_tokens=0, output_tokens=0, duration_ms=0, cost_usd=0.0,
        status=status,
        error_message=message if status in ("error", "warning") else None,
        interview_id=interview_id,
        company_id=company_id,
    )
    db.add(row)
    db.commit()
    return {"ok": True, "id": row.id}


def _company_scope(query, current_user: User):
    """Scope a query to the recruiter's company. Logs without company_id (e.g.
    legacy / system) are included so older interviews still appear."""
    return query.filter(
        (ApiCallLog.company_id == current_user.company_id) | (ApiCallLog.company_id.is_(None))
    )


@router.get("/summary")
def summary(
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Overall stats for the last N days + all-time totals."""
    since = datetime.utcnow() - timedelta(days=days)
    base = _company_scope(db.query(ApiCallLog), current_user)
    windowed = base.filter(ApiCallLog.created_at >= since)

    def aggregate(q):
        row = q.with_entities(
            func.count(ApiCallLog.id).label('calls'),
            func.coalesce(func.sum(ApiCallLog.input_tokens), 0).label('input_tokens'),
            func.coalesce(func.sum(ApiCallLog.output_tokens), 0).label('output_tokens'),
            func.coalesce(func.sum(ApiCallLog.cost_usd), 0.0).label('cost'),
            func.coalesce(func.sum(ApiCallLog.duration_ms), 0).label('duration_ms'),
        ).one()
        return {
            "calls": int(row.calls),
            "input_tokens": int(row.input_tokens),
            "output_tokens": int(row.output_tokens),
            "cost_usd": float(row.cost or 0),
            "duration_ms": int(row.duration_ms),
        }

    window_stats = aggregate(windowed)
    total_stats = aggregate(base)

    # Distinct interviews tracked in the window
    interview_count = (
        windowed
        .with_entities(func.count(func.distinct(ApiCallLog.interview_id)))
        .filter(ApiCallLog.interview_id.isnot(None))
        .scalar() or 0
    )

    # Average cost per interview (window)
    avg_cost_per_interview = (
        window_stats["cost_usd"] / interview_count
        if interview_count > 0 else 0.0
    )

    return {
        "window_days": days,
        "window": window_stats,
        "all_time": total_stats,
        "interviews_in_window": int(interview_count),
        "avg_cost_per_interview_usd": round(avg_cost_per_interview, 5),
    }


@router.get("/by-provider")
def by_provider(
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Cost & call count split by provider/model — shows where the money goes."""
    since = datetime.utcnow() - timedelta(days=days)
    rows = (
        _company_scope(db.query(ApiCallLog), current_user)
        .filter(ApiCallLog.created_at >= since)
        .with_entities(
            ApiCallLog.provider,
            ApiCallLog.model,
            func.count(ApiCallLog.id).label('calls'),
            func.coalesce(func.sum(ApiCallLog.input_tokens), 0).label('input_tokens'),
            func.coalesce(func.sum(ApiCallLog.output_tokens), 0).label('output_tokens'),
            func.coalesce(func.sum(ApiCallLog.cost_usd), 0.0).label('cost'),
        )
        .group_by(ApiCallLog.provider, ApiCallLog.model)
        .order_by(desc('cost'))
        .all()
    )
    return [
        {
            "provider": r.provider,
            "model": r.model,
            "calls": int(r.calls),
            "input_tokens": int(r.input_tokens),
            "output_tokens": int(r.output_tokens),
            "cost_usd": float(r.cost or 0),
        }
        for r in rows
    ]


@router.get("/by-interview")
def by_interview(
    limit: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Per-interview cost breakdown — recruiter can see exactly what each one cost."""
    rows = (
        _company_scope(db.query(ApiCallLog), current_user)
        .filter(ApiCallLog.interview_id.isnot(None))
        .with_entities(
            ApiCallLog.interview_id,
            func.count(ApiCallLog.id).label('calls'),
            func.coalesce(func.sum(ApiCallLog.input_tokens), 0).label('input_tokens'),
            func.coalesce(func.sum(ApiCallLog.output_tokens), 0).label('output_tokens'),
            func.coalesce(func.sum(ApiCallLog.cost_usd), 0.0).label('cost'),
            func.max(ApiCallLog.created_at).label('last_at'),
        )
        .group_by(ApiCallLog.interview_id)
        .order_by(desc('last_at'))
        .limit(limit)
        .all()
    )

    # Enrich with candidate name when we can find it
    enriched = []
    for r in rows:
        iv = db.query(Interview).filter(Interview.id == r.interview_id).first()
        candidate_name = None
        if iv and iv.candidate_profile_id:
            cand = db.query(Candidate).filter(Candidate.id == iv.candidate_profile_id).first()
            if cand: candidate_name = cand.full_name
        enriched.append({
            "interview_id": r.interview_id,
            "candidate_name": candidate_name or '—',
            "calls": int(r.calls),
            "input_tokens": int(r.input_tokens),
            "output_tokens": int(r.output_tokens),
            "cost_usd": float(r.cost or 0),
            "last_at": r.last_at.isoformat() if r.last_at else None,
        })
    return enriched


@router.get("/recent")
def recent(
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Live feed of recent LLM/API calls — useful for debugging + transparency.
    System events (browser errors, mic issues, etc.) are excluded — they have
    their own /events endpoint so cost-tracking stays focused."""
    rows = (
        _company_scope(db.query(ApiCallLog), current_user)
        .filter(ApiCallLog.model != "event")
        .order_by(desc(ApiCallLog.created_at))
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "provider": r.provider,
            "model": r.model,
            "operation": r.operation,
            "input_tokens": r.input_tokens,
            "output_tokens": r.output_tokens,
            "duration_ms": r.duration_ms,
            "cost_usd": float(r.cost_usd or 0),
            "status": r.status,
            "error_message": r.error_message,
            "interview_id": r.interview_id,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.get("/events")
def events(
    limit: int = Query(100, ge=1, le=500),
    status_filter: Optional[str] = None,
    source: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Recent SYSTEM events — browser errors, mic / camera / face issues, etc.
    Separate from LLM call log so cost data isn't polluted."""
    q = (
        _company_scope(db.query(ApiCallLog), current_user)
        .filter(ApiCallLog.model == "event")
    )
    if status_filter:
        q = q.filter(ApiCallLog.status == status_filter)
    if source:
        q = q.filter(ApiCallLog.provider == source)
    rows = q.order_by(desc(ApiCallLog.created_at)).limit(limit).all()
    return [
        {
            "id": r.id,
            "source": r.provider,        # "mic", "camera", "face", "browser", etc.
            "operation": r.operation,
            "status": r.status,
            "message": r.error_message or "",
            "interview_id": r.interview_id,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.get("/event-summary")
def event_summary(
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Roll-up: counts by source and status. Helps spot 'mic permission denied'
    spikes etc. at a glance."""
    since = datetime.utcnow() - timedelta(days=days)
    rows = (
        _company_scope(db.query(ApiCallLog), current_user)
        .filter(ApiCallLog.model == "event")
        .filter(ApiCallLog.created_at >= since)
        .with_entities(
            ApiCallLog.provider,
            ApiCallLog.status,
            func.count(ApiCallLog.id).label("count"),
        )
        .group_by(ApiCallLog.provider, ApiCallLog.status)
        .order_by(desc("count"))
        .all()
    )
    return [
        {"source": r.provider, "status": r.status, "count": int(r.count)}
        for r in rows
    ]
