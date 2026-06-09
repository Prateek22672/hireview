# 🤖 AI Interview Platform — Full Installation Guide

A production-ready AI-powered interview platform with:
- **AI Voice Interviews** — Whisper STT + ElevenLabs TTS + Ollama/Claude/GPT LLM
- **Cheat Detection** — Camera face monitoring, tab-switch detection, integrity scoring
- **Code Editor** — Monaco editor with multi-language sandbox in-browser
- **Recruiter Dashboard** — Job creation, interview scheduling, candidate management
- **Interview Config** — Topics, difficulty, question count, custom questions, resume-based questions
- **AI Reports** — Automated scoring, recommendations, PDF generation

---

## 📁 Project Structure

```
ai-interview-platform/
├── backend/                 ← FastAPI Python backend
│   ├── app/
│   │   ├── api/v1/
│   │   │   └── endpoints/   ← auth.py, jobs.py, interviews.py, candidates.py, reports.py
│   │   ├── core/            ← config.py, database.py, auth.py (JWT)
│   │   ├── models/          ← models.py (all SQLAlchemy models)
│   │   ├── schemas/         ← schemas.py (all Pydantic schemas)
│   │   ├── services/
│   │   │   ├── ai_service.py    ← STT, TTS, LLM, question gen, scoring
│   │   │   └── report_service.py ← PDF generation
│   │   └── main.py          ← FastAPI app + Socket.IO
│   ├── seed.py              ← Demo data seeder
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
│
├── frontend/                ← Next.js 14 TypeScript frontend
│   ├── src/
│   │   ├── app/
│   │   │   ├── auth/        ← login, register pages
│   │   │   ├── recruiter/   ← dashboard, jobs, interviews, candidates, reports, settings
│   │   │   └── interview/   ← candidate interview room
│   │   ├── lib/api.ts       ← Axios API client with auto-refresh
│   │   └── store/auth.ts    ← Zustand auth state
│   ├── package.json
│   ├── tailwind.config.js
│   ├── Dockerfile
│   └── .env.local.example
│
├── docker-compose.yml       ← Full stack in one command
└── INSTALL.md               ← This file
```

---

## ⚡ Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Python | 3.10+ | https://python.org |
| Node.js | 18+ | https://nodejs.org |
| PostgreSQL | 14+ | https://postgresql.org OR use SQLite for dev |
| Ollama | Latest | https://ollama.ai |
| ffmpeg | Any | `sudo apt install ffmpeg` / `brew install ffmpeg` |

---

## 🚀 Method 1: Manual Setup (Recommended for Learning)

### Step 1 — Clone & Enter Project

```bash
# If you downloaded the zip:
unzip ai-interview-platform.zip
cd ai-interview-platform

# OR clone from git:
# git clone <your-repo-url>
# cd ai-interview-platform
```

---

### Step 2 — Set Up the Database

#### Option A: PostgreSQL (recommended for production)

```bash
# Install PostgreSQL if not installed:
# Ubuntu/Debian:
sudo apt install postgresql postgresql-contrib

# macOS:
brew install postgresql@16 && brew services start postgresql@16

# Windows: Download from https://postgresql.org/download/windows/

# Create database:
psql -U postgres
CREATE DATABASE interview_db;
\q
```

#### Option B: SQLite (easiest for local dev — no install needed!)

Edit `backend/.env` later and set:
```
DATABASE_URL=sqlite:///./interview.db
```
SQLite needs no extra install. Use this to get started immediately.

---

### Step 3 — Install Ollama (Free Local LLM)

```bash
# macOS / Linux:
curl -fsSL https://ollama.ai/install.sh | sh

# Windows: Download from https://ollama.ai

# Pull Llama 3 (8B model, ~4.7GB download):
ollama pull llama3

# Test it works:
ollama run llama3 "Say hello"

# Keep Ollama running (it starts automatically on install)
# Verify API: curl http://localhost:11434/api/tags
```

> **Tip:** On low-RAM machines (<8GB), use `ollama pull llama3:instruct` or `ollama pull mistral` instead.

---

### Step 4 — Backend Setup

```bash
cd backend

# Copy env file
cp .env.example .env

# Edit .env with your settings:
nano .env   # or code .env / notepad .env
```

**Minimum required settings in `.env`:**

```env
# If using PostgreSQL:
DATABASE_URL=postgresql://postgres:yourpassword@localhost:5432/interview_db

# If using SQLite (easier):
DATABASE_URL=sqlite:///./interview.db

# Your ElevenLabs key (free at https://elevenlabs.io):
ELEVENLABS_API_KEY=your_key_here

# LLM (start with ollama for free):
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3

# Whisper model (base is a good balance of speed/quality):
WHISPER_MODEL=base
```

```bash
# Create Python virtual environment
python -m venv venv

# Activate it:
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# Install dependencies (this takes 5-10 minutes — installs PyTorch for Whisper):
pip install -r requirements.txt

# Whisper will auto-download its model on first use (~74MB for base model)

# Run database migrations (creates all tables):
python -c "from app.core.database import engine, Base; from app.models.models import *; Base.metadata.create_all(bind=engine)"

# Seed demo data (creates demo accounts and sample jobs):
python seed.py

# Start the backend:
uvicorn app.main:socket_app --reload --host 0.0.0.0 --port 8000
```

