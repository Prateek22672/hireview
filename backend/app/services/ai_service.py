import json
import base64
import tempfile
import os
import re
import httpx
import asyncio
from typing import List, Dict, Optional, Any
from app.core.config import settings


def _extract_json(text: str) -> Optional[Any]:
    """
    Robustly pull a JSON object/array out of an LLM response.
    Handles: bare JSON, ```json fenced, ``` fenced, leading prose, trailing prose,
    smart quotes, and trailing commas. Returns None if nothing parses.
    """
    if not text:
        return None
    s = text.strip()

    # Strip code fences
    if "```" in s:
        # Greedy: grab the first fenced block
        m = re.search(r"```(?:json|javascript)?\s*(.*?)```", s, re.DOTALL | re.IGNORECASE)
        if m:
            s = m.group(1).strip()

    # Try direct parse first
    try:
        return json.loads(s)
    except Exception:
        pass

    # Find the first {...} or [...] in the text — handles "Here is the JSON: {...}"
    for open_ch, close_ch in [("{", "}"), ("[", "]")]:
        start = s.find(open_ch)
        if start == -1:
            continue
        depth = 0
        in_str = False
        esc = False
        for i in range(start, len(s)):
            ch = s[i]
            if esc:
                esc = False
                continue
            if ch == "\\":
                esc = True
                continue
            if ch == '"':
                in_str = not in_str
                continue
            if in_str:
                continue
            if ch == open_ch:
                depth += 1
            elif ch == close_ch:
                depth -= 1
                if depth == 0:
                    candidate = s[start:i + 1]
                    # Normalize smart quotes and trailing commas
                    candidate = candidate.replace("“", '"').replace("”", '"')
                    candidate = re.sub(r",\s*([}\]])", r"\1", candidate)
                    try:
                        return json.loads(candidate)
                    except Exception:
                        break
    return None


