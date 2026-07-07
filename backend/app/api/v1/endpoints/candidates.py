from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks
from sqlalchemy.orm import Session
from typing import List
import os, PyPDF2, io
from app.core.database import get_db
from app.core.auth import require_recruiter
from app.models.models import Candidate, User, Interview
from app.schemas.schemas import CandidateCreate, CandidateResponse
from app.services import ai_service
from app.services.resume_parser import parse_resume as parse_resume_file
from app.services.resume_rag import build_candidate_rag
from app.core.config import settings

router = APIRouter()


@router.post("/parse-resume")
async def parse_resume_only(
    file: UploadFile = File(...),
    current_user: User = Depends(require_recruiter),
):
    """
    Parse a resume WITHOUT creating a candidate. Used by bulk-import to auto-fill
    the preview row. Zero LLM cost — pure local extraction.
    Returns: { name, email, phone, linkedin, skills, experience_years, char_count }
    """
    content = await file.read()
    parsed = parse_resume_file(file.filename or "resume.pdf", content)
    out = parsed.to_dict()
    # Don't send the full resume body back over the wire; truncate.
    out["text_preview"] = (out.pop("text") or "")[:500]
    return out


@router.post("/", response_model=CandidateResponse)
def create_candidate(
    data: CandidateCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    existing = db.query(Candidate).filter(Candidate.email == data.email).first()
    if existing:
        return CandidateResponse.model_validate(existing)

    candidate = Candidate(**data.model_dump())
    db.add(candidate)
    db.commit()
    db.refresh(candidate)
    return CandidateResponse.model_validate(candidate)


@router.post("/{candidate_id}/upload-resume")
async def upload_resume(
    candidate_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    candidate = db.query(Candidate).filter(Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    content = await file.read()
    parsed = parse_resume_file(file.filename or "resume.pdf", content)

    # Persist file via the storage abstraction (local OR S3/R2)
    from app.core.storage import save_bytes
    ctype = "application/pdf" if (file.filename or "").lower().endswith(".pdf") else "application/octet-stream"
    public_url = save_bytes(f"resumes/{candidate_id}_{file.filename}", content, ctype)

    candidate.resume_url = public_url
    # 12k cap (was 8k): keeps multi-page senior resumes intact for structuring.
    candidate.resume_text = parsed.text[:12000]
    candidate.skills = parsed.skills
    candidate.experience_years = parsed.experience_years or candidate.experience_years
    if parsed.phone and not candidate.phone:
        candidate.phone = parsed.phone
    candidate.rag_status = "building"
    db.commit()

    # Deep pass in the background: LLM structuring → chunking → (optional) embeddings.
    background_tasks.add_task(build_candidate_rag, candidate_id)

    return {
        "message": "Resume uploaded and parsed. Resume intelligence building in background.",
        "skills": parsed.skills,
        "experience_years": parsed.experience_years,
        "parsed_method": parsed.parse_method,
        "rag_status": "building",
    }


@router.post("/{candidate_id}/build-rag")
async def rebuild_rag(
    candidate_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """(Re)build the resume-intelligence profile + chunks for a candidate.
    Used for retries after failures and for candidates imported before RAG existed."""
    candidate = db.query(Candidate).filter(Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
    if not (candidate.resume_text or "").strip():
        raise HTTPException(status_code=400, detail="Candidate has no resume text to process")
    candidate.rag_status = "building"
    db.commit()
    background_tasks.add_task(build_candidate_rag, candidate_id)
    return {"message": "Resume intelligence rebuild started", "rag_status": "building"}


@router.get("/", response_model=List[CandidateResponse])
def list_candidates(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    candidates = db.query(Candidate).order_by(Candidate.created_at.desc()).limit(100).all()
    return [CandidateResponse.model_validate(c) for c in candidates]