You should see:
```
INFO:     Uvicorn running on http://0.0.0.0:8000
INFO:     Application startup complete.
```

**Test it:** Open http://localhost:8000/api/docs — you'll see the Swagger UI with all endpoints.

---

### Step 5 — Frontend Setup

Open a **new terminal tab/window**:

```bash
cd frontend

# Copy env
cp .env.local.example .env.local

# Install dependencies:
npm install

# Start dev server:
npm run dev
```

Open http://localhost:3000

---

### Step 6 — Login & Test

Use the demo credentials seeded earlier:

| Role | Email | Password |
|------|-------|----------|
| **Recruiter** | recruiter@demo.com | password123 |
| **Candidate** | candidate@demo.com | password123 |

**Recruiter flow:**
1. Login as recruiter
2. Go to **Job Positions** → **New Position**
3. Set title, topics (click from suggestions), difficulty, question count
4. Enable/disable coding challenges
5. Add custom questions if needed
6. Save the job
7. Go to **Interviews** → **Schedule Interview**
8. Select the job, enter candidate name + email
9. Click "Schedule & Get Link" — an interview link is auto-copied
10. Open the link in a new tab (or send to candidate)

**Candidate flow (interview room):**
1. Open the interview link
2. Allow camera + microphone
3. Click **Start Interview**
4. Hold the microphone button to speak, release to send
5. AI responds with voice (ElevenLabs)
6. For coding questions, click **Open Code Editor**
7. Click **End Interview** when done

**View report:**
1. Go back to recruiter → **Interviews**
2. After interview completes, click the report icon
3. Report takes ~30-60 seconds to generate (AI scoring)
4. Download PDF with the button in top right

---

## 🐳 Method 2: Docker (Easiest Full Stack)

```bash
# In the root directory (ai-interview-platform/):

# Copy environment file
cp backend/.env.example .env

# Edit .env at the root level:
nano .env

# Set at minimum:
ELEVENLABS_API_KEY=your_key_here
SECRET_KEY=any-random-long-string-here

# Start everything:
docker-compose up -d

# Check logs:
docker-compose logs -f backend

# Seed demo data:
docker-compose exec backend python seed.py

# Open:
# Frontend: http://localhost:3000
# API docs: http://localhost:8000/api/docs
```

> **Note:** Ollama runs on your host machine, not in Docker. The Docker backend connects to `host.docker.internal:11434`.

---

## 🔧 Configuration Reference

### Changing the LLM Provider

**To use Claude (Anthropic) instead of Ollama:**
```env
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```
Get key: https://console.anthropic.com — free $5 credit for new accounts.

**To use OpenAI GPT:**
```env
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
```

**Ollama with a different model:**
```env
LLM_PROVIDER=ollama
OLLAMA_MODEL=mistral        # Smaller, faster
OLLAMA_MODEL=llama3:70b     # Larger, needs 40GB+ VRAM
OLLAMA_MODEL=codellama      # Better for coding questions
```

### Changing the Whisper Model

```env
WHISPER_MODEL=tiny    # Fastest, least accurate (~39MB)
WHISPER_MODEL=base    # Good balance (~74MB) ← default
WHISPER_MODEL=small   # Better accuracy (~244MB)
WHISPER_MODEL=medium  # Great accuracy (~769MB)
WHISPER_MODEL=large   # Best accuracy (~1.5GB), slow on CPU
```

### ElevenLabs Voice IDs

Free voices available without subscription:
```
21m00Tcm4TlvDq8ikWAM  ← Rachel (default, female, calm)
AZnzlk1XvdvUeBnXmlld  ← Domi (female, strong)
EXAVITQu4vr4xnSDxMaL  ← Bella (female, soft)
ErXwobaYiN019PkySvjV  ← Antoni (male, well-rounded)
MF3mGyEYCl7XYWbV9V6O  ← Elli (female, emotional)
TxGEqnHWrfWFTfGW9XjX  ← Josh (male, deep)
```

Change in `.env`:
```env
ELEVENLABS_VOICE_ID=TxGEqnHWrfWFTfGW9XjX  # Josh
```

---

## 📂 How to Add Features

### Add a new API endpoint

1. Create function in `backend/app/api/v1/endpoints/your_file.py`
2. Import and register in `backend/app/api/v1/router.py`
3. Add schema in `backend/app/schemas/schemas.py` if needed
4. Call from frontend using `src/lib/api.ts`

### Add a new page

1. Create `frontend/src/app/recruiter/your-page/page.tsx`
2. Add link in `frontend/src/app/recruiter/layout.tsx` sidebar nav
3. Use `useQuery` from `@tanstack/react-query` to fetch data

### Add a new database model

