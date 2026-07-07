from pydantic import BaseModel, EmailStr, Field
from typing import Optional, List, Dict, Any
from datetime import datetime
from enum import Enum


# ── Enums ─────────────────────────────────────────────────────────────────────
class UserRole(str, Enum):
    admin = "admin"
    recruiter = "recruiter"
    candidate = "candidate"


class DifficultyLevel(str, Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"
    expert = "expert"


class InterviewStatus(str, Enum):
    scheduled = "scheduled"
    in_progress = "in_progress"
    completed = "completed"
    cancelled = "cancelled"
    no_show = "no_show"


# ── Auth ──────────────────────────────────────────────────────────────────────
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    full_name: str
    role: UserRole = UserRole.candidate
    company_name: Optional[str] = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: "UserResponse"


class RefreshRequest(BaseModel):
    refresh_token: str


# ── User ──────────────────────────────────────────────────────────────────────
class UserResponse(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    is_active: bool
    avatar_url: Optional[str]
    company_id: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


# ── Company ───────────────────────────────────────────────────────────────────
class CompanyCreate(BaseModel):
    name: str
    domain: Optional[str] = None


class CompanyResponse(BaseModel):
    id: str
    name: str
    logo_url: Optional[str]
    domain: Optional[str]

    class Config:
        from_attributes = True


# ── Job ───────────────────────────────────────────────────────────────────────
class JobCreate(BaseModel):
    title: str
    description: Optional[str] = None
    department: Optional[str] = None
    interview_topics: List[str] = []
    difficulty_level: DifficultyLevel = DifficultyLevel.medium
    duration_minutes: int = 45
    num_questions: int = 8
    include_coding: bool = True
    coding_languages: List[str] = ["python", "javascript"]
    custom_questions: List[str] = []
    use_resume_questions: bool = True
    rubric: Dict[str, Any] = {}
    integrity_threshold: int = 50
    enable_auto_terminate: bool = True
    face_check_interval_sec: int = 60
    per_question_seconds: int = 180
    idle_nudge_seconds: int = 60
    idle_skip_seconds: int = 180
    ai_avatar_style: str = "orb"
    enable_phone_detection: bool = False
    is_publicly_listed: bool = True
    interview_mode: str = "ai_interactive"   # "ai_interactive" | "predefined"
    enable_resume_brain: bool = True


class JobUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    department: Optional[str] = None
    interview_topics: Optional[List[str]] = None
    difficulty_level: Optional[DifficultyLevel] = None
    duration_minutes: Optional[int] = None
    num_questions: Optional[int] = None
    include_coding: Optional[bool] = None
    coding_languages: Optional[List[str]] = None
    custom_questions: Optional[List[str]] = None
    use_resume_questions: Optional[bool] = None
    rubric: Optional[Dict[str, Any]] = None
    is_active: Optional[bool] = None
    integrity_threshold: Optional[int] = None
    enable_auto_terminate: Optional[bool] = None
    face_check_interval_sec: Optional[int] = None
    per_question_seconds: Optional[int] = None
    idle_nudge_seconds: Optional[int] = None
    idle_skip_seconds: Optional[int] = None
    ai_avatar_style: Optional[str] = None
    enable_phone_detection: Optional[bool] = None
    is_publicly_listed: Optional[bool] = None
    interview_mode: Optional[str] = None
    enable_resume_brain: Optional[bool] = None


class JobResponse(BaseModel):
    id: str
    title: str
    description: Optional[str]
    department: Optional[str]
    company_id: str
    recruiter_id: str
    is_active: bool
    interview_topics: List[str]
    difficulty_level: str
    duration_minutes: int
    num_questions: int
    include_coding: bool
    coding_languages: List[str]
    custom_questions: List[str]
    use_resume_questions: bool
    rubric: Dict[str, Any]
    integrity_threshold: int = 50
    enable_auto_terminate: bool = True
    face_check_interval_sec: int = 60
    per_question_seconds: int = 180
    idle_nudge_seconds: int = 60
    idle_skip_seconds: int = 180
    ai_avatar_style: str = "orb"
    enable_phone_detection: bool = False
    is_publicly_listed: bool = True
    interview_mode: str = "ai_interactive"
    enable_resume_brain: bool = True
    created_at: datetime

    class Config:
        from_attributes = True


# ── Candidate ─────────────────────────────────────────────────────────────────
class CandidateCreate(BaseModel):
    email: EmailStr
    full_name: str
    phone: Optional[str] = None
    linkedin_url: Optional[str] = None


class CandidateResponse(BaseModel):
    id: str
    email: str
    full_name: str
    phone: Optional[str]
    resume_url: Optional[str]
    linkedin_url: Optional[str]
    skills: List[str]
    experience_years: float
    # RAG readiness — lets the UI show "Resume intelligence: ready/building/none"
    rag_status: Optional[str] = "none"
    created_at: datetime

    class Config:
        from_attributes = True


# ── Interview ─────────────────────────────────────────────────────────────────
class InterviewCreate(BaseModel):
    job_id: str
    candidate_email: EmailStr
    candidate_name: str
    candidate_phone: Optional[str] = None
    scheduled_at: Optional[datetime] = None


class InterviewResponse(BaseModel):
    id: str
    job_id: str
    candidate_id: Optional[str]
    status: str
    scheduled_at: Optional[datetime]
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    access_token: str
    access_code: Optional[str] = None
    overall_score: Optional[float]
    topic_scores: Dict[str, Any]
    communication_score: Optional[float]
    technical_score: Optional[float]
    ai_recommendation: Optional[str]
    ai_summary: Optional[str]
    strengths: List[str]
    weaknesses: List[str]
    cheat_flags: List[Dict]
    integrity_score: float
    tab_switches: int
    report_url: Optional[str]
    hire_decision: str = "pending"
    decision_note: Optional[str] = None
    decided_at: Optional[datetime] = None
    end_reason: Optional[str] = None
    end_reason_detail: Optional[str] = None
    # JD ↔ resume fit (computed by the matcher; None until run)
    jd_match_score: Optional[float] = None
    jd_match: Optional[Dict[str, Any]] = None
    created_at: datetime
    job: Optional[JobResponse] = None
    candidate_profile: Optional[CandidateResponse] = None

    class Config:
        from_attributes = True


# ── AI Interview Session ───────────────────────────────────────────────────────
class StartInterviewRequest(BaseModel):
    access_token: str


class SubmitAudioRequest(BaseModel):
    interview_id: str
    audio_base64: str = ""          # optional now, kept for compatibility
    transcript_text: str = ""       # browser STT text sent directly
    question_id: Optional[str] = None

class SubmitCodeRequest(BaseModel):
    interview_id: str
    question_id: str
    language: str
    code: str


class CheatFlagRequest(BaseModel):
    interview_id: str
    flag_type: str   # "multiple_faces" | "no_face" | "tab_switch" | "phone_detected" | "second_voice"
    severity: str    # "low" | "medium" | "high"
    details: Optional[str] = None
    timestamp: Optional[float] = None


class EndInterviewRequest(BaseModel):
    interview_id: str


class AgentTranscriptMessage(BaseModel):
    role: str                       # "candidate" | "ai" (frontend also sends "user"/"agent")
    content: str
    timestamp: Optional[str] = None
    question_id: Optional[str] = None


class AgentTranscriptRequest(BaseModel):
    """Full conversation transcript captured client-side by the live voice agent.
    Sent by the frontend during / at the end of a live-agent-WS interview so the
    normal end-of-interview scoring (which reads interview.transcript) still works."""
    interview_id: str
    messages: List[AgentTranscriptMessage] = []


# ── Report ─────────────────────────────────────────────────────────────────────
class ReportResponse(BaseModel):
    interview_id: str
    candidate_name: str
    job_title: str
    overall_score: float
    ai_recommendation: str
    ai_summary: str
    topic_scores: Dict[str, float]
    strengths: List[str]
    weaknesses: List[str]
    cheat_flags: List[Dict]
    integrity_score: float
    detailed_feedback: Dict[str, Any]
    transcript_summary: str
    report_url: Optional[str]


# ── Question Bank ─────────────────────────────────────────────────────────────
class QuestionCreate(BaseModel):
    text: str
    topic: str
    difficulty: DifficultyLevel
    question_type: str = "verbal"
    expected_answer_hints: Optional[str] = None
    follow_up_prompts: List[str] = []
    tags: List[str] = []


class QuestionResponse(BaseModel):
    id: str
    text: str
    topic: str
    difficulty: str
    question_type: str
    tags: List[str]
    created_at: datetime

    class Config:
        from_attributes = True


# Update forward reference
TokenResponse.model_rebuild()
