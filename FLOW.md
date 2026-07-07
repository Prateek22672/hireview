# HireView — The Complete Hiring Flow

This document is the single source of truth for **how the platform works end-to-end**:
what a recruiter does, what a candidate experiences, what the system does in the
background at every step, and which USPs power each stage.

---

## The 30-second summary

```
RECRUITER                    CANDIDATE                    SYSTEM (background)
─────────                    ─────────                    ───────────────────
1. Create job + JD  ────────────────────────────────────► question rubric ready
   (choose interview mode,
    resume brain on/off,
    integrity rules, publish)

2.                           Applies on /jobs             resume parsed locally (instant)
                             (name + email + resume) ───► LLM structures profile
                                                          section-aware chunks built
                                                          "Intelligence ready" ✓
                                                          personalized questions generated

3. Click "Match to JD"  ────────────────────────────────► every applicant scored vs JD
   → ranked shortlist,                                    (skill overlap + AI reasoning)
     "AI pick" flags
   → schedule top fits
     (or add anyone manually)

4.                           Opens one-time link          brain assembled (session-only)
                             face verify + mic check      voice agent loaded with resume
                             LIVE VOICE INTERVIEW  ─────► live transcript synced
                             (AI asks about THEIR         integrity monitored
                              actual projects)

5.                           link closes forever   ─────► scoring runs (~30s)
                                                          report + PDF generated

6. Review ranked results
   → decision (accept/reject) ─► candidate sees status live
   → [Reschedule] if an
     interview ended by mistake
```

---

## Stage 1 — Recruiter creates the job

**Where:** `Recruiter → Positions → New job` (5-step wizard)

1. **Role** — title, department, and the full **job description**. Write a real JD:
   it powers both question generation *and* JD-match shortlisting later.
2. **Format** — difficulty, number of questions, total/per-question timing, and:
   - **Interview mode**
     - `Interactive AI interview` *(recommended)* — the AI holds a natural
       conversation, generates role + resume-grounded questions, and probes
       answers with follow-ups.
     - `Pre-defined questions only` — the AI asks **exactly** the recruiter's
       custom questions, in order, wording preserved. No improvisation.
   - **Resume brain** toggle — when ON, the AI interviewer is loaded with the
     candidate's parsed resume before the call (see Stage 4).
3. **Topics** — skill areas to probe; each becomes a cluster of questions.
4. **Integrity** — face-check interval, integrity threshold + auto-terminate,
   phone detection, idle-nudge timings.
5. **Review** — add must-ask custom questions, toggle **List publicly**, launch.

> Publishing with "List publicly" puts the role on `/jobs` immediately — public
> job board, no signup wall for applicants.

---

## Stage 2 — Candidates apply, resumes become intelligence

**Where (candidate):** `/jobs` → pick role → name + email + resume → Apply
**Where (recruiter):** `Recruiter → Candidates`

What happens the moment a resume lands (any file, any layout — PDF/DOCX/TXT,
multi-column, tables, decorative):

| Step | What | Latency |
|---|---|---|
| 1 | **Local parse** — text extraction cascade (pdfplumber → PyPDF2 → docx), regex fields (email/phone/LinkedIn), 250-term skill bank | ~100 ms, free |
| 2 | **LLM structuring** — normalizes into a canonical profile: roles with dates + highlights (impact numbers kept verbatim), projects, skills tiers, education, certifications | seconds on Groq |
| 3 | **Section-aware chunking** — one retrieval chunk per role / project / section with keywords + weights. *Not* fixed-size windows — a job entry is never sliced in half | instant |
| 4 | *(optional)* embeddings if an OpenAI key is configured; lexical hybrid retrieval works without | — |
| 5 | **Personalized question generation** for their interview, grounded in the chunks | seconds on Groq |

The Candidates page shows each applicant's status live:
**`Analysing` → `Intelligence ready`**. Candidates are *only* created through
applications and bulk import — no manual typing.

> **Bulk alternative:** `Recruiter → Interviews → Bulk import` — drop a folder of
> PDFs; the same pipeline runs for every file and interview links are generated
> for all of them at once.

---

## Stage 3 — Shortlist against the JD, then schedule

**Where:** `Recruiter → Interviews → "Match to JD"`

One click scores **every applicant's parsed resume against the job description**:

- **Deterministic core** (always works): skill overlap % + experience-depth curve
- **AI reasoning** (LLM): strengths citing their actual roles, genuine gaps, a
  one-line verdict — blended 40/60 into the final 0-100 **JD fit** score
- Results stream into the **JD fit column** live: score, mini-bar, hover for
  reasons/gaps, **"AI pick"** badge on strong fits, click the header to sort

