#!/usr/bin/env python3
"""
Seed script: Creates demo accounts and sample data.
Run: python seed.py
"""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))

# Load env
from dotenv import load_dotenv
load_dotenv()

from app.core.database import SessionLocal, engine, Base
from app.core.auth import get_password_hash
from app.models.models import User, Company, Job, Candidate, Interview, InterviewStatus, DifficultyLevel
import uuid

def gen_uuid():
    return str(uuid.uuid4())

def seed():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    print("🌱 Seeding demo data...")

    # ── Company ────────────────────────────────────────────────────────────────
    company = db.query(Company).filter(Company.domain == "demo.com").first()
    if not company:
        company = Company(id=gen_uuid(), name="Demo Corp", domain="demo.com")
        db.add(company)
        db.flush()
        print(f"  ✓ Company: {company.name}")
    else:
        print(f"  → Company already exists: {company.name}")

    # ── Recruiter ─────────────────────────────────────────────────────────────
    recruiter = db.query(User).filter(User.email == "recruiter@demo.com").first()
    if not recruiter:
        recruiter = User(
            id=gen_uuid(),
            email="recruiter@demo.com",
            hashed_password=get_password_hash("password123"),
            full_name="Alex Recruiter",
            role="recruiter",
            company_id=company.id,
        )
        db.add(recruiter)
        print("  ✓ Recruiter: recruiter@demo.com / password123")
    else:
        print("  → Recruiter already exists")

    # ── Candidate ─────────────────────────────────────────────────────────────
    candidate_user = db.query(User).filter(User.email == "candidate@demo.com").first()
    if not candidate_user:
        candidate_user = User(
            id=gen_uuid(),
            email="candidate@demo.com",
            hashed_password=get_password_hash("password123"),
            full_name="Sam Candidate",
            role="candidate",
        )
        db.add(candidate_user)
        print("  ✓ Candidate: candidate@demo.com / password123")
    else:
        print("  → Candidate already exists")

    db.flush()

    # ── Sample Jobs ────────────────────────────────────────────────────────────
    existing_jobs = db.query(Job).filter(Job.company_id == company.id).count()
    if existing_jobs == 0:
        jobs_data = [
            {
                "title": "Senior Backend Engineer",
                "department": "Engineering",
                "description": "Building scalable microservices with Python and Go",
                "interview_topics": ["Python", "System Design", "SQL", "REST APIs", "Docker"],
                "difficulty_level": "hard",
                "duration_minutes": 60,
                "num_questions": 10,
                "include_coding": True,
                "coding_languages": ["python", "sql"],
                "use_resume_questions": True,
                "custom_questions": [
                    "Describe a time you improved system performance significantly.",
                    "How do you handle database migrations in production?"
                ],
            },
            {
                "title": "Frontend React Developer",
                "department": "Engineering",
                "description": "Building modern React applications with TypeScript",
                "interview_topics": ["React", "TypeScript", "JavaScript", "CSS", "Testing"],
                "difficulty_level": "medium",
                "duration_minutes": 45,
                "num_questions": 8,
                "include_coding": True,
                "coding_languages": ["javascript", "typescript"],
                "use_resume_questions": True,
                "custom_questions": ["Walk me through how you'd architect a large React app."],
            },
            {
                "title": "Machine Learning Engineer",
                "department": "AI/ML",
                "description": "Building and deploying ML models at scale",
                "interview_topics": ["Machine Learning", "Python", "Data Structures", "Algorithms", "SQL"],
                "difficulty_level": "expert",
                "duration_minutes": 75,
                "num_questions": 12,
                "include_coding": True,
                "coding_languages": ["python"],
                "use_resume_questions": True,
                "custom_questions": [],
            },
        ]

        for jd in jobs_data:
            job = Job(
                id=gen_uuid(),
                company_id=company.id,
                recruiter_id=recruiter.id,
                **jd,
            )
            db.add(job)
            print(f"  ✓ Job: {jd['title']}")
    else:
        print(f"  → {existing_jobs} jobs already exist")

    # ── Sample Candidates ──────────────────────────────────────────────────────
    existing_candidates = db.query(Candidate).count()
    if existing_candidates == 0:
        candidates_data = [
            {"email": "alice@example.com", "full_name": "Alice Johnson", "skills": ["Python", "FastAPI", "PostgreSQL", "Docker"], "experience_years": 5},
            {"email": "bob@example.com", "full_name": "Bob Smith", "skills": ["React", "TypeScript", "Node.js", "CSS"], "experience_years": 3},
            {"email": "carol@example.com", "full_name": "Carol Williams", "skills": ["Machine Learning", "Python", "TensorFlow", "SQL"], "experience_years": 7},
        ]
        for cd in candidates_data:
            c = Candidate(id=gen_uuid(), **cd)
            db.add(c)
            print(f"  ✓ Candidate: {cd['full_name']}")
    else:
        print(f"  → {existing_candidates} candidates already exist")

    db.commit()
    db.close()

    print("\n✅ Seed complete!")
    print("\nLogin credentials:")
    print("  Recruiter: recruiter@demo.com / password123")
    print("  Candidate: candidate@demo.com / password123")
    print("\nStart the app:")
    print("  Backend:  uvicorn app.main:socket_app --reload")
    print("  Frontend: npm run dev")

if __name__ == "__main__":
    seed()