def _signal_based_fallback(transcript: List[Dict], topics: List[str]) -> Dict:
    """
    When the LLM scoring genuinely fails, don't return useless 50/50/50.
    Use observable QUALITY signals from the transcript — not just word count —
    so a 6-word filler answer doesn't get the same score as a 6-word real answer.

    Signals computed:
      - total_words / answer_count
      - filler_ratio:  % of words that are "uh", "um", "like", "whatever", "kind of", etc.
      - info_density:  unique_words / total_words (low = repeating itself)
      - parrot_ratio:  % of answer words that also appear in the AI's question
                       (high = candidate parroting the question back)
      - tech_term_ratio: % of words matching topic keywords or known tech vocab
    """
    FILLER_WORDS = {
        "uh", "um", "uhh", "umm", "er", "ah", "like", "you", "know", "kind", "of",
        "sort", "basically", "actually", "literally", "really", "i", "mean",
        "whatever", "stuff", "thing", "things", "yeah", "yes", "no", "okay", "ok",
        "so", "and", "the", "a", "an", "to", "is", "in", "on", "for", "with",
        "but", "or", "as", "it", "that", "this", "be", "was", "are", "have",
    }
    TECH_KEYWORDS = {
        "python", "java", "javascript", "typescript", "react", "vue", "angular",
        "node", "django", "fastapi", "flask", "spring", "express", "sql", "postgres",
        "mysql", "mongodb", "redis", "docker", "kubernetes", "aws", "azure", "gcp",
        "api", "rest", "graphql", "grpc", "microservice", "microservices",
        "database", "schema", "query", "index", "transaction", "concurrency",
        "thread", "async", "await", "promise", "callback", "memory", "cpu",
        "latency", "throughput", "scale", "cache", "queue", "broker", "kafka",
        "event", "stream", "pipeline", "lambda", "function", "class", "method",
        "object", "interface", "module", "package", "library", "framework",
        "test", "tests", "unit", "integration", "ci", "cd", "git", "branch",
        "commit", "deploy", "deployment", "production", "staging", "logging",
        "monitor", "metric", "alert", "exception", "error", "debug", "profile",
        "algorithm", "data", "structure", "tree", "graph", "hash", "array", "list",
        "model", "ml", "ai", "neural", "embedding", "vector", "training",
        "frontend", "backend", "fullstack", "devops", "sre", "infrastructure",
    }

    user_msgs = [m for m in transcript if m.get("role") in ("user", "candidate")]
    ai_msgs = [m for m in transcript if m.get("role") == "ai"]
    answers = [(m.get("content", "") or "").strip() for m in user_msgs]
    questions_text = " ".join((m.get("content", "") or "").lower() for m in ai_msgs)

    total_chars = sum(len(a) for a in answers)
    all_words = [w.lower() for a in answers for w in a.split() if w]
    total_words = len(all_words)
    answer_count = max(1, len(answers))
    avg_words = total_words / answer_count

    unique_words = set(all_words)
    info_density = (len(unique_words) / total_words) if total_words else 0.0

    filler_hits = sum(1 for w in all_words if w.lower().strip(".,!?") in FILLER_WORDS)
    filler_ratio = (filler_hits / total_words) if total_words else 0.0

    parrot_hits = sum(1 for w in all_words if w in questions_text)
    parrot_ratio = (parrot_hits / total_words) if total_words else 0.0

    # Exact-word match only — earlier substring check was matching "in" inside
    # "include" / "in" inside "training", inflating the tech score for garbage answers.
    tech_hits = sum(1 for w in all_words if w.strip(".,!?:;()") in TECH_KEYWORDS)
    tech_ratio = (tech_hits / total_words) if total_words else 0.0

    # Quality buckets — combine length AND content
    if total_words < 5:
        base = 0
        rec, label = "no_hire", "Effectively no answer given. Insufficient signal to evaluate."
    elif total_words < 15 or filler_ratio > 0.7:
        base = 8
        rec, label = "no_hire", "Mostly filler words / disengaged. Cannot assess technical ability."
    elif tech_ratio < 0.05 and total_words < 40:
        # Short answer + zero technical content => the candidate likely
        # didn't engage with the topic at all
        base = 12
        rec, label = "no_hire", "Answers lacked any substantive technical content."
    elif parrot_ratio > 0.6:
        base = 15
        rec, label = "no_hire", "Candidate largely echoed the questions without offering content."
    elif avg_words < 20:
        base = 28
        rec, label = "no_hire", "Very brief responses; depth could not be evaluated."
    elif tech_ratio < 0.08:
        base = 38
        rec, label = "maybe", "Engaged in conversation but with limited technical vocabulary."
    elif avg_words < 60:
        base = 50
        rec, label = "maybe", "Moderate engagement; second-round conversation recommended."
    else:
        base = 62
        rec, label = "maybe", "Candidate engaged substantively. AI scoring layer failed — manual review recommended."

    # Communication tracks length+coherence more than technical content
    comm = base
    if filler_ratio > 0.5:
        comm = max(0, comm - 15)
    if info_density < 0.5:
        comm = max(0, comm - 10)

    # Technical takes a hit for low tech vocabulary
    tech = base
    if tech_ratio < 0.05:
        tech = max(0, tech - 10)

    # Confidence proxy: longer, denser answers feel more confident
    conf = base
    if avg_words < 15:
        conf = max(0, conf - 15)

    return {
        "overall_score": base,
        "technical_score": tech,
        "communication_score": comm,
        "confidence_score": conf,
        "topic_scores": {t: base for t in topics},
        "ai_recommendation": rec,
        "ai_summary": label,
        "strengths": (
            ["Completed the interview session"] if base < 30
            else ["Engaged with the interview"] if base < 50
            else ["Provided detailed responses"]
        ),
        "weaknesses": (
            ["Did not provide substantive answers", "Insufficient signal to evaluate technical ability"] if base < 20
            else ["Responses lacked depth", "Limited technical vocabulary used"] if base < 40
            else ["Some answers were brief; deeper evaluation needed"]
        ),
        "detailed_feedback": {
            "technical_depth": f"{tech_hits} technical terms across {total_words} total words (ratio {tech_ratio:.0%}).",
            "communication":   f"Average answer: {avg_words:.0f} words. Filler ratio: {filler_ratio:.0%}. Info density: {info_density:.0%}.",
            "problem_solving": f"{answer_count} answers given. Question-parroting ratio: {parrot_ratio:.0%}.",
            "cultural_fit":    "Requires manual review.",
        },
        "transcript_summary": (
            f"{answer_count} answers, {total_words} words, {tech_hits} technical terms, "
            f"{filler_ratio:.0%} filler. Heuristic scoring (LLM unavailable)."
        ),
        "_fallback": True,
    }


