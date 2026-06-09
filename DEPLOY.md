# HireView — Deployment Walkthrough

This is the exact click-by-click sequence to go from your local laptop to a public
URL the manager can open. Total active time: **~45 minutes** once accounts exist.

## What you need before starting

| Service | Purpose | Free? | Sign-up |
|---|---|---|---|
| GitHub | Code repo Vercel + Render pull from | ✅ Yes | https://github.com/signup |
| Vercel | Frontend host | ✅ Hobby tier | https://vercel.com/signup |
| Render | Backend + Postgres host | ❌ $7+$7/mo Starter | https://render.com |
| Groq | Cloud LLM for question gen | ✅ 14k req/day | https://console.groq.com |
| Cloudflare R2 | Video/upload storage | ✅ 10 GB free | https://dash.cloudflare.com |
| OpenAI *(optional, Phase 3)* | RAG embeddings + scoring | ❌ ~$5 prepaid | https://platform.openai.com |

**You don't need OpenAI to ship.** Phase 2 deploys with Groq alone. Add OpenAI in Phase 3 for the RAG USP.

---

## Step 1 — Push the repo to GitHub

```powershell
cd "c:\My Projects\ai-interview-platform"
git status                           # confirm what's staged
git add .
git commit -m "Production-ready deploy prep (Phase 1)"
# Create a new repo at https://github.com/new (name: hireview, private)
git remote add origin https://github.com/<your-username>/hireview.git
git push -u origin main
```

If the push includes any leftover `node_modules/` or `.next/`, stop — the `.gitignore` at repo root should prevent it. Re-run `git status` and untrack anything bulky:

```powershell
git rm -r --cached node_modules .next 2>$null
git commit -am "Untrack build artefacts"
```

---

## Step 2 — Cloudflare R2 bucket (5 min)

1. Cloudflare dashboard → **R2** → **Create bucket** → name: `hireview-uploads`
2. **Settings** → **Public access** → **Allow** (or attach a custom domain like `files.hireview.app`)
3. **Manage R2 API Tokens** → **Create API Token**
   - Permissions: **Object Read & Write**
   - Scope: bucket `hireview-uploads`
4. Copy these 4 values — you'll paste them into Render in Step 4:
   - `S3_ACCESS_KEY` = Access Key ID
   - `S3_SECRET_KEY` = Secret Access Key
   - `S3_ENDPOINT_URL` = `https://<account_id>.r2.cloudflarestorage.com`
   - `S3_PUBLIC_BASE_URL` = `https://<bucket>.<account_id>.r2.dev` (or custom domain)

---

## Step 3 — Groq API key (2 min)

1. https://console.groq.com → **API Keys** → **Create**
2. Copy the key — you'll paste it into Render in Step 4.

That's it. Free tier gives you ~14,000 requests/day, which is plenty for the pilot.

---

## Step 4 — Render (backend + Postgres) — 15 min

Easiest path: **Blueprint** auto-provisions everything from `render.yaml` in the repo root.

1. Render dashboard → **New +** → **Blueprint** → connect your GitHub repo
2. Render reads `render.yaml` and shows: 1 web service, 1 Redis, 1 Postgres. Click **Apply**.
3. The Postgres + Redis come up in ~30 seconds. The web service will fail its first build because secrets aren't set yet.
4. Web service → **Environment** → set the `sync: false` keys you skipped:

   | Key | Value |
   |---|---|
   | `GROQ_API_KEY` | from Step 3 |
   | `S3_BUCKET` | `hireview-uploads` |
   | `S3_ACCESS_KEY` | from Step 2 |
   | `S3_SECRET_KEY` | from Step 2 |
   | `S3_ENDPOINT_URL` | from Step 2 |
   | `S3_PUBLIC_BASE_URL` | from Step 2 |
   | `ALLOWED_ORIGINS` | `["https://<your-vercel-url>.vercel.app"]` (set after Step 5) |

5. **Manual Deploy** → **Deploy latest commit**. Wait ~3 min.
6. When the service is **Live**, copy its URL (e.g. `https://hireview-backend.onrender.com`).
7. Smoke-test: open `https://hireview-backend.onrender.com/healthz` — should return:
   ```json
   {"app":"ok","db":"ok","llm_provider":"groq"}
   ```

