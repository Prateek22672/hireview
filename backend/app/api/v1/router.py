from fastapi import APIRouter
from app.api.v1.endpoints import auth, jobs, interviews, candidates, reports, questions, insights, public, demo

api_router = APIRouter()

api_router.include_router(auth.router, prefix="/auth", tags=["Authentication"])
api_router.include_router(jobs.router, prefix="/jobs", tags=["Jobs"])
api_router.include_router(interviews.router, prefix="/interviews", tags=["Interviews"])
api_router.include_router(candidates.router, prefix="/candidates", tags=["Candidates"])
api_router.include_router(reports.router, prefix="/reports", tags=["Reports"])
api_router.include_router(questions.router, prefix="/questions", tags=["Questions"])
api_router.include_router(insights.router, prefix="/insights", tags=["Insights"])
api_router.include_router(public.router, prefix="/public", tags=["Public"])
api_router.include_router(demo.router, prefix="/demo", tags=["Demo"])