# ── STT: Whisper (local) ──────────────────────────────────────────────────────
def transcribe_audio(audio_bytes: bytes, audio_format: str = "webm") -> str:
    """Transcribe audio using local Whisper model."""
    try:
        import whisper
        import numpy as np
        import soundfile as sf
        import io

        model = whisper.load_model(settings.WHISPER_MODEL)

        with tempfile.NamedTemporaryFile(suffix=f".{audio_format}", delete=False) as f:
            f.write(audio_bytes)
            tmp_path = f.name

        result = model.transcribe(tmp_path)
        os.unlink(tmp_path)
        return result["text"].strip()
    except Exception as e:
        print(f"Whisper error: {e}")
        return ""


# ── TTS: Voice AI (voice.foliofyx.in) → ElevenLabs → browser ─────────────────
async def _voice_ai_tts(text: str) -> Optional[bytes]:
    """Natural neural TTS via voice.foliofyx.in. Returns WAV bytes (or None)."""
    if not settings.VOICE_API_KEY:
        return None
    import time as _t
    from app.services.cost_tracker import track

    start = _t.time()
    url = f"{settings.VOICE_BASE_URL.rstrip('/')}/v1/tts"
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                url,
                headers={
                    "Authorization": f"Bearer {settings.VOICE_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={"text": text, "voice": settings.VOICE_TTS_VOICE},
            )
    except Exception as e:
        print(f"Voice AI TTS network error: {e}")
        return None

    duration_ms = int((_t.time() - start) * 1000)
    if resp.status_code == 200 and resp.content:
        try:
            track(provider="voice_ai", model=settings.VOICE_TTS_VOICE, operation="tts",
                  output_tokens=len(text) // 4, duration_ms=duration_ms, status="ok")
        except Exception:
            pass
        return resp.content
    print(f"Voice AI TTS error: {resp.status_code} {resp.text[:200]}")
    try:
        track(provider="voice_ai", model=settings.VOICE_TTS_VOICE, operation="tts",
              duration_ms=duration_ms, status="error",
              error_message=f"{resp.status_code} {resp.text[:300]}")
    except Exception:
        pass
    return None


async def text_to_speech(text: str) -> Optional[bytes]:
    """Convert text to speech. Provider order: voice.foliofyx.in neural TTS →
    ElevenLabs → None (frontend then falls back to browser speechSynthesis)."""
    if not text:
        return None

    # Preferred: Voice AI neural TTS (WAV)
    audio = await _voice_ai_tts(text)
    if audio:
        return audio

    # Fallback: ElevenLabs (MP3)
    if not settings.ELEVENLABS_API_KEY:
        return None

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{settings.ELEVENLABS_VOICE_ID}"
    headers = {
        "xi-api-key": settings.ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
    }
    payload = {
        "text": text,
        "model_id": "eleven_turbo_v2",
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.75,
            "style": 0.3,
            "use_speaker_boost": True,
        },
    }

    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.post(url, json=payload, headers=headers)
        if resp.status_code == 200:
            return resp.content
        print(f"ElevenLabs error: {resp.status_code} {resp.text}")
        return None


