import base64
import os
import secrets
import string
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks, Body
from sqlalchemy.orm import Session
from typing import List, Optional


def _generate_access_code(length: int = 6) -> str:
    """Random 6-digit numeric code. Easy for a candidate to read aloud / type."""
    return "".join(secrets.choice(string.digits) for _ in range(length))
from app.core.database import get_db
from app.core.auth import get_current_user, require_recruiter
from app.models.models import Interview, Job, Candidate, User, InterviewMessage, InterviewStatus
from app.schemas.schemas import (
    InterviewCreate, InterviewResponse,
    SubmitAudioRequest, SubmitCodeRequest,
    CheatFlagRequest, EndInterviewRequest,
    AgentTranscriptRequest,
)
from app.services import ai_service
from app.services.report_service import generate_report
from app.core.config import settings

router = APIRouter()


# ── Recruiter: Create Interview ────────────────────────────────────────────────
@router.post("/", response_model=InterviewResponse)
def create_interview(
    data: InterviewCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    job = db.query(Job).filter(Job.id == data.job_id, Job.company_id == current_user.company_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    # Create or find candidate
    candidate = db.query(Candidate).filter(Candidate.email == data.candidate_email).first()
    if not candidate:
        candidate = Candidate(
            email=data.candidate_email,
            full_name=data.candidate_name,
            phone=data.candidate_phone,
        )
        db.add(candidate)
        db.flush()

    interview = Interview(
        job_id=job.id,
        candidate_profile_id=candidate.id,
        scheduled_at=data.scheduled_at,
        status=InterviewStatus.questions_generating,
        access_code=_generate_access_code(),
    )
    db.add(interview)
    db.commit()
    db.refresh(interview)

    # Resume brain first (background tasks run in order), then question generation.
    if (candidate.resume_text or "").strip() and (candidate.rag_status or "none") in ("none", "failed"):
        candidate.rag_status = "building"
        db.commit()
        from app.services.resume_rag import build_candidate_rag
        background_tasks.add_task(build_candidate_rag, candidate.id)
    # Kick off LLM question generation so they're ready by the time the candidate opens the link.
    background_tasks.add_task(_generate_questions_bg, interview.id)

    return _enrich(interview)


# ── Recruiter: List Interviews ─────────────────────────────────────────────────
@router.get("/", response_model=List[InterviewResponse])
def list_interviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
    status: Optional[str] = None,
    job_id: Optional[str] = None,
):
    query = (
        db.query(Interview)
        .join(Job, Interview.job_id == Job.id)
        .filter(Job.company_id == current_user.company_id)
    )
    if status:
        # Be permissive: accept either the raw enum value or the loose label.
        # SQLAlchemy + SAEnum comparisons can be picky between string and enum members,
        # so coerce to the enum when possible and fall back to direct string match.
        try:
            enum_val = InterviewStatus(status)
            query = query.filter(Interview.status == enum_val)
        except ValueError:
            query = query.filter(Interview.status == status)
    if job_id:
        query = query.filter(Interview.job_id == job_id)

    interviews = query.order_by(Interview.created_at.desc()).all()
    return [_enrich(i) for i in interviews]


# ── Candidate: List my own interviews ──────────────────────────────────────────
@router.get("/mine", response_model=List[InterviewResponse])
def list_my_interviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return all interviews tied to the current user's email (matches Candidate.email)."""
    candidate = db.query(Candidate).filter(Candidate.email == current_user.email).first()
    if not candidate:
        return []
    interviews = (
        db.query(Interview)
        .filter(Interview.candidate_profile_id == candidate.id)
        .order_by(Interview.created_at.desc())
        .all()
    )
    return [_enrich(i) for i in interviews]


# ── Recruiter: Bulk Create from CSV ────────────────────────────────────────────
@router.post("/bulk")
def bulk_create_interviews(
    background_tasks: BackgroundTasks,
    rows: list = Body(..., embed=False),
    job_id: str = "",
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """
    Create N interviews in one call. `rows` is the request body — a JSON array of:
        [{"email": "...", "name": "...", "phone": "...optional...",
          "resume_text": "...optional...", "skills": [...], "experience_years": 0}]
    `job_id` is a query string param. The route is intentionally permissive —
    invalid rows are skipped and reported back rather than failing the whole batch.
    """
    if not job_id:
        raise HTTPException(status_code=400, detail="job_id required")
    job = db.query(Job).filter(Job.id == job_id, Job.company_id == current_user.company_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if not rows or not isinstance(rows, list):
        raise HTTPException(status_code=400, detail="rows must be a non-empty list")

    created, skipped, errors = [], [], []
    for idx, raw in enumerate(rows):
        try:
            email = (raw.get("email") or "").strip().lower()
            name = (raw.get("name") or "").strip()
            phone = (raw.get("phone") or "").strip() or None
            resume_text = (raw.get("resume_text") or "").strip() or None
            skills = raw.get("skills") or None
            years = raw.get("experience_years") or 0
            if not email or "@" not in email:
                skipped.append({"row": idx + 1, "reason": "invalid email"})
                continue
            if not name or len(name) < 2:
                skipped.append({"row": idx + 1, "reason": "missing name"})
                continue

            candidate = db.query(Candidate).filter(Candidate.email == email).first()
            if not candidate:
                candidate = Candidate(email=email, full_name=name, phone=phone)
                db.add(candidate)
                db.flush()
            # Upsert resume data if provided in the bulk row (came from /parse-resume).
            if resume_text and not candidate.resume_text:
                candidate.resume_text = resume_text[:8000]
            if skills and not candidate.skills:
                candidate.skills = skills
            if years and not candidate.experience_years:
                try:
                    candidate.experience_years = float(years)
                except Exception:
                    pass

            existing = (
                db.query(Interview)
                .filter(Interview.job_id == job.id, Interview.candidate_profile_id == candidate.id)
                .first()
            )
            if existing:
                skipped.append({"row": idx + 1, "email": email, "reason": "already invited to this job"})
                continue

            interview = Interview(
                job_id=job.id,
                candidate_profile_id=candidate.id,
                status=InterviewStatus.questions_generating,
                access_code=_generate_access_code(),
            )
            db.add(interview)
            db.flush()
            created.append({"id": interview.id, "email": email, "name": name, "access_code": interview.access_code})
            # Resume brain first (tasks run sequentially), then question generation
            # — so questions can ground themselves in the freshly built chunks.
            if (candidate.resume_text or "").strip() and (candidate.rag_status or "none") in ("none", "failed"):
                candidate.rag_status = "building"
                from app.services.resume_rag import build_candidate_rag
                background_tasks.add_task(build_candidate_rag, candidate.id)
            background_tasks.add_task(_generate_questions_bg, interview.id)
        except Exception as e:
            errors.append({"row": idx + 1, "error": str(e)})
    db.commit()

    base_link = f"/interview/"  # frontend prefixes with its origin
    return {
        "created": len(created),
        "skipped": len(skipped),
        "errors": len(errors),
        "interviews": [{**c, "link_path": f"{base_link}{c['id']}"} for c in created],
        "skipped_rows": skipped,
        "error_rows": errors,
    }


@router.get("/{interview_id}", response_model=InterviewResponse)
def get_interview(
    interview_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    return _enrich(interview)


# ── Candidate: Access by Token ─────────────────────────────────────────────────
@router.get("/access/{access_token}")
def get_interview_by_token(access_token: str, db: Session = Depends(get_db)):
    interview = db.query(Interview).filter(Interview.access_token == access_token).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Invalid interview link")
    if interview.status == InterviewStatus.completed:
        raise HTTPException(status_code=400, detail="Interview already completed")
    if interview.status == InterviewStatus.cancelled:
        raise HTTPException(status_code=400, detail="Interview cancelled")

    job = interview.job
    candidate = interview.candidate_profile

    return {
        "interview_id": interview.id,
        "job_title": job.title if job else "Interview",
        "company_name": job.company.name if job and job.company else "",
        "candidate_name": candidate.full_name if candidate else "",
        "duration_minutes": job.duration_minutes if job else 45,
        "topics": job.interview_topics if job else [],
        "include_coding": job.include_coding if job else False,
        "status": interview.status,
        "questions_ready": bool(interview.generated_questions),
    }


# ── Candidate: Start Interview ─────────────────────────────────────────────────
@router.post("/start/{interview_id}")
async def start_interview(
    interview_id: str,
    db: Session = Depends(get_db),
):
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    # ONE-TIME LINK: a completed interview can never be re-entered from the same
    # link. If it was ended by mistake, the recruiter has a Reschedule action
    # that re-arms this exact link for a fresh attempt.
    if interview.status == InterviewStatus.completed:
        raise HTTPException(
            status_code=409,
            detail="This interview has already been completed. If it was ended by "
                   "mistake, ask the recruiter to reschedule — the same link will work again.",
        )
    if interview.status == InterviewStatus.cancelled:
        raise HTTPException(status_code=409, detail="This interview was cancelled by the recruiter.")

    job = interview.job
    candidate = interview.candidate_profile

    # ── Assemble the temporary interview BRAIN ─────────────────────────────────
    # The candidate's parsed + chunked resume, loaded into this session only.
    # Assembled fresh here, returned to the client for the live agent's prompt,
    # and NEVER persisted on the interview row — a temporary room for this
    # interview that exists exactly as long as the session does.
    brain_enabled = bool(getattr(job, "enable_resume_brain", True))
    interview_mode = getattr(job, "interview_mode", None) or "ai_interactive"
    brain_context = ""
    if brain_enabled and candidate and candidate.rag_status == "ready":
        from app.services.resume_rag import build_brain_context
        brain_context = build_brain_context(candidate.resume_profile, candidate.resume_chunks, max_chars=4200)

    # Use pre-generated questions if available (background task at interview-create time).
    # Fall back to synchronous generation if they were never produced.
    questions = interview.generated_questions or []
    if not questions:
        if interview_mode == "predefined" and (job.custom_questions or []):
            questions = _questions_from_predefined(job)
        else:
            questions = await ai_service.generate_interview_questions(
                job_title=job.title,
                topics=job.interview_topics or ["General"],
                difficulty=job.difficulty_level or "medium",
                num_questions=job.num_questions or 8,
                include_coding=job.include_coding or False,
                coding_languages=job.coding_languages or ["python"],
                custom_questions=job.custom_questions or [],
                resume_text=candidate.resume_text if candidate else None,
                resume_brain=brain_context or None,
            )

    # Phase 1: friendly untimed intro (canned — no LLM needed, instant).
    first_name = (candidate.full_name.split()[0] if candidate and candidate.full_name else "there")
    topics_text = ", ".join(job.interview_topics or ["your background"])
    intro_message = (
        f"Hi {first_name}, welcome! I'm your AI interviewer today. "
        f"Before we dive into the structured questions for the {job.title} role, "
        f"I'd love to get to know you a little. "
        f"Tell me a bit about yourself — your background, and what excites you about this opportunity."
    )

    # Compute per-question time budget so total interview fits inside job.duration_minutes.
    total_seconds = (job.duration_minutes or 30) * 60
    # Reserve ~3 minutes of the budget for the untimed intro.
    structured_budget = max(total_seconds - 180, 60 * len(questions) if questions else 600)
    per_question_sec = max(60, structured_budget // max(len(questions), 1))

    interview.status = InterviewStatus.in_progress
    interview.started_at = datetime.utcnow()
    interview.generated_questions = questions
    interview.transcript = [{"role": "ai", "content": intro_message, "timestamp": datetime.utcnow().isoformat()}]
    db.commit()

    # TTS for the intro message (browser falls back to speechSynthesis if this is None).
    audio_b64 = None
    audio_bytes = await ai_service.text_to_speech(intro_message)
    if audio_bytes:
        audio_b64 = base64.b64encode(audio_bytes).decode()

    return {
        "questions": questions,
        "intro_message": intro_message,
        "opening_message": intro_message,    # legacy compat for older frontend
        "opening_audio_b64": audio_b64,
        "first_question": questions[0] if questions else None,
        "per_question_sec": per_question_sec,
        "total_seconds": total_seconds,
        "duration_minutes": job.duration_minutes or 30,
        # Interview brain (temporary, per-session — the client feeds this into
        # the live agent's system prompt; it is not stored on the interview).
        "interview_mode": interview_mode,
        "brain_enabled": brain_enabled and bool(brain_context),
        "brain_context": brain_context,
    }


# ── Candidate: Transcribe Audio Chunk (Whisper) ─────────────────────────────
@router.post("/transcribe-chunk")
async def transcribe_chunk(
    interview_id: str = "",
    audio: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Forwards a ~30-second audio chunk to Groq Whisper Large v3 Turbo and returns
    the transcript text. Public (no auth) — candidates may not be logged in.

    Flow: browser MediaRecorder captures 30s of audio → POSTs here as multipart →
    we forward to Groq → return text. Frontend accumulates the chunks into the
    final answer transcript and submits via /submit-audio when the candidate
    finishes the question.

    If STT_PROVIDER != 'groq' or no GROQ_API_KEY, returns 503 so the frontend
    knows to fall back to browser SpeechRecognition.
    """
    import time as _time
    from app.services.cost_tracker import track

    if settings.STT_PROVIDER != "groq" or not settings.GROQ_API_KEY:
        raise HTTPException(status_code=503, detail="Groq STT not configured")

    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio")

    # Domain prompt steers Whisper toward technical interview vocab — meaningfully
    # better recognition of "Kubernetes", "PostgreSQL", "FastAPI", etc.
    # We enrich with the candidate's last partial transcript so Whisper has
    # CONVERSATIONAL CONTEXT for the new chunk (one of the biggest wins for
    # accuracy on technical content).
    base_topics = (
        "Python, JavaScript, TypeScript, Java, React, FastAPI, Django, Node.js, "
        "Kubernetes, Docker, AWS, PostgreSQL, MongoDB, Redis, Kafka, REST APIs, "
        "GraphQL, microservices, system design, data structures, algorithms, "
        "machine learning, MERN stack, CI/CD"
    )
    role_topics = ""
    last_partial = ""
    try:
        if interview_id:
            iv = db.query(Interview).filter(Interview.id == interview_id).first()
            if iv:
                if iv.job and iv.job.interview_topics:
                    role_topics = ", ".join(iv.job.interview_topics[:8])
                # Last candidate utterance — gives Whisper word-boundary context
                if iv.transcript:
                    cand_msgs = [m for m in iv.transcript if m.get("role") == "candidate"]
                    if cand_msgs:
                        last_partial = (cand_msgs[-1].get("content") or "")[:200]
    except Exception:
        pass

    prompt = (
        f"Technical interview for a software engineering role. "
        f"{'Specifically focused on ' + role_topics + '. ' if role_topics else ''}"
        f"Topics may include {base_topics}. "
        f"{('Previous candidate utterance for context: ' + last_partial) if last_partial else ''}"
    ).strip()

    start = _time.time()
    company_id = None
    try:
        if interview_id:
            iv = db.query(Interview).filter(Interview.id == interview_id).first()
            if iv and iv.job:
                company_id = iv.job.company_id
    except Exception:
        pass

    async with httpx.AsyncClient(timeout=30) as client:
        files = {"file": (audio.filename or "chunk.webm", audio_bytes, audio.content_type or "audio/webm")}
        data = {
            "model": settings.GROQ_WHISPER_MODEL,
            "prompt": prompt,
            "response_format": "json",
            "temperature": "0",
            "language": "en",
        }
        try:
            resp = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                files=files, data=data,
            )
        except Exception as e:
            print(f"[whisper] network error: {e}")
            try:
                track(provider="groq", model=settings.GROQ_WHISPER_MODEL, operation="stt",
                      duration_ms=int((_time.time() - start) * 1000),
                      status="error", error_message=str(e)[:500],
                      interview_id=interview_id or None, company_id=company_id)
            except Exception: pass
            raise HTTPException(status_code=502, detail="Whisper upstream error")

    duration_ms = int((_time.time() - start) * 1000)

    if resp.status_code != 200:
        print(f"[whisper] {resp.status_code} {resp.text[:200]}")
        try:
            track(provider="groq", model=settings.GROQ_WHISPER_MODEL, operation="stt",
                  duration_ms=duration_ms,
                  status="error", error_message=f"{resp.status_code} {resp.text[:300]}",
                  interview_id=interview_id or None, company_id=company_id)
        except Exception: pass
        raise HTTPException(status_code=resp.status_code, detail="Whisper request failed")

    payload = resp.json()
    text = (payload.get("text") or "").strip()

    # Cost tracking: Groq Whisper Turbo is ~$0.04/hour. We don't know the exact
    # audio duration here (browser-encoded webm size doesn't map cleanly), so we
    # estimate from the chunk size. ~16 KB/s for webm/opus voice => approx seconds.
    est_audio_sec = max(1, min(60, len(audio_bytes) // 16000))
    cost_usd = round((est_audio_sec / 3600.0) * 0.04, 6)
    try:
        track(provider="groq", model=settings.GROQ_WHISPER_MODEL, operation="stt",
              input_tokens=est_audio_sec,  # we store seconds here for transparency
              output_tokens=len(text) // 4,
              duration_ms=duration_ms, status="ok",
              interview_id=interview_id or None, company_id=company_id)
        # Override the auto-computed cost with the real one (Whisper is priced by audio time, not tokens)
        from app.models.models import ApiCallLog
        from sqlalchemy import desc
        last = db.query(ApiCallLog).order_by(desc(ApiCallLog.created_at)).first()
        if last and last.operation == "stt":
            last.cost_usd = cost_usd
            db.commit()
    except Exception: pass

    return {
        "text": text,
        "audio_sec_estimate": est_audio_sec,
        "duration_ms": duration_ms,
        "cost_usd": cost_usd,
    }


# ── Candidate: Submit Audio Answer ────────────────────────────────────────────
@router.post("/submit-audio")
async def submit_audio(data: SubmitAudioRequest, db: Session = Depends(get_db)):
    interview = db.query(Interview).filter(Interview.id == data.interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    if interview.status == InterviewStatus.completed:
        raise HTTPException(status_code=409, detail="Interview already completed")

    transcript_text = data.transcript_text or ""  # use browser STT text directly

    questions = interview.generated_questions or []
    # COUNT candidate responses BEFORE appending the new one. This is the
    # ground-truth way to figure out where we are in the question flow — much
    # more robust than the previous question_id matching, which failed
    # silently when the frontend sent a missing/mismatched id and returned
    # questions[0] forever (the "same Python question repeating" bug).
    #
    # Mapping (0-indexed):
    #   answered_count_before = 0 -> 1st response is the intro reply,
    #                                 next question to present = questions[0]
    #   answered_count_before = 1 -> just answered questions[0],
    #                                 next = questions[1]
    #   answered_count_before = N -> just answered questions[N-1],
    #                                 next = questions[N]
    answered_count_before = len([
        m for m in (interview.transcript or [])
        if m.get("role") == "candidate"
    ])

    # The "current question" the candidate is being asked is the one that comes
    # right after the count of answered-so-far. For repeat / clarify intents we
    # want to re-state THIS question, not advance.
    current_question_for_repeat = (
        questions[answered_count_before] if answered_count_before < len(questions) else None
    )

    # ── REPEAT / CLARIFY INTENT ──────────────────────────────────────────────
    # If the candidate asks the AI to repeat or clarify, do NOT treat it as
    # their answer. Don't append to the transcript (would inflate the count and
    # skip a real question), don't deduct integrity. Just re-state the question
    # with a friendly prefix and stay on the same step.
    import re as _re
    _lower = (transcript_text or "").strip().lower()
    REPEAT_INTENT_RE = _re.compile(
        r"\b(could\s+you\s+(please\s+)?repeat|"
        r"can\s+you\s+repeat|please\s+repeat|repeat\s+(the\s+)?question|say\s+(that|it)\s+again|"
        r"(i\s+)?didn'?t\s+(get|catch|hear|understand)|"
        r"(i'm\s+)?sorry,?\s+what|come\s+again|"
        r"could\s+you\s+(please\s+)?(elaborate|clarify|rephrase|explain)|"
        r"can\s+you\s+(elaborate|clarify|rephrase|explain)|"
        r"what\s+do\s+you\s+mean)\b",
        _re.IGNORECASE,
    )
    if transcript_text and REPEAT_INTENT_RE.search(_lower) and current_question_for_repeat:
        ai_text = (
            f"Of course. Here it is again — {current_question_for_repeat['text']}"
            if 'elaborate' not in _lower and 'clarify' not in _lower and 'rephrase' not in _lower and 'explain' not in _lower and 'what do you mean' not in _lower
            else f"Sure, let me put it differently. {current_question_for_repeat['text']} Take your time — share any specific projects, tools, or tradeoffs you've worked with."
        )
        # Log it as a meta-event so the report can show the candidate asked for clarification,
        # but DON'T mark it as a candidate answer (would advance the counter).
        meta_log = list(interview.transcript or [])
        meta_log.append({
            "role": "meta",
            "content": f"[candidate asked: {transcript_text}]",
            "timestamp": datetime.utcnow().isoformat(),
        })
        meta_log.append({
            "role": "ai",
            "content": ai_text,
            "timestamp": datetime.utcnow().isoformat(),
        })
        interview.transcript = meta_log
        db.commit()
        audio_b64 = None
        audio_bytes = await ai_service.text_to_speech(ai_text)
        if audio_bytes:
            audio_b64 = base64.b64encode(audio_bytes).decode()
        return {
            "transcript": transcript_text,
            "ai_response": ai_text,
            "audio_b64": audio_b64,
            "action": "retry",
            "next_question": current_question_for_repeat,
        }

    current_q = next((q for q in questions if q.get("id") == data.question_id), None)

    # Update transcript
    t = list(interview.transcript or [])
    if transcript_text:
        t.append({
            "role": "candidate",
            "content": transcript_text,
            "timestamp": datetime.utcnow().isoformat(),
            "question_id": data.question_id,
        })

    # Determine next question by count, not by id match
    next_idx = answered_count_before  # see mapping above
    next_question = questions[next_idx] if 0 <= next_idx < len(questions) else None
    is_last = next_question is None

    # Detect refusal / disengaged answers so the AI doesn't reply
    # "Thank you for that answer" to "nothing" / "i don't know" / "whatever".
    import re as _re
    lower_text = (transcript_text or "").strip().lower()
    is_refusal = (
        len(lower_text) < 5
        or lower_text in {"nothing", "none", "no", "idk", "skip", "pass", "n/a"}
        or bool(_re.search(r"\b(i\s+don'?t\s+know|i\s+do\s+not\s+know|not\s+sure|no\s+idea|whatever)\b", lower_text))
    )

    # Detect when the candidate is ASKING US a question rather than answering.
    # If we don't catch this, the LLM-ack path hallucinates "you've explained X"
    # responses for content the candidate never gave. Critical anti-hallucination guard.
    word_count = len(lower_text.split())
    question_words = bool(_re.search(
        r"\b(what|which|how|why|when|where|who|can\s+you|could\s+you|are\s+you|"
        r"do\s+you|is\s+(this|that|it)|please\s+(repeat|explain|clarify)|"
        r"i\s+(didn'?t|did\s+not)\s+(get|understand|catch|hear)|"
        r"meaning\s+of|exactly\s+asking)\b",
        lower_text,
    ))
    ends_with_question_mark = lower_text.rstrip().endswith("?")
    is_question_back = (
        ends_with_question_mark
        or (question_words and word_count < 20)  # short utterance dominated by a question
    )
    # Gibberish / non-answer signal: very few words, no real content
    is_low_content = word_count < 5 and not is_refusal

    # If the candidate asked us a question instead of answering, DON'T advance
    # the question counter — re-state the current question instead. This stops
    # the LLM from hallucinating "you've explained X" for content that doesn't
    # exist. The previous bug: "what is the meaning of rat" → AI hallucinated
    # "you're familiar with Dockerfile structure".
    if is_question_back and not is_refusal:
        # Pop the candidate message we just appended — they didn't actually answer.
        if t and t[-1].get("role") == "candidate":
            t.pop()
        cur_idx = answered_count_before
        cur_q = questions[cur_idx] if 0 <= cur_idx < len(questions) else None
        if cur_q:
            ai_text = f"Let me re-state that question. {cur_q['text']} Take your time."
            interview.transcript = t + [
                {"role": "meta", "content": f"[candidate asked back: {transcript_text}]", "timestamp": datetime.utcnow().isoformat()},
                {"role": "ai", "content": ai_text, "timestamp": datetime.utcnow().isoformat()},
            ]
            db.commit()
            audio_b64 = None
            audio_bytes = await ai_service.text_to_speech(ai_text)
            if audio_bytes:
                audio_b64 = base64.b64encode(audio_bytes).decode()
            return {
                "transcript": transcript_text,
                "ai_response": ai_text,
                "audio_b64": audio_b64,
                "action": "retry",
                "next_question": cur_q,
            }

    # Build AI response. We branch into paths:
    #   FAST path (no LLM): empty transcript, refusal, low-content, last question
    #   LLM path (interactive): a real answer that needs context-aware ack
    if not transcript_text:
        ai_text = "I didn't catch that. Could you speak clearly and try again?"
        action = "retry"
        next_question_to_send = current_q
    elif is_last:
        ai_text = (
            "Thanks — that's the last question. The recruiter will review your responses shortly."
            if not is_refusal
            else "No problem. That's the last question — we'll wrap up here."
        )
        action = "end_interview"
        next_question_to_send = None
    else:
        # Pick the question text the candidate was just answering — prefer the
        # one stored on the previous AI turn if we can find it, else use the
        # question id lookup.
        question_just_answered = current_q
        if not question_just_answered and answered_count_before > 0 and questions:
            # Use the question they were just on (one before next_idx)
            prev_idx = max(0, answered_count_before - 1)
            question_just_answered = questions[prev_idx] if prev_idx < len(questions) else None

        # FAST paths — don't call the LLM for these. Saves $$$ and prevents
        # the model from hallucinating content the candidate never said.
        if is_refusal:
            ack = "No problem, let's move on."
        elif is_low_content:
            # Very short utterances (gibberish, single words, mishearings) —
            # just acknowledge neutrally without pretending to summarize.
            ack = "Got it."
        else:
            # INTERACTIVE path — call the LLM to write a contextual acknowledgement.
            # We cap it to 1 sentence via the system prompt + temperature 0.3.
            try:
                ack_system = (
                    "You are a professional, calm AI interviewer. The candidate just answered "
                    "a question. Write a SHORT (1 sentence, max 12 words) acknowledgement that "
                    "shows you heard the specific content of their answer — not a generic "
                    "\"thanks for that detail.\" "
                    "\n\nHARD RULES — violation is failure:\n"
                    "1. If the candidate's answer does NOT contain substantive content about the "
                    "question, return EXACTLY 'Got it.' and nothing else. "
                    "Do NOT invent details. Do NOT pretend they explained something. "
                    "Do NOT say 'you've described X' if they did not describe X.\n"
                    "2. If you cannot extract a specific concept they mentioned, return 'Got it.'\n"
                    "3. Never thank them sycophantically. Never repeat their words back verbatim.\n"
                    "4. Return ONLY the ack text — no quotes, no preamble, no JSON.\n\n"
                    "Good examples:\n"
                    "- Answer mentions Redis: 'Got it — caching with Redis makes sense there.'\n"
                    "- Answer mentions idempotency: 'That's a fair point about idempotency.'\n"
                    "- Answer is vague / off-topic: 'Got it.' (literally just that)"
                )
                q_text = (question_just_answered or {}).get("text", "") if question_just_answered else ""
                ack_user = (
                    f"Question asked: {q_text}\n\n"
                    f"Candidate's answer: {transcript_text}\n\n"
                    f"Write your 1-sentence acknowledgement now."
                )
                ack = await ai_service.call_llm(
                    [{"role": "user", "content": ack_user}],
                    system=ack_system,
                    temperature=0.2,
                    operation="conductor_ack",
                    interview_id=interview.id,
                    company_id=job.company_id if (job := interview.job) else None,
                )
                # Detect when the LLM ignored our rules and hallucinated.
                # Words like "you've", "you described", "you explained" are strong
                # signals the model is summarizing fake content. Fall back to neutral.
                low = (ack or "").lower()
                if any(p in low for p in [
                    "you've described", "you described", "you've explained", "you explained",
                    "you provided", "you've provided", "you've shared", "you mentioned",
                    "sounds like you're familiar", "you've clarified", "you clarified",
                    "you highlighted",
                ]):
                    print(f"[conductor] LLM hallucinated content; falling back: {ack!r}")
                    ack = "Got it."
                ack = (ack or "").strip().strip('"').strip("'")
                # Defensive: keep it short. If the model went long, truncate to first sentence.
                if len(ack) > 140:
                    ack = ack.split(".")[0].strip() + "."
                if not ack or len(ack) < 4:
                    ack = "Got it."
            except Exception as e:
                print(f"[conductor] LLM ack failed, using canned: {e}")
                ack = ["Got it.", "Thanks for that.", "Understood."][answered_count_before % 3]

        ai_text = f"{ack} Next — {next_question['text']}"
        action = "next_question"
        next_question_to_send = next_question

    t.append({
        "role": "ai",
        "content": ai_text,
        "timestamp": datetime.utcnow().isoformat(),
    })
    interview.transcript = t
    db.commit()

    # TTS
    audio_b64 = None
    audio_bytes = await ai_service.text_to_speech(ai_text)
    if audio_bytes:
        audio_b64 = base64.b64encode(audio_bytes).decode()

    return {
        "transcript": transcript_text,
        "ai_response": ai_text,
        "audio_b64": audio_b64,
        "action": action,
        "next_question": next_question_to_send,
    }


# ── Candidate: Submit Code ─────────────────────────────────────────────────────
@router.post("/submit-code")
async def submit_code(data: SubmitCodeRequest, db: Session = Depends(get_db)):
    interview = db.query(Interview).filter(Interview.id == data.interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    # Store code submission
    submissions = list(interview.code_submissions or [])
    submissions.append({
        "question_id": data.question_id,
        "language": data.language,
        "code": data.code,
        "timestamp": datetime.utcnow().isoformat(),
    })
    interview.code_submissions = submissions

    # Add to transcript
    t = list(interview.transcript or [])
    t.append({
        "role": "candidate",
        "content": f"[Code submission in {data.language}]\n```{data.language}\n{data.code}\n```",
        "message_type": "code",
        "question_id": data.question_id,
        "timestamp": datetime.utcnow().isoformat(),
    })
    interview.transcript = t
    db.commit()

    # AI feedback on code
    ai_feedback = await ai_service.call_llm(
        [{"role": "user", "content": f"Briefly review this {data.language} code (2-3 sentences, conversational):\n```\n{data.code}\n```"}],
        system="You are a friendly technical interviewer reviewing code. Be brief and encouraging.",
        temperature=0.5,
    )

    audio_b64 = None
    audio_bytes = await ai_service.text_to_speech(ai_feedback)
    if audio_bytes:
        audio_b64 = base64.b64encode(audio_bytes).decode()

    return {"ai_feedback": ai_feedback, "audio_b64": audio_b64}


# ── Cheat Detection Flag ───────────────────────────────────────────────────────
@router.post("/cheat-flag")
def report_cheat_flag(data: CheatFlagRequest, db: Session = Depends(get_db)):
    interview = db.query(Interview).filter(Interview.id == data.interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    flags = list(interview.cheat_flags or [])
    flag = {
        "flag_type": data.flag_type,
        "severity": data.severity,
        "details": data.details,
        "timestamp": data.timestamp or datetime.utcnow().timestamp(),
    }
    flags.append(flag)
    interview.cheat_flags = flags

    # Deduct from integrity score.
    # BUG FIX: `interview.integrity_score or 100` treats 0 as falsy and resets to 100, so once
    # the score hits zero a deduction would refill it. Use an explicit None check instead.
    deductions = {"low": 2, "medium": 5, "high": 15}
    current = interview.integrity_score if interview.integrity_score is not None else 100.0
    interview.integrity_score = max(0.0, current - deductions.get(data.severity, 5))

    # Track specific counters
    if data.flag_type == "tab_switch":
        interview.tab_switches = (interview.tab_switches or 0) + 1
    elif data.flag_type == "multiple_faces":
        interview.multiple_faces_count = (interview.multiple_faces_count or 0) + 1

    # Auto-terminate the interview if integrity collapses below the job's threshold
    # (default 50; recruiter can override per-job via Job.integrity_threshold).
    job = interview.job
    threshold = (job.integrity_threshold if job and getattr(job, "integrity_threshold", None) is not None else 50)
    auto_terminate_enabled = bool(getattr(job, "enable_auto_terminate", True)) if job else True
    auto_ended = False
    if (
        auto_terminate_enabled
        and interview.status == InterviewStatus.in_progress
        and interview.integrity_score < threshold
    ):
        interview.status = InterviewStatus.completed
        interview.ended_at = datetime.utcnow()
        if interview.started_at:
            interview.duration_seconds = int((interview.ended_at - interview.started_at).total_seconds())
        interview.end_reason = "integrity_threshold"
        interview.end_reason_detail = (
            f"Integrity score ({interview.integrity_score:.0f}%) fell below the configured threshold ({threshold}%). "
            f"Auto-terminate is enabled for this job."
        )
        auto_ended = True

    db.commit()
    return {
        "integrity_score": interview.integrity_score,
        "flags_count": len(flags),
        "auto_ended": auto_ended,
        "threshold": threshold,
        "face_check_interval_sec": int(getattr(job, "face_check_interval_sec", 60) or 60) if job else 60,
    }


# ── End Interview + Score ──────────────────────────────────────────────────────
# ── Candidate: Sync live-agent transcript ─────────────────────────────────────
@router.post("/agent-transcript")
def sync_agent_transcript(data: AgentTranscriptRequest, db: Session = Depends(get_db)):
    """
    Persist the conversation transcript captured client-side by the live voice
    agent (the voice.foliofyx.in WebSocket runs STT + LLM + TTS in the browser,
    so the backend never sees the turns as they happen).

    We OVERWRITE interview.transcript with the normalized message list. The
    frontend holds the authoritative transcript and re-sends the full array
    (idempotent), typically after every completed turn and once more right
    before /end. This keeps end-of-interview scoring — which reads
    interview.transcript — working unchanged in live-agent mode.

    Public (no auth): candidates accessing via a code are not logged in.
    """
    interview = db.query(Interview).filter(Interview.id == data.interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    # A completed interview is closed — a stale tab must not overwrite its transcript.
    if interview.status == InterviewStatus.completed:
        raise HTTPException(status_code=409, detail="Interview already completed")

    # Normalize roles to the shape the scorer expects: candidate answers must be
    # role "candidate" (or "user"), AI turns role "ai". The frontend may send
    # "user"/"agent" — map them here so score_interview reads them correctly.
    role_map = {"user": "candidate", "candidate": "candidate", "ai": "ai", "agent": "ai"}
    normalized = []
    for m in (data.messages or []):
        content = (m.content or "").strip()
        if not content:
            continue
        normalized.append({
            "role": role_map.get((m.role or "").lower(), "candidate"),
            "content": content,
            "timestamp": m.timestamp or datetime.utcnow().isoformat(),
            **({"question_id": m.question_id} if m.question_id else {}),
        })

    interview.transcript = normalized
    # First sync of a live-agent interview → mark it in progress if it isn't already.
    if interview.status == InterviewStatus.scheduled:
        interview.status = InterviewStatus.in_progress
        if not interview.started_at:
            interview.started_at = datetime.utcnow()
    db.commit()

    candidate_turns = sum(1 for m in normalized if m["role"] == "candidate")
    return {"ok": True, "message_count": len(normalized), "candidate_turns": candidate_turns}


@router.post("/end/{interview_id}")
async def end_interview(
    interview_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    reason: Optional[str] = None,
    detail: Optional[str] = None,
):
    """End an interview. The reason + detail are written to the report so the
    candidate and recruiter both see WHY the interview ended (not a silent cut).
    Reason vocabulary:
       completed_all_questions | total_time_expired | candidate_ended_early |
       integrity_threshold (set by cheat-flag path) | abandoned | system_error
    """
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    # Don't overwrite an already-set reason (e.g. integrity_threshold from cheat-flag)
    if not interview.end_reason and reason:
        interview.end_reason = reason
        interview.end_reason_detail = detail or {
            "completed_all_questions": "Candidate finished every scheduled question.",
            "total_time_expired": "Total interview time reached the configured cap.",
            "candidate_ended_early": "Candidate clicked End Interview before completing all questions.",
            "abandoned": "Candidate left the interview without ending it cleanly.",
            "system_error": "An unexpected system error ended the session.",
        }.get(reason, "")

    interview.status = InterviewStatus.completed
    interview.ended_at = datetime.utcnow()
    if interview.started_at:
        interview.duration_seconds = int((interview.ended_at - interview.started_at).total_seconds())
    # Flip hiring decision to "in_review" so recruiters see it's awaiting their call.
    if not interview.hire_decision or interview.hire_decision == "pending":
        interview.hire_decision = "in_review"
    db.commit()

    # Score in background
    background_tasks.add_task(_score_and_report, interview_id)

    return {"message": "Interview completed. Report being generated.", "interview_id": interview_id}


# ── Public: Access interview by 6-digit code (no auth) ────────────────────────
@router.post("/access-by-code")
def access_interview_by_code(
    interview_id: str = Body(..., embed=True),
    code: str = Body(..., embed=True),
    db: Session = Depends(get_db),
):
    """Public endpoint — a candidate types the code their recruiter shared and
    we return enough info to render the interview page. The 6-digit code is the
    only secret; we don't require login. Code is constant-time-compared to
    avoid timing attacks (even though the cost of brute force at 6 digits is low,
    let's not make it easier)."""
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview or not interview.access_code:
        raise HTTPException(status_code=404, detail="Interview not found")
    if not secrets.compare_digest((code or "").strip(), interview.access_code):
        raise HTTPException(status_code=403, detail="Invalid access code")
    # Return the same enrichment as /access/{token} — the interview page
    # already knows how to consume this shape.
    return _enrich(interview)


# ── Recruiter: Reschedule (re-arm a completed interview's link) ────────────────
@router.post("/{interview_id}/reschedule")
def reschedule_interview(
    interview_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """
    Re-arm a completed/cancelled interview for a FRESH attempt on the SAME link.
    Use case: the interview was ended by mistake (accidental click, browser
    crash, integrity false-positive). Everything from the previous attempt is
    reset — transcript, scores, integrity, cheat flags, end reason, decision —
    while the link, access code, candidate, job and generated questions are kept
    so the candidate can simply reopen the same URL and start over.
    """
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    job = interview.job
    if job and job.company_id != current_user.company_id:
        raise HTTPException(status_code=403, detail="Not your interview")
    if interview.status not in (InterviewStatus.completed, InterviewStatus.cancelled, InterviewStatus.no_show):
        raise HTTPException(status_code=400, detail="Only a completed, cancelled or no-show interview can be rescheduled")

    # Reset the attempt — keep identity (link, code, candidate, job, questions, JD match)
    interview.status = InterviewStatus.questions_ready if interview.generated_questions else InterviewStatus.scheduled
    interview.started_at = None
    interview.ended_at = None
    interview.duration_seconds = None
    interview.transcript = []
    interview.code_submissions = []
    interview.overall_score = None
    interview.topic_scores = {}
    interview.communication_score = None
    interview.technical_score = None
    interview.confidence_score = None
    interview.ai_recommendation = None
    interview.ai_summary = None
    interview.strengths = []
    interview.weaknesses = []
    interview.detailed_feedback = {}
    interview.cheat_flags = []
    interview.integrity_score = 100.0
    interview.tab_switches = 0
    interview.multiple_faces_count = 0
    interview.suspicious_audio_events = 0
    interview.end_reason = None
    interview.end_reason_detail = None
    interview.report_url = None
    interview.hire_decision = "pending"
    interview.decision_note = None
    interview.decided_at = None
    db.commit()
    return {
        "message": "Interview rescheduled — the same link and access code work again for a fresh attempt.",
        "interview_id": interview.id,
        "status": interview.status.value if hasattr(interview.status, "value") else str(interview.status),
        "access_code": interview.access_code,
    }


# ── Recruiter: Regenerate access code ─────────────────────────────────────────
@router.post("/{interview_id}/regenerate-code")
def regenerate_access_code(
    interview_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Generates a fresh 6-digit code. Old code stops working immediately."""
    interview = db.query(Interview).filter(Interview.id == interview_id).first()
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")
    # Company scope check
    job = interview.job
    if job and job.company_id != current_user.company_id:
        raise HTTPException(status_code=403, detail="Not your interview")
    interview.access_code = _generate_access_code()
    db.commit()
    return {"id": interview.id, "access_code": interview.access_code}


# ── Recruiter: Update hiring decision ──────────────────────────────────────────
ALLOWED_DECISIONS = {"pending", "in_review", "in_process", "accepted", "rejected"}


@router.patch("/{interview_id}/decision")
def update_hire_decision(
    interview_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    """Set the hiring decision for an interview. Body: {"decision": "...", "note": "optional"}."""
    decision = (payload.get("decision") or "").strip().lower()
    if decision not in ALLOWED_DECISIONS:
        raise HTTPException(
            status_code=400,
            detail=f"decision must be one of: {sorted(ALLOWED_DECISIONS)}",
        )

    interview = (
        db.query(Interview)
        .join(Job, Interview.job_id == Job.id)
        .filter(Interview.id == interview_id, Job.company_id == current_user.company_id)
        .first()
    )
    if not interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    interview.hire_decision = decision
    interview.decision_note = payload.get("note")
    interview.decided_at = datetime.utcnow() if decision not in ("pending", "in_review") else None
    db.commit()
    return {
        "interview_id": interview.id,
        "hire_decision": interview.hire_decision,
        "decision_note": interview.decision_note,
        "decided_at": interview.decided_at,
    }


async def _score_and_report(interview_id: str):
    """Background task: score interview and generate PDF."""
    from app.core.database import SessionLocal
    db = SessionLocal()
    try:
        interview = db.query(Interview).filter(Interview.id == interview_id).first()
        if not interview:
            return

        job = interview.job
        candidate = interview.candidate_profile

        # AI scoring
        scores = await ai_service.score_interview(
            job_title=job.title if job else "Position",
            topics=job.interview_topics if job else [],
            transcript=interview.transcript or [],
            questions=interview.generated_questions or [],
            rubric=job.rubric if job else {},
            resume_text=candidate.resume_text if candidate else None,
        )

        # Update interview with scores. The scoring layer guarantees these keys exist,
        # but defaults stay in place as a last safety net.
        interview.overall_score = scores.get("overall_score", 50)
        interview.technical_score = scores.get("technical_score", 50)
        interview.communication_score = scores.get("communication_score", 50)
        interview.confidence_score = scores.get("confidence_score", 50)
        interview.topic_scores = scores.get("topic_scores", {})
        interview.ai_recommendation = scores.get("ai_recommendation", "maybe")
        ai_summary = scores.get("ai_summary", "")
        # Mark fallback-scored interviews so the recruiter UI can flag them.
        if scores.get("_fallback"):
            ai_summary = f"[Estimated from transcript signal — LLM scoring unavailable] {ai_summary}"
        interview.ai_summary = ai_summary
        interview.strengths = scores.get("strengths", [])
        interview.weaknesses = scores.get("weaknesses", [])
        interview.detailed_feedback = scores.get("detailed_feedback", {})
        db.commit()

        # Generate PDF
        report_path = generate_report(
            interview_id=interview_id,
            candidate_name=candidate.full_name if candidate else "Candidate",
            candidate_email=candidate.email if candidate else "",
            job_title=job.title if job else "Position",
            company_name=job.company.name if job and job.company else "",
            started_at=interview.started_at,
            ended_at=interview.ended_at,
            duration_seconds=interview.duration_seconds,
            overall_score=interview.overall_score or 0,
            technical_score=interview.technical_score or 0,
            communication_score=interview.communication_score or 0,
            confidence_score=interview.confidence_score or 0,
            topic_scores=interview.topic_scores or {},
            ai_recommendation=interview.ai_recommendation or "maybe",
            ai_summary=interview.ai_summary or "",
            strengths=interview.strengths or [],
            weaknesses=interview.weaknesses or [],
            detailed_feedback=interview.detailed_feedback or {},
            cheat_flags=interview.cheat_flags or [],
            integrity_score=interview.integrity_score or 100,
            tab_switches=interview.tab_switches or 0,
            multiple_faces_count=interview.multiple_faces_count or 0,
            transcript=interview.transcript or [],
        )

        interview.report_url = report_path
        db.commit()
        print(f"Report generated: {report_path}")

    except Exception as e:
        print(f"Scoring error: {e}")
    finally:
        db.close()


# ── Background: pre-generate questions at interview-create time ────────────────
def _questions_from_predefined(job: Job) -> list:
    """Build the question list directly from the recruiter's custom_questions —
    zero LLM cost, exact wording preserved. Types are inferred heuristically so
    coding questions still open the editor."""
    import re as _re
    CODE_RE = _re.compile(r"^\s*(write|implement|code|build|given\b.*write)", _re.IGNORECASE)
    BEHAV_RE = _re.compile(r"\b(tell me about a time|describe a situation|have you ever)\b", _re.IGNORECASE)
    primary_lang = ((job.coding_languages or ["python"])[0]).lower()
    starters = {"python": "# write your solution here\n", "javascript": "// write your solution here\n",
                "typescript": "// write your solution here\n", "java": "// write your solution here\n"}
    out = []
    topics = job.interview_topics or ["General"]
    for i, text in enumerate(job.custom_questions or []):
        text = (text or "").strip()
        if not text:
            continue
        is_code = bool(CODE_RE.match(text)) and (job.include_coding or False)
        qtype = "coding" if is_code else ("behavioral" if BEHAV_RE.search(text) else "verbal")
        out.append({
            "id": f"q{i + 1}",
            "text": text,
            "topic": topics[i % len(topics)],
            "type": qtype,
            "difficulty": (job.difficulty_level.value if hasattr(job.difficulty_level, "value") else str(job.difficulty_level or "medium")),
            "expected_points": [],
            "follow_ups": [],
            "coding_starter": ({primary_lang: starters.get(primary_lang, "// write your solution here\n")} if is_code else None),
        })
    return out


async def _generate_questions_bg(interview_id: str):
    """Generate interview questions in the background so the candidate gets an instant start."""
    from app.core.database import SessionLocal
    db = SessionLocal()
    try:
        interview = db.query(Interview).filter(Interview.id == interview_id).first()
        if not interview:
            print(f"_generate_questions_bg: interview {interview_id} not found")
            return

        job = interview.job
        candidate = interview.candidate_profile
        if not job:
            interview.status = InterviewStatus.questions_failed
            db.commit()
            return

        # ── Predefined mode: the recruiter's questions verbatim, no LLM ───────
        if (getattr(job, "interview_mode", None) or "ai_interactive") == "predefined" and (job.custom_questions or []):
            questions = _questions_from_predefined(job)
            interview.generated_questions = questions
            interview.status = InterviewStatus.questions_ready
            db.commit()
            print(f"_generate_questions_bg: {interview_id} -> {len(questions)} predefined questions (no LLM)")
            return

        # ── AI-interactive mode: brain-grounded generation ─────────────────────
        # Use the structured resume brain when the candidate's RAG is ready —
        # dramatically better personalization than a raw text slice.
        resume_brain = None
        if candidate and getattr(job, "enable_resume_brain", True) and (candidate.rag_status == "ready"):
            from app.services.resume_rag import build_brain_context
            resume_brain = build_brain_context(candidate.resume_profile, candidate.resume_chunks, max_chars=3500)

        print(f"_generate_questions_bg: starting LLM question generation for {interview_id}"
              f" (brain={'yes' if resume_brain else 'no'})")
        questions = await ai_service.generate_interview_questions(
            job_title=job.title,
            topics=job.interview_topics or ["General"],
            difficulty=job.difficulty_level or "medium",
            num_questions=job.num_questions or 8,
            include_coding=job.include_coding or False,
            coding_languages=job.coding_languages or ["python"],
            custom_questions=job.custom_questions or [],
            resume_text=candidate.resume_text if candidate else None,
            resume_brain=resume_brain,
        )

        interview.generated_questions = questions
        interview.status = InterviewStatus.questions_ready if questions else InterviewStatus.questions_failed
        db.commit()
        print(f"_generate_questions_bg: {interview_id} -> {len(questions)} questions ready")
    except Exception as e:
        print(f"_generate_questions_bg error: {e!r}")  # repr — ReadTimeout's str() is empty
        try:
            interview = db.query(Interview).filter(Interview.id == interview_id).first()
            if interview:
                interview.status = InterviewStatus.questions_failed
                db.commit()
        except Exception:
            pass
    finally:
        db.close()


def _enrich(interview: Interview) -> InterviewResponse:
    from app.schemas.schemas import InterviewResponse, JobResponse, CandidateResponse
    data = InterviewResponse.model_validate(interview)
    if interview.job:
        data.job = JobResponse.model_validate(interview.job)
    if interview.candidate_profile:
        data.candidate_profile = CandidateResponse.model_validate(interview.candidate_profile)
    return data
