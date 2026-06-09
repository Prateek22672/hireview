"""
Public demo interview — no auth, no DB writes (other than usage tracking).

Everything ephemeral. The browser holds the state and the transcript; we just
provide three LLM-powered endpoints:

  POST /demo/questions      — given role + topics + optional resume → questions[]
  POST /demo/transcribe     — proxy a 30s audio chunk to Groq Whisper
  POST /demo/score          — given full transcript → scored report

The candidate's full session lives in localStorage on their device. We never
persist Interview, Candidate, or User rows. The Insights/Usage page WILL show
LLM cost rows tagged with operation="demo_*" so the recruiter can see what
demo traffic is costing.
"""
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Body, UploadFile, File, HTTPException
from pydantic import BaseModel, Field
import httpx
import time

from app.services import ai_service
from app.core.config import settings

router = APIRouter()


# ── Schemas ───────────────────────────────────────────────────────────────────
class DemoQuestionsRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=120)
    topics: List[str] = Field(default_factory=list)
    difficulty: str = "medium"            # easy | medium | hard | expert
    num_questions: int = 6                # smaller for a demo
    include_coding: bool = False          # off by default — demo is voice-only
    resume_text: Optional[str] = None     # optional


class DemoScoreRequest(BaseModel):
    name: str
    role: str
    topics: List[str] = Field(default_factory=list)
    transcript: List[Dict[str, Any]]      # [{"role": "ai"|"candidate", "content": "..."}]
    questions: List[Dict[str, Any]]


# ── 1. Generate questions ─────────────────────────────────────────────────────
@router.post("/questions")
async def demo_questions(body: DemoQuestionsRequest):
    """Generate a short, demo-grade question set. Capped at 8 questions to keep
    the demo short and cheap (~$0.005 per demo run on Groq)."""
    n = max(3, min(8, body.num_questions))
    topics = body.topics or ["general software engineering", "communication"]
    try:
        questions = await ai_service.generate_interview_questions(
            job_title=body.role,
            topics=topics,
            difficulty=body.difficulty,
            num_questions=n,
            include_coding=body.include_coding,
            coding_languages=["python"] if body.include_coding else [],
            resume_text=(body.resume_text or "")[:2000] or None,
            custom_questions=[],
        )
    except Exception as e:
        print(f"[demo] question gen failed: {e}")
        raise HTTPException(status_code=502, detail="Question generation failed")

    # Strip internal-only fields (expected_points, follow_ups) — candidate-facing only
    safe_qs = []
    for q in (questions or []):
        if not isinstance(q, dict): continue
        safe_qs.append({
            "id": q.get("id"),
            "text": q.get("text"),
            "topic": q.get("topic"),
            "type": q.get("type", "verbal"),
            "difficulty": q.get("difficulty", "medium"),
            "coding_starter": q.get("coding_starter"),
        })
    return {"questions": safe_qs[:n]}


# ── 2. Transcribe audio chunk (Whisper proxy) ─────────────────────────────────
@router.post("/transcribe")
async def demo_transcribe(audio: UploadFile = File(...)):
    """30s audio chunk → Whisper Large v3 Turbo → text. Falls back to 503 if
    Groq STT not configured — frontend then uses browser SpeechRecognition."""
    if settings.STT_PROVIDER != "groq" or not settings.GROQ_API_KEY:
        raise HTTPException(status_code=503, detail="Groq STT not configured")

    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio")

    prompt = (
        "Technical interview demo. Topics may include software engineering, "
        "data structures, system design, communication, problem solving, "
        "Python, JavaScript, React, FastAPI, Kubernetes, Docker, PostgreSQL."
    )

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
            print(f"[demo whisper] network: {e}")
            raise HTTPException(status_code=502, detail="Whisper upstream error")

    if resp.status_code != 200:
        print(f"[demo whisper] {resp.status_code} {resp.text[:200]}")
        raise HTTPException(status_code=resp.status_code, detail="Whisper request failed")
    return {"text": (resp.json().get("text") or "").strip()}


# ── 3. Score the full transcript ──────────────────────────────────────────────
@router.post("/score")
async def demo_score(body: DemoScoreRequest):
    """Send the full transcript to the LLM and get back a scored report. Uses
    a rubric-style system prompt that mirrors the real scoring path but cheaper
    (smaller context, no DB writes)."""
    # Build a clean candidate-only utterance list for the LLM
    qa_lines: List[str] = []
    for q in body.questions:
        qa_lines.append(f"Q: {q.get('text','')}")
    for m in body.transcript:
        role = m.get("role")
        content = (m.get("content") or "").strip()
        if not content: continue
        if role == "candidate":
            qa_lines.append(f"CANDIDATE: {content}")
        elif role == "ai":
            qa_lines.append(f"INTERVIEWER: {content}")

    convo = "\n".join(qa_lines)[:8000]

    system = (
        "You are a strict but fair AI hiring evaluator. Score this DEMO interview "
        "transcript honestly. Return ONLY valid JSON with this exact shape:\n\n"
        "{\n"
        '  "overall_score": <0-100>,\n'
        '  "technical_score": <0-100>,\n'
        '  "communication_score": <0-100>,\n'
        '  "confidence_score": <0-100>,\n'
        '  "recommendation": "strong_hire" | "hire" | "no_hire" | "strong_no_hire",\n'
        '  "summary": "<3 sentence summary>",\n'
        '  "strengths": ["...", "..."],\n'
        '  "weaknesses": ["...", "..."],\n'
        '  "topic_breakdown": {"<topic>": <0-100>, ...},\n'
        '  "next_steps": "<one sentence: what should this candidate study next?>"\n'
        "}\n\n"
        "RUBRIC:\n"
        "- Score real engagement and substance, NOT politeness.\n"
        "- Empty / refusal / one-word answers = very low (10-30).\n"
        "- Gibberish or clarification questions in place of answers = low (15-35).\n"
        "- Vague hand-wavy answers without specifics = medium-low (40-55).\n"
        "- Concrete answers with specific tools, tradeoffs, examples = high (70-90).\n"
        "- Demonstrably wrong = low (25-45).\n"
        "Never sugarcoat. A weak candidate should clearly see they were weak."
    )

    user = (
        f"Candidate: {body.name}\n"
        f"Role: {body.role}\n"
        f"Topics: {', '.join(body.topics) or 'general'}\n\n"
        f"FULL TRANSCRIPT:\n{convo}\n\n"
        f"Return ONLY the JSON object now."
    )

    try:
        raw = await ai_service.call_llm(
            [{"role": "user", "content": user}],
            system=system,
            temperature=0.2,
            operation="demo_score",
        )
        report = ai_service._extract_json(raw) or {}
    except Exception as e:
        print(f"[demo] scoring failed: {e}")
        raise HTTPException(status_code=502, detail="Scoring failed")

    # Defensive defaults so the frontend never crashes on missing fields
    report.setdefault("overall_score", 0)
    report.setdefault("technical_score", 0)
    report.setdefault("communication_score", 0)
    report.setdefault("confidence_score", 0)
    report.setdefault("recommendation", "no_hire")
    report.setdefault("summary", "")
    report.setdefault("strengths", [])
    report.setdefault("weaknesses", [])
    report.setdefault("topic_breakdown", {})
    report.setdefault("next_steps", "")
    report["generated_at"] = int(time.time())
    return report
