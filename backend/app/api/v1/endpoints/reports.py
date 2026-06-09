from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from typing import List
from app.core.database import get_db
from app.core.auth import require_recruiter, get_current_user
from app.models.models import Interview, Job, User, Question
from app.schemas.schemas import QuestionCreate, QuestionResponse

# ── Reports ───────────────────────────────────────────────────────────────────
router = APIRouter()


@router.get("/{interview_id}")
def get_report(
    interview_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    return {
        "interview_id": interview_id,
        "status": interview.status,
        "overall_score": interview.overall_score,
        "technical_score": interview.technical_score,
        "communication_score": interview.communication_score,
        "confidence_score": interview.confidence_score,
        "topic_scores": interview.topic_scores or {},
        "ai_recommendation": interview.ai_recommendation,
        "ai_summary": interview.ai_summary,
        "strengths": interview.strengths or [],
        "weaknesses": interview.weaknesses or [],
        "detailed_feedback": interview.detailed_feedback or {},
        "cheat_flags": interview.cheat_flags or [],
        "integrity_score": interview.integrity_score,
        "tab_switches": interview.tab_switches,
        "multiple_faces_count": interview.multiple_faces_count,
        "transcript": interview.transcript or [],
        "code_submissions": interview.code_submissions or [],
        "duration_seconds": interview.duration_seconds,
        "report_url": f"/api/v1/reports/{interview_id}/pdf" if interview.report_url else None,
    }


@router.get("/{interview_id}/pdf")
def download_report_pdf(
    interview_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview or not interview.report_url:
        raise HTTPException(status_code=404, detail="Report not generated yet")

    return FileResponse(
        interview.report_url,
        media_type="application/pdf",
        filename=f"interview_report_{interview_id[:8]}.pdf",
    )