---

## Step 5 — Vercel (frontend) — 5 min

1. Vercel dashboard → **Add New** → **Project** → import the GitHub repo
2. **Root Directory**: `frontend`
3. **Framework Preset**: Next.js (auto-detected)
4. **Environment Variables** — add both:
   - `NEXT_PUBLIC_API_URL` = your Render URL from Step 4 (e.g. `https://hireview-backend.onrender.com`)
   - `NEXT_PUBLIC_SOCKET_URL` = same Render URL
5. **Deploy**. ~2 min.
6. Copy the deployed URL (e.g. `https://hireview-abc123.vercel.app`).

---

## Step 6 — Close the loop on CORS — 1 min

Go back to Render → web service → **Environment** → edit `ALLOWED_ORIGINS`:

```json
["https://hireview-abc123.vercel.app","https://hireview.app"]
```

Save → Render auto-redeploys (~30 sec).

---

## Step 7 — Seed a demo recruiter + sample job — 3 min

SSH into Render shell (web service → **Shell** tab) and run:

```bash
python seed.py
```

This creates:
- `recruiter@demo.com / password123` — the account to share with your manager
- `candidate@demo.com / password123` — the candidate's side
- One sample job + one completed interview so the dashboard isn't empty

---

## Step 8 — Send your manager the link

Open your Vercel URL. Log in as `recruiter@demo.com`. Confirm:

- [ ] Dashboard loads
- [ ] Sample job appears under Positions
- [ ] Sample completed interview shows score + integrity in Interviews
- [ ] Create a new job → questions generate in <30 sec (Groq is fast)
- [ ] Open candidate flow on a fresh browser → face enrollment → first question speaks

Then forward this email template:

```
Subject: HireView demo — try it out

Hi [Manager],

The first hosted build of HireView is live: https://hireview-abc123.vercel.app
Sample recruiter login: recruiter@demo.com / password123

What's in this build:
- AI interviewer with browser-native voice (no ElevenLabs cost)
- Real-time face verification + integrity scoring
- Recruiter dashboard with hire-decision workflow
- Personalized question generation (Groq llama-3 on the backend)

Coming next week (Phase 3): RAG integration — interview questions
grounded in the candidate's actual resume. This is our USP.

Total infra cost so far: ~$15/month. Happy to walk you through any of it.
```

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Render web service won't start | Missing env var | Check `/healthz` → restart after fix |
| `db: error` on `/healthz` | DATABASE_URL not injected | Confirm Postgres status is Live |
| Frontend says "Failed to fetch" | CORS or wrong API URL | Re-check `ALLOWED_ORIGINS` + `NEXT_PUBLIC_API_URL` |
| Question generation hangs | LLM_PROVIDER still `ollama` | Set to `groq` + `GROQ_API_KEY` |
| Video upload fails | S3 creds wrong | Test from Render shell: `aws s3 ls --endpoint $S3_ENDPOINT_URL` |
| Render Postgres URL is `postgres://` | SQLAlchemy 2.x quirk | Already handled in `database.py` (auto-rewrite to `postgresql://`) |

---

## Costs at pilot scale

| Item | Monthly |
|---|---|
| Render web (Starter) | $7 |
| Render Postgres (Starter) | $7 |
| Render Redis (Free) | $0 |
| Cloudflare R2 (under 10 GB) | $0 |
| Groq LLM (free tier) | $0 |
| Vercel Hobby | $0 |
| **Total** | **$14** |

Phase 3 adds OpenAI for RAG: ~$3/1000 interviews. Still under $20/mo at 1k interviews.

---

## What this deploy does NOT include yet

These are intentionally Phase 3+ work:

- RAG (resume embeddings + grounded questions) — Phase 3
- Sentry error tracking — Phase 4
- Email verification on signup — Phase 4
- Stripe billing — Phase 5
- Video playback in recruiter UI — Phase 5

See [docs/Roadmap-Phases-Deployment.txt](docs/Roadmap-Phases-Deployment.txt) for the full sequence.