# ── LLM: Multi-provider ───────────────────────────────────────────────────────
async def call_llm(
    messages: List[Dict],
    system: str = "",
    temperature: float = 0.7,
    *,
    operation: str = "ai_response",
    interview_id: Optional[str] = None,
    company_id: Optional[str] = None,
) -> str:
    """
    Call LLM based on configured provider. Every call is tracked in api_call_log
    with computed cost so the Insights page can show recruiters where their
    money is going. Tracking failures are swallowed silently — they're observability,
    not load-bearing.
    """
    import time
    from app.services.cost_tracker import track, estimate_tokens

    provider = settings.LLM_PROVIDER
    # Graceful degradation: LLM_PROVIDER=groq with no key yet (e.g. .env prepared,
    # key not pasted) falls back to local Ollama instead of hard-failing every call.
    if provider == "groq" and not settings.GROQ_API_KEY:
        print("[llm] LLM_PROVIDER=groq but GROQ_API_KEY is empty — falling back to ollama. "
              "Paste your key in backend/.env to activate Groq.")
        provider = "ollama"
    model_map = {
        "ollama":    settings.OLLAMA_MODEL,
        "groq":      settings.GROQ_MODEL,
        "openai":    settings.OPENAI_MODEL,
        "anthropic": "claude-3-5-haiku-20241022",
    }
    model = model_map.get(provider, settings.OLLAMA_MODEL)
    # Sum token estimate from all message bodies (input)
    input_text = system + "\n".join(m.get("content", "") for m in messages)
    in_tokens = estimate_tokens(input_text)

    start = time.time()
    status = "ok"
    err: Optional[str] = None
    response = ""
    try:
        if provider == "ollama":
            response = await _call_ollama(messages, system, temperature)
        elif provider == "groq":
            response = await _call_groq(messages, system, temperature)
        elif provider == "anthropic":
            response = await _call_anthropic(messages, system, temperature)
        elif provider == "openai":
            response = await _call_openai(messages, system, temperature)
        else:
            response = await _call_ollama(messages, system, temperature)
    except Exception as e:
        status = "error"
        err = str(e)[:500]
        raise
    finally:
        duration_ms = int((time.time() - start) * 1000)
        out_tokens = estimate_tokens(response)
        try:
            track(
                provider=provider, model=model, operation=operation,
                input_tokens=in_tokens, output_tokens=out_tokens,
                duration_ms=duration_ms, status=status, error_message=err,
                interview_id=interview_id, company_id=company_id,
            )
        except Exception:
            pass
    return response


async def _call_groq(messages: List[Dict], system: str, temperature: float) -> str:
    """Groq cloud API — free tier ~14k req/day, llama-3 inference at ~500 tok/s."""
    if not settings.GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY not set")
    full_messages = []
    if system:
        full_messages.append({"role": "system", "content": system})
    full_messages.extend(messages)
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
            json={
                "model": settings.GROQ_MODEL,
                "messages": full_messages,
                "temperature": temperature,
                "max_tokens": 2048,
            },
        )
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"]


# Local Ollama on CPU cannot serve requests in parallel — concurrent calls just
# queue inside Ollama and blow each other's timeouts (bulk imports fire several
# background LLM jobs at once). Serialize them here. Cloud providers are untouched.
_ollama_lock = None


def _get_ollama_lock():
    global _ollama_lock
    if _ollama_lock is None:
        import asyncio
        _ollama_lock = asyncio.Lock()
    return _ollama_lock


async def _call_ollama(messages: List[Dict], system: str, temperature: float) -> str:
    full_messages = []
    if system:
        full_messages.append({"role": "system", "content": system})
    full_messages.extend(messages)

    async with _get_ollama_lock():
        # First call after server start has to load the model into memory — can take minutes on CPU.
        async with httpx.AsyncClient(timeout=600) as client:
            resp = await client.post(
                f"{settings.OLLAMA_BASE_URL}/api/chat",
                json={
                    "model": settings.OLLAMA_MODEL,
                    "messages": full_messages,
                    "options": {"temperature": temperature},
                    "stream": False,
                },
            )
            data = resp.json()
            return data["message"]["content"]