**Scheduling:**
- Applicants who applied publicly **already hold an interview link** — the AI
  suggests who's worth the interview; share/confirm links for the top fits.
- **Manual override always:** the `Schedule` button creates an interview for any
  candidate (email + name), and Bulk import creates them en masse. The AI
  suggests — **the recruiter decides.**

**How the candidate is notified:** each interview has a **link**
(`/interview/{id}`) + a **6-digit access code**. Copy either from the Interviews
table (one-click copy) and send through your channel of choice. Applicants who
self-applied got their link on the apply confirmation screen instantly.

---

## Stage 4 — The interview (one-time link, resume-aware AI)

**Where (candidate):** their unique `/interview/{id}` link

1. **Access** — link + 6-digit code (no account needed).
2. **Pre-flight** — camera + mic permission, face enrollment (face-ID match runs
   every N seconds during the interview), quiet-room checklist.
3. **The brain loads** *(if enabled)* — the candidate's profile + chunks are
   assembled into a **temporary, session-only context** and injected into the
   voice agent's instructions. It is never stored on the interview record — it
   exists exactly as long as the session does.
4. **Live voice interview** — a real-time speech-to-speech agent
   (voice.foliofyx.in WebSocket: STT → LLM → TTS) greets them by name and runs
   the conversation. Because it has read the resume it asks things like
   *"At PhonePe you cut settlement p99 from 900ms to 320ms — walk me through
   how"* and probes claims that don't add up.
5. **Integrity, throughout** — face match, multiple-face detection, tab-switch
   flags, optional phone detection; live integrity score with auto-terminate
   below the configured threshold.
6. **Transcript syncs live** to the backend after every turn.

### One-time link guarantee
- A **completed interview can never be reopened** — refreshing the page shows
  "This interview has already been completed" (enforced server-side with 409s
  on start/submit/transcript writes, not just UI).
- **Ended by mistake?** The recruiter's **Reschedule** action (Interviews table,
  ↺ icon on completed rows) wipes the previous attempt (transcript, scores,
  integrity, decision) and **re-arms the same link + code** for a fresh attempt.

---

## Stage 5 — Scoring + report (automatic)

The moment the interview ends:
- Strict-rubric LLM scoring (~30s): overall / technical / communication /
  confidence, per-topic breakdown, strengths & weaknesses quoting the actual
  transcript, honest `strong_hire → no_hire` recommendation
- PDF report generated; integrity flag timeline included
- Interview auto-moves to **In review** in the decision workflow

---

## Stage 6 — Decision

**Where:** `Recruiter → Interviews` (one screen)

- Sort by **JD fit**, filter by status, search anything
- Columns: JD fit (AI pick flags) · interview Score · AI Recommendation ·
  **Decision dropdown** (`pending → in_review → in_process → accepted/rejected`)
- The candidate sees the status change in their dashboard **within seconds** —
  no silent rejections
- Full report + transcript one click away; API cost per interview on the
  Usage page

---

## The USPs (what nobody else offers together)

1. **Resume intelligence (RAG), not resume keyword-matching** — every resume
   becomes a structured profile + semantic chunks; survives any layout.
2. **An interviewer with a brain** — the live voice AI has *read* the resume and
   interviews them about their actual work; a temporary per-session memory,
   recruiter-toggleable per job.
3. **JD-match shortlisting with receipts** — not a black-box score: skill
   overlap, matched/missing skills, AI reasoning, gaps. AI suggests, human decides.
4. **One-time interview links with a safety net** — links work exactly once
   (server-enforced); a mistake is one Reschedule click away.
5. **Real-time speech-to-speech interviews** — sub-second turn-taking voice
   agent, not "record a video answer" async screening.
6. **Integrity that's fair** — face-ID match, multi-face/phone/tab detection
   with warning ladders before deductions, and full timestamped evidence.
7. **Two interview philosophies** — dynamic AI conversation or the recruiter's
   exact scripted questions. Per job, one toggle.
8. **Radical cost transparency** — every LLM/STT/TTS call logged with real
   dollar cost, per interview, on the Usage page.

---

## Operational notes

- **LLM provider** is configured in `backend/.env` (`LLM_PROVIDER=groq`
  recommended — resume structuring in ~2s vs ~2min on local Ollama).
- **Voice service** health shows as a green/red dot in the interview top bar and
  on the recruiter Usage page (sessions, connect rate, errors, failures).
- Demo logins: `recruiter@demo.com` / `password123` (recruiter),
  `candidate@demo.com` / `password123` (candidate).
