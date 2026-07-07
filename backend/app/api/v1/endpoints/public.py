"""
Public, unauthenticated endpoints for the candidate-facing job board.

  GET  /public/jobs              — open positions (paginated)
  GET  /public/jobs/{id}          — one job's public details
  POST /public/jobs/{id}/apply    — apply (returns interview link)

Only jobs with is_active=True AND is_publicly_listed=True are exposed.
Apply is rate-limit-light: dedupes by (job_id, email) so a candidate who
clicks Apply twice doesn't create two interviews.
"""
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, BackgroundTasks
from sqlalchemy.orm import Session
from typing import Optional
from app.core.database import get_db
from app.models.models import Job, Candidate, Interview, InterviewStatus, Company
from app.services.resume_parser import parse_resume as parse_resume_file
from app.services.resume_rag import build_candidate_rag
from app.api.v1.endpoints.interviews import _generate_questions_bg

router = APIRouter()


def _public_job_dict(job: Job, company_name: Optional[str] = None) -> dict:
    """Public projection — strip recruiter-sensitive fields (rubric, integrity rules, etc)."""
    return {
        "id": job.id,
        "title": job.title,
        "department": job.department,
        "description": job.description,
        "company": company_name,
        "interview_topics": job.interview_topics or [],
        "difficulty_level": job.difficulty_level.value if hasattr(job.difficulty_level, 'value') else str(job.difficulty_level or 'medium'),
        "duration_minutes": job.duration_minutes,
        "num_questions": job.num_questions,
        "include_coding": job.include_coding,
        "coding_languages": job.coding_languages or [],
        "created_at": job.created_at.isoformat() if job.created_at else None,
    }


@router.get("/jobs")
def list_public_jobs(
    db: Session = Depends(get_db),
    q: str = "",
    limit: int = 100,
):
    """Public job board — only active, publicly-listed positions."""
    query = (
        db.query(Job)
        .filter(Job.is_active == True)
        .filter(Job.is_publicly_listed == True)
        .order_by(Job.created_at.desc())
    )
    if q:
        like = f"%{q.lower()}%"
        # Cheap lower() filter — works on both sqlite + postgres without extension setup
        query = query.filter(
            (Job.title.ilike(like)) | (Job.department.ilike(like)) | (Job.description.ilike(like))
        )
    jobs = query.limit(min(limit, 200)).all()
    # Pull company names in one shot
    company_ids = list({j.company_id for j in jobs if j.company_id})
    companies = {c.id: c.name for c in db.query(Company).filter(Company.id.in_(company_ids)).all()} if company_ids else {}
    return [_public_job_dict(j, companies.get(j.company_id)) for j in jobs]


@router.get("/jobs/{job_id}")
def get_public_job(job_id: str, db: Session = Depends(get_db)):
    job = (
        db.query(Job)
        .filter(Job.id == job_id)
        .filter(Job.is_active == True)
        .filter(Job.is_publicly_listed == True)
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or no longer accepting applications")
    company = db.query(Company).filter(Company.id == job.company_id).first() if job.company_id else None
    return _public_job_dict(job, company.name if company else None)


@router.post("/jobs/{job_id}/apply")
async def apply_to_job(
    job_id: str,
    background_tasks: BackgroundTasks,
    full_name: str = Form(...),
    email: str = Form(...),
    phone: Optional[str] = Form(None),
    resume: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
):
    """
    Public application flow. Creates (or reuses) a Candidate row, then creates
    an Interview row and kicks off background question generation. Returns the
    interview link the candidate can open immediately.
    """
    job = (
        db.query(Job)
        .filter(Job.id == job_id)
        .filter(Job.is_active == True)
        .filter(Job.is_publicly_listed == True)
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="This position is no longer accepting applications.")

    email = (email or "").strip().lower()
    full_name = (full_name or "").strip()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="A valid email is required.")
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Please tell us your full name.")

    # Parse resume up-front if attached — fills name/phone/skills even if the
    # form fields were sparse.
    parsed = None
    if resume is not None:
        try:
            content = await resume.read()
            parsed = parse_resume_file(resume.filename or "resume.pdf", content)
        except Exception as e:
            print(f"[apply] resume parse failed: {e}")

    # Candidate row — find or create
    candidate = db.query(Candidate).filter(Candidate.email == email).first()
    if not candidate:
        candidate = Candidate(
            email=email,
            full_name=full_name,
            phone=phone or (parsed.phone if parsed else None),
        )
        db.add(candidate)
        db.flush()
    else:
        # Soft-update name + phone if the user provided new info
        if full_name and candidate.full_name != full_name:
            candidate.full_name = full_name
        if phone and not candidate.phone:
            candidate.phone = phone

    # Merge in resume-parsed data
    fresh_resume = False
    if parsed:
        if parsed.text and (not candidate.resume_text or len(parsed.text) > len(candidate.resume_text or "")):
            candidate.resume_text = parsed.text[:12000]
            fresh_resume = True
        if parsed.skills:
            existing = set(candidate.skills or [])
            candidate.skills = sorted(existing | set(parsed.skills))
        if parsed.experience_years and not candidate.experience_years:
            candidate.experience_years = parsed.experience_years

    # Dedupe: if this candidate already applied to this job, return their existing link
    existing = (
        db.query(Interview)
        .filter(Interview.job_id == job.id)
        .filter(Interview.candidate_profile_id == candidate.id)
        .first()
    )
    if existing:
        db.commit()
        return {
            "interview_id": existing.id,
            "link_path": f"/interview/{existing.id}",
            "status": "already_applied",
            "message": "You've already applied to this position. We've reopened your interview link.",
        }

    # New application — create interview + kick off question generation
    import secrets as _secrets, string as _string
    code = "".join(_secrets.choice(_string.digits) for _ in range(6))
    interview = Interview(
        job_id=job.id,
        candidate_profile_id=candidate.id,
        status=InterviewStatus.questions_generating,
        access_code=code,
    )
    db.add(interview)
    db.flush()
    interview_id = interview.id
    candidate_id = candidate.id
    if fresh_resume or ((candidate.resume_text or "").strip() and (candidate.rag_status or "none") in ("none", "failed")):
        candidate.rag_status = "building"
    db.commit()
    # ORDER MATTERS: background tasks run sequentially. Build the resume brain
    # FIRST so question generation right after can ground itself in the chunks.
    if candidate.rag_status == "building":
        background_tasks.add_task(build_candidate_rag, candidate_id)
    background_tasks.add_task(_generate_questions_bg, interview_id)

    return {
        "interview_id": interview_id,
        "link_path": f"/interview/{interview_id}",
        "access_code": code,
        "status": "created",
        "message": "Application received. Your interview is being prepared — start whenever you're ready.",
    }
