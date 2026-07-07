from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy.orm import Session
from typing import List
from app.core.database import get_db
from app.core.auth import get_current_user, require_recruiter
from app.models.models import Job, User, Interview, Candidate
from app.schemas.schemas import JobCreate, JobUpdate, JobResponse

router = APIRouter()


@router.post("/", response_model=JobResponse)
def create_job(
    data: JobCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    if not current_user.company_id:
        raise HTTPException(status_code=400, detail="No company associated with your account")

    job = Job(
        **data.model_dump(),
        company_id=current_user.company_id,
        recruiter_id=current_user.id,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return JobResponse.model_validate(job)


@router.get("/", response_model=List[JobResponse])
def list_jobs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    jobs = (
        db.query(Job)
        .filter(Job.company_id == current_user.company_id)
        .order_by(Job.created_at.desc())
        .all()
    )
    return [JobResponse.model_validate(j) for j in jobs]


@router.get("/{job_id}", response_model=JobResponse)
def get_job(
    job_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    job = db.query(Job).filter(Job.id == job_id, Job.company_id == current_user.company_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return JobResponse.model_validate(job)


@router.put("/{job_id}", response_model=JobResponse)
def update_job(
    job_id: str,
    data: JobUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    job = db.query(Job).filter(Job.id == job_id, Job.company_id == current_user.company_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    for field, value in data.model_dump(exclude_none=True).items():
        setattr(job, field, value)
    db.commit()
    db.refresh(job)
    return JobResponse.model_validate(job)


# ── JD ↔ candidate matching ───────────────────────────────────────────────────
@router.post("/{job_id}/match-candidates")
def match_candidates(
    job_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
    force: bool = False,
):
    """
    Score every applicant of this job against the JD (resume RAG vs description
    + topics). Deterministic skill-overlap runs instantly; LLM reasoning runs in
    the background and refines each interview's jd_match as it completes — the
    frontend polls the interviews list to watch scores land.

    force=true recomputes candidates that already have a match.
    """
    job = db.query(Job).filter(Job.id == job_id, Job.company_id == current_user.company_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    interviews = db.query(Interview).filter(Interview.job_id == job_id).all()
    to_score, skipped_no_rag, skipped_done = [], 0, 0
    for iv in interviews:
        cand = iv.candidate_profile
        if not cand or cand.rag_status != "ready":
            skipped_no_rag += 1
            continue
        if iv.jd_match and not force:
            skipped_done += 1
            continue
        to_score.append(iv.id)

    if to_score:
        background_tasks.add_task(_match_job_candidates_bg, job_id, to_score)

    return {
        "queued": len(to_score),
        "skipped_no_resume_intelligence": skipped_no_rag,
        "already_matched": skipped_done,
        "message": (f"Scoring {len(to_score)} candidate(s) against the JD in the background."
                    if to_score else "Nothing to score — check that candidates have resumes uploaded."),
    }


async def _match_job_candidates_bg(job_id: str, interview_ids: List[str]):
    """Background: compute jd_match per interview, committing after each so the
    recruiter sees scores stream in while later candidates are still scoring."""
    from app.core.database import SessionLocal
    from app.services.resume_rag import match_candidate_to_jd

    db = SessionLocal()
    try:
        job = db.query(Job).filter(Job.id == job_id).first()
        if not job:
            return
        jd_text = job.description or ""
        topics = job.interview_topics or []
        for iv_id in interview_ids:
            iv = db.query(Interview).filter(Interview.id == iv_id).first()
            if not iv or not iv.candidate_profile:
                continue
            cand = iv.candidate_profile
            try:
                match = await match_candidate_to_jd(
                    cand.resume_profile or {}, cand.resume_chunks or [],
                    jd_text, topics, job.title,
                    interview_id=iv.id, company_id=job.company_id,
                )
                iv.jd_match = match
                iv.jd_match_score = match.get("score")
                db.commit()
                print(f"[match] {iv.id}: {cand.full_name} -> {match.get('score')} ({match.get('verdict')})")
            except Exception as e:
                print(f"[match] failed for interview {iv_id}: {e}")
                db.rollback()
    finally:
        db.close()


@router.delete("/{job_id}")
def delete_job(
    job_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    job = db.query(Job).filter(Job.id == job_id, Job.company_id == current_user.company_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    job.is_active = False
    db.commit()
    return {"message": "Job deactivated"}
