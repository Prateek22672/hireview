from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Optional
from app.core.database import get_db
from app.core.auth import require_recruiter
from app.models.models import Question, User
from app.schemas.schemas import QuestionCreate, QuestionResponse

router = APIRouter()


@router.post("/", response_model=QuestionResponse)
def create_question(
    data: QuestionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    q = Question(**data.model_dump(), created_by=current_user.id, company_id=current_user.company_id)
    db.add(q)
    db.commit()
    db.refresh(q)
    return QuestionResponse.model_validate(q)


@router.get("/", response_model=List[QuestionResponse])
def list_questions(
    topic: Optional[str] = None,
    difficulty: Optional[str] = None,
    question_type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_recruiter),
):
    query = db.query(Question)
    if topic:
        query = query.filter(Question.topic.ilike(f"%{topic}%"))
    if difficulty:
        query = query.filter(Question.difficulty == difficulty)
    if question_type:
        query = query.filter(Question.question_type == question_type)
    return [QuestionResponse.model_validate(q) for q in query.limit(100).all()]
