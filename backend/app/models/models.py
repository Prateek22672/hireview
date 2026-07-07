from sqlalchemy import (
    Column, String, Integer, Float, Boolean, DateTime, Text,
    ForeignKey, JSON, Enum as SAEnum
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import uuid
import enum
from app.core.database import Base


def gen_uuid():
    return str(uuid.uuid4())


class UserRole(str, enum.Enum):
    admin = "admin"
    recruiter = "recruiter"
    candidate = "candidate"


class InterviewStatus(str, enum.Enum):
    scheduled = "scheduled"
    questions_generating = "questions_generating"
    questions_ready = "questions_ready"
    questions_failed = "questions_failed"
    in_progress = "in_progress"
    completed = "completed"
    cancelled = "cancelled"
    no_show = "no_show"


class DifficultyLevel(str, enum.Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"
    expert = "expert"


# ── User ──────────────────────────────────────────────────────────────────────
class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=gen_uuid)
    email = Column(String, unique=True, nullable=False, index=True)
    hashed_password = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    role = Column(SAEnum(UserRole), default=UserRole.candidate, nullable=False)
    is_active = Column(Boolean, default=True)
    avatar_url = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    company_id = Column(String, ForeignKey("companies.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    company = relationship("Company", back_populates="users")
    jobs_created = relationship("Job", back_populates="recruiter")
    interviews_as_candidate = relationship("Interview", back_populates="candidate", foreign_keys="Interview.candidate_id")


# ── Company ───────────────────────────────────────────────────────────────────
class Company(Base):
    __tablename__ = "companies"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String, nullable=False)
    logo_url = Column(String, nullable=True)
    domain = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    users = relationship("User", back_populates="company")
    jobs = relationship("Job", back_populates="company")


# ── Job ───────────────────────────────────────────────────────────────────────
class Job(Base):
    __tablename__ = "jobs"

    id = Column(String, primary_key=True, default=gen_uuid)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    department = Column(String, nullable=True)
    company_id = Column(String, ForeignKey("companies.id"), nullable=False)
    recruiter_id = Column(String, ForeignKey("users.id"), nullable=False)
    is_active = Column(Boolean, default=True)

    # Interview configuration
    interview_topics = Column(JSON, default=list)       # ["Python", "System Design", "SQL"]
    difficulty_level = Column(SAEnum(DifficultyLevel), default=DifficultyLevel.medium)
    duration_minutes = Column(Integer, default=45)
    num_questions = Column(Integer, default=8)
    include_coding = Column(Boolean, default=True)
    coding_languages = Column(JSON, default=list)       # ["python", "javascript"]
    custom_questions = Column(JSON, default=list)       # recruiter-defined questions
    use_resume_questions = Column(Boolean, default=True)
    rubric = Column(JSON, default=dict)                 # scoring criteria per topic

    # Integrity / proctoring config (per-job, set by recruiter)
    integrity_threshold = Column(Integer, default=50)   # auto-end interview if score drops below this
    enable_auto_terminate = Column(Boolean, default=True)
    face_check_interval_sec = Column(Integer, default=30)   # 30s default — was 60, too forgiving

    # Per-question time cap. Once exceeded the candidate is auto-advanced (the AI nudges them first).
    per_question_seconds = Column(Integer, default=300)     # 5 min default — was 3, too short for thoughtful answers
    # Idle-nudge thresholds — how long of total silence before the AI prompts the candidate.
    idle_nudge_seconds = Column(Integer, default=90)        # "are you there?" after 1.5 min of silence
    idle_skip_seconds = Column(Integer, default=300)        # offer to skip only after 5 min of total silence

    # AI avatar style shown to the candidate. "orb" is the default (gradient sphere),
    # "none" hides any AI representation, "face_male"/"face_female" reserved for a
    # future video-avatar integration (D-ID / HeyGen).
    ai_avatar_style = Column(String, default="orb")
    # Proctoring: detect phones / second devices in the camera frame using browser-side
    # COCO-SSD object detection. Off by default — it's GPU-intensive on low-end laptops.
    enable_phone_detection = Column(Boolean, default=False)

    # Public listing — when True, this job appears on /jobs and anyone can apply.
    # Recruiters who want a strictly-invited flow turn this off; they still get
    # the bulk-import + per-candidate Schedule link buttons.
    is_publicly_listed = Column(Boolean, default=True)

    # ── Interview mode (recruiter-selectable) ─────────────────────────────────
    # "ai_interactive" — the AI conducts a dynamic conversation. With
    #                    enable_resume_brain it is loaded with the candidate's
    #                    parsed+chunked resume ("brain") and asks questions
    #                    grounded in their actual work.
    # "predefined"     — the AI asks ONLY the recruiter's custom_questions,
    #                    in order, with minimal adaptation.
    interview_mode = Column(String, default="ai_interactive")
    # Load the candidate's resume RAG data into a temporary per-interview brain.
    enable_resume_brain = Column(Boolean, default=True)


# ── Add to Interview later (this column is added on the Interview class below;
#    the duplicate-looking placement here is just to group new fields in main.py
#    auto-migration. The real column lives on Interview).

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    company = relationship("Company", back_populates="jobs")
    recruiter = relationship("User", back_populates="jobs_created")
    interviews = relationship("Interview", back_populates="job")


# ── Candidate ─────────────────────────────────────────────────────────────────
class Candidate(Base):
    __tablename__ = "candidates"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=True)
    email = Column(String, nullable=False, index=True)
    full_name = Column(String, nullable=False)
    phone = Column(String, nullable=True)
    resume_url = Column(String, nullable=True)
    resume_text = Column(Text, nullable=True)   # extracted text for AI
    linkedin_url = Column(String, nullable=True)
    skills = Column(JSON, default=list)
    experience_years = Column(Float, default=0)

    # ── RAG (resume intelligence) ─────────────────────────────────────────────
    # resume_profile: LLM-structured resume — {headline, summary, skills{...},
    #   experience[], projects[], education[], certifications[], achievements[]}
    # resume_chunks: section-aware retrieval chunks — [{id, section, title,
    #   content, keywords[], weight, embedding?}]. Small per candidate (8-25),
    #   so JSON storage beats a join table here.
    # rag_status: "none" | "building" | "ready" | "failed"
    resume_profile = Column(JSON, nullable=True)
    resume_chunks = Column(JSON, nullable=True)
    rag_status = Column(String, default="none")
    rag_updated_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    interviews = relationship("Interview", back_populates="candidate_profile")


# ── Interview ─────────────────────────────────────────────────────────────────
class Interview(Base):
    __tablename__ = "interviews"

    id = Column(String, primary_key=True, default=gen_uuid)
    job_id = Column(String, ForeignKey("jobs.id"), nullable=False)
    candidate_id = Column(String, ForeignKey("users.id"), nullable=True)
    candidate_profile_id = Column(String, ForeignKey("candidates.id"), nullable=True)

    status = Column(SAEnum(InterviewStatus), default=InterviewStatus.scheduled)
    scheduled_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    duration_seconds = Column(Integer, nullable=True)

    # Access
    access_token = Column(String, unique=True, default=gen_uuid)  # for candidate link
    # 6-digit human-friendly access code. Lets the candidate open the interview
    # without being logged in — they just type the code on the interview URL.
    # Regenerable by the recruiter at any time.
    access_code = Column(String(8), index=True)
    invite_email_sent = Column(Boolean, default=False)

    # AI generated content
    generated_questions = Column(JSON, default=list)    # [{id, text, topic, type, difficulty}]
    transcript = Column(JSON, default=list)             # [{role, text, timestamp}]
    code_submissions = Column(JSON, default=list)       # [{question_id, language, code, result}]

    # Scoring
    overall_score = Column(Float, nullable=True)        # 0-100
    topic_scores = Column(JSON, default=dict)           # {topic: score}
    communication_score = Column(Float, nullable=True)
    technical_score = Column(Float, nullable=True)
    confidence_score = Column(Float, nullable=True)
    ai_recommendation = Column(String, nullable=True)   # "strong_hire" | "hire" | "maybe" | "no_hire"
    ai_summary = Column(Text, nullable=True)
    strengths = Column(JSON, default=list)
    weaknesses = Column(JSON, default=list)
    detailed_feedback = Column(JSON, default=dict)

    # Cheat detection
    cheat_flags = Column(JSON, default=list)            # [{timestamp, type, severity, details}]
    integrity_score = Column(Float, default=100.0)      # 0-100, starts perfect
    face_detected_ratio = Column(Float, nullable=True)  # % of time face detected
    multiple_faces_count = Column(Integer, default=0)
    tab_switches = Column(Integer, default=0)
    suspicious_audio_events = Column(Integer, default=0)

    # Recording
    video_url = Column(String, nullable=True)
    audio_url = Column(String, nullable=True)
    report_url = Column(String, nullable=True)

    # Hiring decision (recruiter sets this after reviewing the report).
    # Values: "pending" | "in_review" | "in_process" | "accepted" | "rejected"
    hire_decision = Column(String, default="pending")
    decision_note = Column(Text, nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)

    # Why did the interview end? Critical for accountability — if it cut short
    # the candidate can see why; the recruiter sees it in the report.
    # Values: "completed_all_questions" | "total_time_expired" | "integrity_threshold" |
    #         "candidate_ended_early" | "system_error" | "abandoned" | None
    end_reason = Column(String, nullable=True)
    end_reason_detail = Column(Text, nullable=True)

    # ── JD ↔ candidate match (computed from resume RAG vs job description) ────
    # jd_match_score: 0-100 blended fit score. jd_match: full breakdown —
    # {score, skill_overlap_pct, matched_skills[], missing_skills[],
    #  experience_fit, reasons[], verdict, computed_at}
    jd_match_score = Column(Float, nullable=True)
    jd_match = Column(JSON, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    job = relationship("Job", back_populates="interviews")
    candidate = relationship("User", back_populates="interviews_as_candidate", foreign_keys=[candidate_id])
    candidate_profile = relationship("Candidate", back_populates="interviews")
    messages = relationship("InterviewMessage", back_populates="interview")


# ── Interview Messages (real-time chat/voice log) ─────────────────────────────
class InterviewMessage(Base):
    __tablename__ = "interview_messages"

    id = Column(String, primary_key=True, default=gen_uuid)
    interview_id = Column(String, ForeignKey("interviews.id"), nullable=False)
    role = Column(String, nullable=False)               # "ai" | "candidate"
    content = Column(Text, nullable=False)
    message_type = Column(String, default="text")       # "text" | "code" | "question" | "answer"
    question_id = Column(String, nullable=True)
    topic = Column(String, nullable=True)
    audio_url = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    interview = relationship("Interview", back_populates="messages")


# ── Question Bank ─────────────────────────────────────────────────────────────
class Question(Base):
    __tablename__ = "questions"

    id = Column(String, primary_key=True, default=gen_uuid)
    text = Column(Text, nullable=False)
    topic = Column(String, nullable=False, index=True)
    difficulty = Column(SAEnum(DifficultyLevel), nullable=False)
    question_type = Column(String, default="verbal")    # "verbal" | "coding" | "behavioral"
    expected_answer_hints = Column(Text, nullable=True)
    follow_up_prompts = Column(JSON, default=list)
    coding_starter_code = Column(JSON, nullable=True)   # {python: "...", js: "..."}
    tags = Column(JSON, default=list)
    company_id = Column(String, nullable=True)          # null = global bank
    created_by = Column(String, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# ── Cost / API call tracking ──────────────────────────────────────────────────
class ApiCallLog(Base):
    """
    One row per LLM / external-API call. Lets the Insights page show recruiters
    exactly how many calls each interview cost, what model was used, and how
    much that cost in dollars. Cheap to write, easy to aggregate.
    """
    __tablename__ = "api_call_log"

    id = Column(String, primary_key=True, default=gen_uuid)
    company_id = Column(String, ForeignKey("companies.id"), nullable=True, index=True)
    interview_id = Column(String, ForeignKey("interviews.id"), nullable=True, index=True)
    provider = Column(String, nullable=False)        # "ollama" | "groq" | "openai" | "anthropic" | "elevenlabs"
    model = Column(String, nullable=False)
    operation = Column(String, nullable=False)       # "question_gen" | "ai_response" | "scoring" | "resume_parse" | "tts"
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    duration_ms = Column(Integer, default=0)
    cost_usd = Column(Float, default=0.0)            # computed cost in USD (0 for local Ollama)
    status = Column(String, default="ok")            # "ok" | "error" | "fallback"
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