1. Add class to `backend/app/models/models.py`
2. Run: `python -c "from app.core.database import engine, Base; from app.models.models import *; Base.metadata.create_all(bind=engine)"`
3. Add schema in `schemas.py`
4. Create endpoint

### Modify AI interview behavior

- **Question generation**: Edit `generate_interview_questions()` in `app/services/ai_service.py`
- **Interview conductor**: Edit `get_ai_response()` in `app/services/ai_service.py`
- **Scoring logic**: Edit `score_interview()` in `app/services/ai_service.py`
- **PDF report layout**: Edit `generate_report()` in `app/services/report_service.py`

### Add a new interview topic to the UI suggestions

In `frontend/src/app/recruiter/jobs/new/page.tsx`:
```typescript
const TOPIC_SUGGESTIONS = [
  'Python', 'JavaScript', ...
  'Your New Topic',  // ← add here
]
```

---

## 🧪 Testing API Directly

The backend has interactive Swagger UI at http://localhost:8000/api/docs

```bash
# Test login:
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"recruiter@demo.com","password":"password123"}'

# Create a job (replace TOKEN):
curl -X POST http://localhost:8000/api/v1/jobs/ \
  -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Backend Dev","interview_topics":["Python","SQL"],"difficulty_level":"medium","num_questions":6,"include_coding":true,"coding_languages":["python"],"use_resume_questions":true}'
```

---

## 🛠 Troubleshooting

### "Module not found" on backend start
```bash
# Ensure venv is activated:
source venv/bin/activate  # Linux/Mac
venv\Scripts\activate      # Windows

# Reinstall:
pip install -r requirements.txt
```

### Whisper takes too long / crashes
```bash
# Use smaller model in .env:
WHISPER_MODEL=tiny
```

### Ollama not responding
```bash
# Check Ollama is running:
curl http://localhost:11434/api/tags

# Restart:
ollama serve   # or restart the Ollama app
```

### CORS errors in browser
```bash
# In backend/.env, ensure frontend URL is in ALLOWED_ORIGINS:
ALLOWED_ORIGINS=["http://localhost:3000"]
```

### Camera/mic not working
- Chrome/Firefox require HTTPS for camera on non-localhost domains
- For local dev (`localhost`), HTTP works fine
- If deploying, set up SSL (Let's Encrypt via nginx/Caddy)

### Database connection error
```bash
# If using PostgreSQL, verify it's running:
pg_isready -h localhost -U postgres

# Quick fix: switch to SQLite in .env:
DATABASE_URL=sqlite:///./interview.db

# Re-run table creation:
python -c "from app.core.database import engine, Base; from app.models.models import *; Base.metadata.create_all(bind=engine)"
```

### Interview report stays "generating"
- LLM may be slow (Ollama on CPU takes 30-120 seconds)
- Check backend logs: `uvicorn` terminal window
- Switch to `LLM_PROVIDER=anthropic` for much faster responses

---

## 🌐 Production Deployment

### Environment changes for production:

```env
DEBUG=false
SECRET_KEY=a-very-long-random-string-64-chars-minimum
DATABASE_URL=postgresql://user:pass@your-db-host:5432/interview_db
ALLOWED_ORIGINS=["https://yourdomain.com"]
```

### Recommended stack:
- **Database**: Supabase (free PostgreSQL) or Neon (free serverless Postgres)
- **Backend**: Railway, Render, or DigitalOcean App Platform
- **Frontend**: Vercel (free tier, perfect for Next.js)
- **LLM**: Switch to `LLM_PROVIDER=anthropic` (no local install needed)
- **File storage**: Upgrade to AWS S3 or Cloudflare R2

---

## 🔑 API Keys — Where to Get Them (All Free Tiers)

| Service | Purpose | Free Tier | Link |
|---------|---------|-----------|------|
| ElevenLabs | TTS Voice | 10k chars/month | https://elevenlabs.io |
| Anthropic | LLM (Claude) | $5 credit | https://console.anthropic.com |
| Ollama | LLM (local) | Completely free | https://ollama.ai |
| Whisper | STT | Free (local) | Built-in |
| Supabase | PostgreSQL | 500MB free | https://supabase.com |
| Neon | PostgreSQL | 0.5GB free | https://neon.tech |

---

## 📚 Key Files to Study (Learning Path)

1. **Start here**: `backend/app/models/models.py` — understand data structure
2. **Auth system**: `backend/app/core/auth.py` — JWT tokens
3. **AI magic**: `backend/app/services/ai_service.py` — how LLM/STT/TTS work
4. **Interview flow**: `backend/app/api/v1/endpoints/interviews.py` — full lifecycle
5. **Frontend state**: `frontend/src/store/auth.ts` — Zustand
6. **API client**: `frontend/src/lib/api.ts` — axios with auto-refresh
7. **Interview room**: `frontend/src/app/interview/[id]/page.tsx` — recording + AI

---

## 📞 Support

- Check backend logs in the uvicorn terminal for errors
- Check browser console (F12) for frontend errors
- API docs at http://localhost:8000/api/docs — test endpoints directly
- All AI responses are logged to backend terminal for debugging