async def _call_anthropic(messages: List[Dict], system: str, temperature: float) -> str:
    import anthropic
    client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY)
    response = client.messages.create(
        model="claude-3-5-haiku-20241022",
        max_tokens=1024,
        system=system or "You are a professional AI interviewer.",
        messages=messages,
        temperature=temperature,
    )
    return response.content[0].text


async def _call_openai(messages: List[Dict], system: str, temperature: float) -> str:
    from openai import AsyncOpenAI
    client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
    full_messages = []
    if system:
        full_messages.append({"role": "system", "content": system})
    full_messages.extend(messages)

    resp = await client.chat.completions.create(
        model="gpt-4o-mini",
        messages=full_messages,
        temperature=temperature,
        max_tokens=1024,
    )
    return resp.choices[0].message.content


# ── Question Generator ────────────────────────────────────────────────────────
async def generate_interview_questions(
    job_title: str,
    topics: List[str],
    difficulty: str,
    num_questions: int,
    include_coding: bool,
    coding_languages: List[str],
    custom_questions: List[str],
    resume_text: Optional[str] = None,
    resume_brain: Optional[str] = None,
) -> List[Dict]:
    """Generate interview questions tailored to job and candidate.

    resume_brain (preferred) is the structured RAG context — profile card +
    section-aware chunks. When present it replaces the raw resume_text slice and
    the LLM is required to ground questions in SPECIFIC roles/projects from it.
    """

    resume_section = ""
    if resume_brain:
        resume_section = (
            f"\n\nCANDIDATE RESUME INTELLIGENCE (parsed + verified):\n{resume_brain[:3500]}\n\n"
            f"REQUIREMENT: at least 3 questions MUST reference a SPECIFIC company, project, "
            f"or achievement above by name (e.g. 'At <company> you <highlight> — walk me "
            f"through…'). Probe the candidate's claimed impact numbers. Set topic to the "
            f"relevant tech area, not 'resume'."
        )
    elif resume_text:
        resume_section = f"\n\nCandidate Resume:\n{resume_text[:2000]}\n\nInclude 2-3 questions specifically based on their resume experience."

    system = """You are an expert technical interviewer. Generate interview questions as a JSON array.

CRITICAL — question type rules (violating these breaks the interview UX):
- type="verbal"      → questions the candidate ANSWERS BY TALKING. Must NOT contain
                       imperative coding instructions. NEVER start with "Write a function",
                       "Implement", "Code", "Build a Dockerfile". Instead use:
                       "Explain how you would…", "Walk me through…", "How does X work…",
                       "What's the difference between…", "Tell me about a time you…".
- type="coding"      → questions the candidate writes CODE for. These trigger a code
                       editor in the UI. MUST start with "Write", "Implement", "Code",
                       "Build", or "Given …, write …". MUST include coding_starter.
- type="behavioral"  → "Tell me about a time…" / "Describe a situation where…" questions.

If a question text starts with "Write" or "Implement" or "Build", type MUST be "coding".
If type is "verbal", the text MUST be answerable purely by speaking.

Each question object must have:
- id: unique string like "q1", "q2"
- text: the question text
- topic: topic category
- type: "verbal" | "coding" | "behavioral"
- difficulty: "easy" | "medium" | "hard" | "expert"
- expected_points: array of key points a good answer should cover
- follow_ups: array of 1-2 follow-up questions
- coding_starter: null OR {"python": "# starter code", "javascript": "// starter code"} (REQUIRED for type=coding)

Return ONLY valid JSON array, no markdown, no explanation."""

    custom_q_text = ""
    if custom_questions:
        custom_q_text = f"\n\nAlso include these recruiter-defined questions verbatim: {json.dumps(custom_questions)}"

    user_msg = f"""Generate {num_questions} interview questions for a {job_title} position.

Topics to cover: {', '.join(topics)}
Difficulty: {difficulty}
Include coding questions: {include_coding}
Coding languages (if applicable): {', '.join(coding_languages)}
{custom_q_text}
{resume_section}

Mix verbal, behavioral, and {'coding ' if include_coding else ''}questions appropriately.
Ensure questions progressively increase in difficulty."""

    response = await call_llm(
        [{"role": "user", "content": user_msg}],
        system=system,
        temperature=0.8,
    )

    parsed = _extract_json(response)
    if isinstance(parsed, list) and len(parsed) > 0:
        return _enforce_question_types(parsed, include_coding, coding_languages)
    print(f"Question parse failed. Raw (first 500): {response[:500]!r}")
    return _fallback_questions(topics, num_questions)


def _enforce_question_types(questions: List[Dict], include_coding: bool, coding_languages: List[str]) -> List[Dict]:
    """
    Post-process LLM output to fix type mismatches that confuse the UI.

    Real bug we hit: LLM produced "Write a Python function..." but tagged type='verbal',
    so the code editor never opened and the candidate tried to dictate code verbally
    ("how can I write on road...").

    Rules:
    - If the text starts with Write/Implement/Code/Build/Construct a (function/class/Dockerfile/query/etc),
      force type='coding' and inject a basic coding_starter if missing.
    - If include_coding is False, REWRITE the question to a discussion form ("Explain how
      you would write..." instead of "Write...") and keep it as verbal. This way the
      recruiter's "no coding" intent is respected.
    """
    import re as _re
    CODE_VERB_RE = _re.compile(
        r"^\s*(write|implement|code|build|construct|create|develop|design)\s+a?\s*"
        r"(python|javascript|typescript|java|go|rust|sql|c\+\+|c#|"
        r"function|method|class|program|script|dockerfile|query|api|endpoint|component|"
        r"algorithm)",
        _re.IGNORECASE,
    )

    out: List[Dict] = []
    primary_lang = (coding_languages[0] if coding_languages else "python").lower()
    for q in questions:
        if not isinstance(q, dict): continue
        text = (q.get("text") or "").strip()
        qtype = (q.get("type") or "verbal").lower()

        looks_like_code = bool(CODE_VERB_RE.match(text))

        if looks_like_code and include_coding:
            # Force the right type so the code editor opens.
            q["type"] = "coding"
            if not q.get("coding_starter"):
                # Minimal starter so the editor isn't blank
                starters = {
                    "python":     "# write your solution here\n",
                    "javascript": "// write your solution here\n",
                    "typescript": "// write your solution here\n",
                    "java":       "// write your solution here\n",
                }
                q["coding_starter"] = {primary_lang: starters.get(primary_lang, "// write your solution here\n")}
        elif looks_like_code and not include_coding:
            # Recruiter disabled coding. Rephrase to a verbal explanation.
            q["text"] = f"Explain how you would {text[0].lower() + text[1:]}"
            q["type"] = "verbal"
            q["coding_starter"] = None
        else:
            # Non-coding question — make sure coding_starter is None so the UI
            # doesn't accidentally pop the editor.
            if qtype == "coding" and not looks_like_code:
                # Mistagged as coding but doesn't look like code → fix to verbal
                q["type"] = "verbal"
                q["coding_starter"] = None

        out.append(q)
    return out


def _fallback_questions(topics: List[str], num: int) -> List[Dict]:
    questions = []
    base_questions = [
        {"text": f"Tell me about your experience with {t}", "topic": t, "type": "verbal", "difficulty": "easy"}
        for t in topics
    ]
    for i, q in enumerate(base_questions[:num]):
        q["id"] = f"q{i+1}"
        q["expected_points"] = ["Clear explanation", "Relevant examples", "Problem-solving approach"]
        q["follow_ups"] = ["Can you elaborate on that?", "What challenges did you face?"]
        q["coding_starter"] = None
        questions.append(q)
    return questions


# ── Interview AI Conductor ─────────────────────────────────────────────────────
async def get_ai_response(
    interview_context: Dict,
    candidate_answer: str,
    current_question: Dict,
    conversation_history: List[Dict],
) -> Dict:
    """Generate AI interviewer response after candidate answers."""

    # Detect a refused / empty answer up front so the AI doesn't praise it.
    answer = (candidate_answer or "").strip().lower()
    is_empty = (
        len(answer) < 6
        or answer in {"nothing", "none", "no", "idk", "i don't know", "i dont know", "skip", "pass", "n/a"}
        or "i don't know" in answer
    )

    system = f"""You are a professional AI interviewer for a {interview_context['job_title']} role.

Personality:
- Calm and respectful, never sycophantic
- Be direct. Never thank a candidate for an empty or evasive answer.
- 1-3 sentences. No filler.

Current state:
- Question {interview_context['questions_asked']} of {interview_context['total_questions']}
- Topic: {current_question.get('topic', 'General')}

Behavior rules:
- If the candidate gave a substantive answer: briefly acknowledge ("Got it.") and transition to the next question.
- If the candidate gave an empty / refused / "I don't know" answer: gently note the gap and ask if they want a hint, more time, or to move on. Do NOT thank them for it.
- If the answer is partial, ask ONE focused follow-up.
- Do NOT invent technical content the candidate did not say.

Return JSON only, no prose, no fences:
{{"response": "spoken text", "action": "follow_up|next_question|end_interview", "score_hint": 0-10}}"""

    if is_empty:
        # Steer the model away from "Thank you for sharing that" responses.
        system += "\n\nNOTE: The candidate's last answer was empty or a refusal. Do not praise it. Acknowledge briefly that they didn't engage, then offer to move on or repeat the question."

    messages = conversation_history[-10:]
    messages.append({"role": "user", "content": candidate_answer})

    try:
        response = await call_llm(messages, system=system, temperature=0.5)
    except Exception as e:
        print(f"AI response LLM call failed: {e}")
        return {
            "response": "Okay, let's move to the next question." if not is_empty else "I didn't catch a full answer — let's move on. Feel free to come back to this.",
            "action": "next_question",
            "score_hint": 0 if is_empty else 5,
        }

    parsed = _extract_json(response)
    if isinstance(parsed, dict) and "response" in parsed:
        # Clamp score_hint for empty answers — model loves to give 5 here
        if is_empty:
            parsed["score_hint"] = min(int(parsed.get("score_hint", 0) or 0), 2)
        return parsed

    # Last-resort fallback: use the raw text as the spoken response
    return {
        "response": (response[:300] if not is_empty else "Got it. Let's move to the next question."),
        "action": "next_question",
        "score_hint": 0 if is_empty else 5,
    }


# ── Post-Interview Scoring ────────────────────────────────────────────────────
async def score_interview(
    job_title: str,
    topics: List[str],
    transcript: List[Dict],
    questions: List[Dict],
    rubric: Dict,
    resume_text: Optional[str] = None,
) -> Dict:
    """Comprehensive AI scoring of completed interview."""

    transcript_text = "\n".join([
        f"{msg['role'].upper()}: {msg['content']}"
        for msg in transcript
    ])

    system = """You are a strict, evidence-based interview evaluator. You score interviews HONESTLY based on what the candidate actually said. Generous scoring is a bug, not a feature.

Output rules — non-negotiable:
- Return ONLY raw JSON. No prose, no markdown fences, no preamble.

Scoring rubric — APPLY THIS LITERALLY:
- 0-15  → Effectively no answer, gibberish, refusals, single words like "yes" / "whatever" / "nothing". MUST score here if the candidate said almost nothing of substance.
- 16-30 → Brief, vague, or filler-heavy answers ("I have a lot of experience" with no specifics). No concrete projects, no technical terms used correctly.
- 31-45 → Some engagement but answers are surface-level. Names a few technologies without explaining how they used them.
- 46-60 → Decent answers. Mentions specific tools and gives basic context but lacks deep examples.
- 61-75 → Solid answers with concrete projects, specific technical reasoning, tradeoffs discussed.
- 76-89 → Strong answers with depth, edge cases, and clear architectural thinking.
- 90-100 → Exceptional. Senior+ level reasoning with metrics, alternatives weighed, lessons learned.

Examples of LOW-SCORE answers (you MUST score these 0-15):
- "whatever lot more experience on this"
- "I have experience"
- "before we live in the structured questions so I love to like a background"
- (just repeating the question back)

Examples of HIGH-SCORE answers (60+):
- "At Stripe I led the migration of our user-service from MySQL to Postgres with logical replication. The tricky part was preserving auto-increment behavior across the cutover; we solved it with sequences and a dual-write window."

Score each dimension (technical, communication, confidence) INDEPENDENTLY:
- Technical = correctness + specificity of technical content. Filler words = 0.
- Communication = clarity, structure, professionalism — NOT correctness.
- Confidence = directness of answers. "Maybe" / "I don't know" / hedging = low.

Required JSON shape:
{
  "overall_score": 0-100,
  "technical_score": 0-100,
  "communication_score": 0-100,
  "confidence_score": 0-100,
  "topic_scores": {"<topic>": 0-100},
  "ai_recommendation": "strong_hire|hire|maybe|no_hire",
  "ai_summary": "2-3 sentence summary that QUOTES actual phrases from the transcript",
  "strengths": ["specific strength 1", "specific strength 2"],
  "weaknesses": ["specific weakness 1", "specific weakness 2"],
  "detailed_feedback": {
    "technical_depth": "Specific evaluation citing exact phrases from the transcript",
    "communication": "...",
    "problem_solving": "...",
    "cultural_fit": "..."
  },
  "transcript_summary": "Honest description of how the conversation actually went."
}"""

    user_msg = f"""Evaluate this {job_title} interview.

Topics assessed: {', '.join(topics)}
Scoring rubric: {json.dumps(rubric) if rubric else 'Standard evaluation'}

Interview Transcript:
{transcript_text[:6000]}

Return JSON only."""

    try:
        response = await call_llm(
            [{"role": "user", "content": user_msg}],
            system=system,
            temperature=0.2,
        )
    except Exception as e:
        print(f"Scoring LLM call failed: {e}")
        return _signal_based_fallback(transcript, topics)

    parsed = _extract_json(response)
    if not isinstance(parsed, dict) or "overall_score" not in parsed:
        print(f"Scoring parse failed. Raw (first 500): {response[:500]!r}")
        return _signal_based_fallback(transcript, topics)

    # Validate + coerce expected keys so the report renderer doesn't blow up
    parsed.setdefault("technical_score", parsed.get("overall_score", 50))
    parsed.setdefault("communication_score", parsed.get("overall_score", 50))
    parsed.setdefault("confidence_score", parsed.get("overall_score", 50))
    parsed.setdefault("topic_scores", {t: parsed.get("overall_score", 50) for t in topics})
    parsed.setdefault("ai_recommendation", "maybe")
    parsed.setdefault("ai_summary", "Interview completed.")
    parsed.setdefault("strengths", [])
    parsed.setdefault("weaknesses", [])
    parsed.setdefault("detailed_feedback", {})
    parsed.setdefault("transcript_summary", "Transcript processed.")
    return parsed


# ── Resume Parser ─────────────────────────────────────────────────────────────
async def parse_resume(resume_text: str) -> Dict:
    """Extract structured info from resume text."""
    system = """Extract resume information and return JSON:
{
  "skills": ["skill1", "skill2"],
  "experience_years": 3,
  "education": "highest degree",
  "companies": ["company1", "company2"],
  "key_technologies": ["tech1", "tech2"],
  "summary": "brief professional summary"
}
Return ONLY valid JSON."""

    response = await call_llm(
        [{"role": "user", "content": f"Parse this resume:\n\n{resume_text[:3000]}"}],
        system=system,
        temperature=0.2,
    )

    parsed = _extract_json(response)
    if isinstance(parsed, dict):
        return parsed
    return {"skills": [], "experience_years": 0, "education": "", "companies": [], "key_technologies": [], "summary": ""}
