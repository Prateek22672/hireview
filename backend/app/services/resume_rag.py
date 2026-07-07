"""
Resume RAG — the platform's resume-intelligence pipeline.

Turns any resume (however it's designed or laid out) into:
  1. A structured PROFILE  — LLM-normalized JSON (experience, projects, skills…)
  2. Section-aware CHUNKS  — one retrieval unit per job / project / section,
                             each with keywords + weight (+ optional embedding)
  3. A per-interview BRAIN — compact context block the AI interviewer is loaded
                             with at interview start (temporary, assembled fresh
                             per session; never stored on the interview row)
  4. A JD MATCH            — blended deterministic + LLM fit score vs a job

Design decisions (why it's built this way):
  * STRUCTURE-AWARE chunking, not fixed-size windows. A resume is not prose —
    the natural retrieval unit is "one role at one company" or "one project".
    Fixed 512-token windows slice a job entry in half and destroy retrieval
    quality. We chunk on semantic boundaries and only fall back to
    paragraph-window chunking when structuring fails.
  * TWO-LAYER extraction. The local heuristic parser (resume_parser.py) always
    runs first — zero-cost regex/section extraction that never fails. The LLM
    structuring pass runs on top and, when it succeeds, produces the richer
    profile. If the LLM is down/slow the pipeline still yields useful chunks.
  * HYBRID retrieval. BM25-lite lexical scoring + keyword-boost always works
    (no external calls); cosine over OpenAI embeddings is layered on when an
    OPENAI_API_KEY is configured. At resume scale (8–25 chunks) lexical
    retrieval is already strong; embeddings add robustness for paraphrased
    queries ("distributed systems" → "microservices at scale").
  * The LLM used is whatever LLM_PROVIDER is configured (Groq recommended) —
    every call is cost-tracked through ai_service.call_llm.
"""
from __future__ import annotations

import json
import math
import re
import uuid
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from app.core.config import settings
from app.services.resume_parser import COMMON_SKILLS, parse_resume as parse_resume_file


# ─────────────────────────────────────────────────────────────────────────────
# Tokenization + keywords
# ─────────────────────────────────────────────────────────────────────────────
_STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "in", "on", "at", "to", "for", "with",
    "by", "as", "is", "are", "was", "were", "be", "been", "it", "its", "this",
    "that", "these", "those", "i", "my", "we", "our", "you", "your", "they",
    "their", "from", "into", "over", "under", "about", "than", "then", "so",
    "such", "have", "has", "had", "do", "does", "did", "will", "would", "can",
    "could", "should", "may", "might", "not", "no", "but", "if", "using",
    "used", "use", "etc", "eg", "ie", "via", "per", "across", "within",
}

_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9+#.\-]{1,}", re.IGNORECASE)


def _tokenize(text: str) -> List[str]:
    return [t.lower() for t in _TOKEN_RE.findall(text or "") if t.lower() not in _STOPWORDS]


def _extract_keywords(text: str, extra: Optional[List[str]] = None) -> List[str]:
    """Tech-skill keywords found in the text (from the ~250-term bank) plus
    any extra terms the caller wants pinned (e.g. company names)."""
    found: set = set()
    lower = (text or "").lower()
    for skill in COMMON_SKILLS:
        pattern = r"(?<![A-Za-z0-9])" + re.escape(skill) + r"(?![A-Za-z0-9])"
        if re.search(pattern, lower):
            found.add(skill)
    for e in (extra or []):
        if e and len(e) >= 2:
            found.add(e.lower())
    return sorted(found)


# ─────────────────────────────────────────────────────────────────────────────
# 1) LLM structuring — normalize ANY resume layout into one canonical profile
# ─────────────────────────────────────────────────────────────────────────────
_STRUCTURE_SYSTEM = """You are a world-class resume parser. Read the resume text (which may be
messy — multi-column layouts, tables, decorative headers) and return a SINGLE JSON object:

{
  "headline": "their professional identity in <= 12 words, e.g. 'Senior Backend Engineer — payments & distributed systems'",
  "summary": "2-3 sentence factual summary of who this person is professionally",
  "total_experience_years": <number>,
  "skills": {
    "core": ["strongest 5-10 skills, the ones their experience actually demonstrates"],
    "secondary": ["other real skills mentioned"],
    "tools": ["tools/platforms: AWS, Docker, Jira..."]
  },
  "experience": [
    {
      "company": "...", "title": "...", "start": "Jan 2022", "end": "Present",
      "duration": "2 yrs 3 mos",
      "highlights": ["what they actually DID/BUILT/ACHIEVED — keep numbers and impact verbatim"],
      "technologies": ["tech used in THIS role"]
    }
  ],
  "projects": [
    {"name": "...", "description": "1-2 sentences", "technologies": [...], "impact": "metric/outcome if stated, else null"}
  ],
  "education": [{"degree": "...", "institution": "...", "year": "..."}],
  "certifications": ["..."],
  "achievements": ["awards, publications, notable numbers"],
  "links": {"linkedin": null, "github": null, "portfolio": null}
}

RULES:
- Extract ONLY what is in the text. NEVER invent companies, dates, numbers, or skills.
- Keep quantified impact statements verbatim ("reduced p99 latency 40%").
- If a section is absent, use an empty array / null. Do not pad.
- Return ONLY the JSON object. No markdown fences, no commentary."""


async def structure_resume(raw_text: str, *, candidate_id: Optional[str] = None,
                           company_id: Optional[str] = None) -> Optional[Dict]:
    """LLM pass: normalize the resume into the canonical profile. Returns None on failure."""
    from app.services import ai_service
    if not raw_text or len(raw_text.strip()) < 80:
        return None
    try:
        response = await ai_service.call_llm(
            [{"role": "user", "content": f"Resume text:\n\n{raw_text[:9000]}"}],
            system=_STRUCTURE_SYSTEM,
            temperature=0.1,
            operation="resume_structuring",
            company_id=company_id,
        )
    except Exception as e:
        print(f"[rag] structuring LLM call failed: {e!r}")
        return None

    parsed = ai_service._extract_json(response)
    if not isinstance(parsed, dict):
        print(f"[rag] structuring parse failed. Raw head: {response[:300]!r}")
        return None

    # Minimal shape validation + coercion so downstream code can trust the keys.
    parsed.setdefault("headline", "")
    parsed.setdefault("summary", "")
    parsed.setdefault("total_experience_years", 0)
    skills = parsed.get("skills") or {}
    if isinstance(skills, list):  # some models flatten — recover
        skills = {"core": skills[:10], "secondary": skills[10:], "tools": []}
    skills.setdefault("core", []); skills.setdefault("secondary", []); skills.setdefault("tools", [])
    parsed["skills"] = skills
    for key in ("experience", "projects", "education", "certifications", "achievements"):
        if not isinstance(parsed.get(key), list):
            parsed[key] = []
    return parsed


def _profile_from_heuristics(raw_text: str) -> Dict:
    """Fallback profile assembled from the zero-cost local parser. Poorer than the
    LLM profile but never fails — the pipeline always produces something usable."""
    p = parse_resume_file("resume.txt", raw_text.encode("utf-8", errors="ignore"))
    return {
        "headline": p.current_title or "",
        "summary": "",
        "total_experience_years": p.experience_years or 0,
        "skills": {"core": (p.skills or [])[:10], "secondary": (p.skills or [])[10:], "tools": []},
        "experience": [{"company": c, "title": p.current_title or "", "start": "", "end": "",
                        "duration": "", "highlights": [], "technologies": []}
                       for c in (p.companies or [])],
        "projects": [],
        "education": ([{"degree": p.education, "institution": "", "year": ""}] if p.education else []),
        "certifications": [],
        "achievements": [],
        "links": {"linkedin": p.linkedin, "github": p.github, "portfolio": None},
        "_heuristic_only": True,
    }


# ─────────────────────────────────────────────────────────────────────────────
# 2) Chunking — structure-aware first, windowed fallback second
# ─────────────────────────────────────────────────────────────────────────────
def _mk_chunk(section: str, title: str, content: str, weight: float,
              extra_keywords: Optional[List[str]] = None) -> Dict:
    content = (content or "").strip()
    return {
        "id": f"ch_{uuid.uuid4().hex[:10]}",
        "section": section,       # experience | project | skills | education | summary | certification | achievement | other
        "title": (title or "").strip()[:160],
        "content": content[:1400],
        "keywords": _extract_keywords(f"{title} {content}", extra_keywords),
        "weight": weight,          # retrieval prior: experience/projects carry the interview signal
    }


def chunk_resume(profile: Dict, raw_text: str) -> List[Dict]:
    """
    Structure-aware chunking. One chunk per semantic unit:
      - each experience entry (company+role)  weight 1.0  ← richest interview signal
      - each project                          weight 0.95
      - skills matrix                         weight 0.8
      - summary/headline                      weight 0.7
      - each education entry                  weight 0.5
      - certifications / achievements         weight 0.6
    Falls back to paragraph-window chunks over the raw text when the profile
    is heuristic-only or yielded nothing substantive.
    """
    chunks: List[Dict] = []

    # Summary / identity card
    identity = " — ".join(x for x in [profile.get("headline"), profile.get("summary")] if x)
    if identity:
        chunks.append(_mk_chunk("summary", "Professional summary", identity, 0.7))

    # Experience entries — the core of the brain
    for exp in profile.get("experience", []):
        if not isinstance(exp, dict):
            continue
        company = exp.get("company") or ""
        title = exp.get("title") or ""
        dates = " – ".join(x for x in [exp.get("start"), exp.get("end")] if x)
        head = f"{title} @ {company}" + (f" ({dates})" if dates else "")
        body_parts = []
        if exp.get("duration"):
            body_parts.append(f"Duration: {exp['duration']}")
        highlights = [h for h in (exp.get("highlights") or []) if h]
        if highlights:
            body_parts.append("Highlights: " + " • ".join(highlights))
        techs = [t for t in (exp.get("technologies") or []) if t]
        if techs:
            body_parts.append("Technologies: " + ", ".join(techs))
        body = "\n".join(body_parts)
        if company or title or body:
            chunks.append(_mk_chunk("experience", head, body or head, 1.0,
                                    extra_keywords=[company] + techs))

    # Projects
    for proj in profile.get("projects", []):
        if not isinstance(proj, dict):
            continue
        name = proj.get("name") or "Project"
        body_parts = [proj.get("description") or ""]
        techs = [t for t in (proj.get("technologies") or []) if t]
        if techs:
            body_parts.append("Technologies: " + ", ".join(techs))
        if proj.get("impact"):
            body_parts.append(f"Impact: {proj['impact']}")
        chunks.append(_mk_chunk("project", name, "\n".join(p for p in body_parts if p), 0.95,
                                extra_keywords=techs))

    # Skills matrix
    sk = profile.get("skills") or {}
    skill_lines = []
    if sk.get("core"):
        skill_lines.append("Core: " + ", ".join(map(str, sk["core"])))
    if sk.get("secondary"):
        skill_lines.append("Secondary: " + ", ".join(map(str, sk["secondary"])))
    if sk.get("tools"):
        skill_lines.append("Tools: " + ", ".join(map(str, sk["tools"])))
    if skill_lines:
        chunks.append(_mk_chunk("skills", "Skills", "\n".join(skill_lines), 0.8))

    # Education
    for edu in profile.get("education", []):
        if not isinstance(edu, dict):
            continue
        head = " — ".join(x for x in [edu.get("degree"), edu.get("institution"), str(edu.get("year") or "")] if x)
        if head:
            chunks.append(_mk_chunk("education", head, head, 0.5))

    # Certifications + achievements (grouped — individually they're one-liners)
    certs = [c for c in profile.get("certifications", []) if c]
    if certs:
        chunks.append(_mk_chunk("certification", "Certifications", " • ".join(map(str, certs)), 0.6))
    achievements = [a for a in profile.get("achievements", []) if a]
    if achievements:
        chunks.append(_mk_chunk("achievement", "Achievements", " • ".join(map(str, achievements)), 0.6))

    # Substantive? Structure-aware chunking succeeded if we got real experience/
    # project content. Otherwise fall back to windowed chunks over raw text.
    substantive = [c for c in chunks if c["section"] in ("experience", "project") and len(c["content"]) > 40]
    if not substantive and raw_text:
        chunks.extend(_window_chunks(raw_text))

    return chunks


def _window_chunks(raw_text: str, target: int = 600, overlap: int = 120) -> List[Dict]:
    """Fallback: paragraph-grouped windows with overlap, split on sentence-ish
    boundaries so no chunk starts/ends mid-thought. Used only when the resume
    resisted structuring (scanned PDFs with broken text order, exotic layouts)."""
    text = re.sub(r"\n{3,}", "\n\n", (raw_text or "").strip())
    if not text:
        return []
    paras = [p.strip() for p in text.split("\n\n") if p.strip()]
    chunks: List[Dict] = []
    buf = ""
    for p in paras:
        if len(buf) + len(p) + 2 <= target or not buf:
            buf = (buf + "\n\n" + p).strip()
        else:
            chunks.append(_mk_chunk("other", f"Resume section {len(chunks) + 1}", buf, 0.6))
            # Overlap: carry the tail of the previous buffer for context continuity
            tail = buf[-overlap:]
            cut = tail.find(". ")
            buf = ((tail[cut + 2:] if cut != -1 else tail) + "\n\n" + p).strip()
    if buf:
        chunks.append(_mk_chunk("other", f"Resume section {len(chunks) + 1}", buf, 0.6))
    return chunks


# ─────────────────────────────────────────────────────────────────────────────
# 3) Optional embeddings (OpenAI) — layered on top of lexical retrieval
# ─────────────────────────────────────────────────────────────────────────────
async def embed_texts(texts: List[str]) -> Optional[List[List[float]]]:
    """Embed with OpenAI when configured; None (gracefully) otherwise."""
    if not settings.OPENAI_API_KEY or not texts:
        return None
    try:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
        resp = await client.embeddings.create(
            model=settings.OPENAI_EMBEDDING_MODEL or "text-embedding-3-small",
            input=[t[:2000] for t in texts],
        )
        return [d.embedding for d in resp.data]
    except Exception as e:
        print(f"[rag] embeddings unavailable: {e}")
        return None


def _cosine(a: List[float], b: List[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1e-9
    nb = math.sqrt(sum(y * y for y in b)) or 1e-9
    return dot / (na * nb)


# ─────────────────────────────────────────────────────────────────────────────
# 4) Hybrid retrieval — BM25-lite + keyword boost + optional cosine
# ─────────────────────────────────────────────────────────────────────────────
def retrieve_chunks(chunks: List[Dict], query: str, k: int = 4,
                    query_embedding: Optional[List[float]] = None) -> List[Dict]:
    """Rank chunks against a query. Deterministic, dependency-free lexical core;
    cosine similarity blended in when both sides have embeddings."""
    if not chunks or not query:
        return []
    q_tokens = _tokenize(query)
    if not q_tokens:
        return chunks[:k]

    n = len(chunks)
    # Document frequency for IDF
    df: Dict[str, int] = {}
    chunk_tokens: List[List[str]] = []
    for c in chunks:
        toks = _tokenize(f"{c.get('title', '')} {c.get('content', '')}")
        chunk_tokens.append(toks)
        for t in set(toks):
            df[t] = df.get(t, 0) + 1

    avg_len = (sum(len(t) for t in chunk_tokens) / n) or 1.0
    k1, b = 1.4, 0.6  # BM25 params tuned for short chunks

    scored: List[Tuple[float, Dict]] = []
    for c, toks in zip(chunks, chunk_tokens):
        tf: Dict[str, int] = {}
        for t in toks:
            tf[t] = tf.get(t, 0) + 1
        score = 0.0
        for qt in q_tokens:
            f = tf.get(qt, 0)
            if not f:
                continue
            idf = math.log(1 + (n - df.get(qt, 0) + 0.5) / (df.get(qt, 0) + 0.5))
            score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * len(toks) / avg_len))
        # Keyword boost: query terms that hit curated chunk keywords count double
        kw = set(c.get("keywords") or [])
        kw_hits = sum(1 for qt in q_tokens if qt in kw)
        score += kw_hits * 1.5
        # Section prior
        score *= float(c.get("weight") or 1.0)
        # Embedding blend when available
        emb = c.get("embedding")
        if query_embedding and emb:
            score += 4.0 * _cosine(query_embedding, emb)
        if score > 0:
            scored.append((score, c))

    scored.sort(key=lambda x: -x[0])
    top = [c for _, c in scored[:k]]
    return top if top else sorted(chunks, key=lambda c: -float(c.get("weight") or 0))[:k]


# ─────────────────────────────────────────────────────────────────────────────
# 5) The interview BRAIN — temporary per-session context block
# ─────────────────────────────────────────────────────────────────────────────
def build_brain_context(profile: Optional[Dict], chunks: Optional[List[Dict]],
                        max_chars: int = 4200) -> str:
    """
    Assemble the resume-intelligence block the AI interviewer is loaded with.
    Compact, factual, prioritized: identity → experience → projects → skills.
    Assembled fresh at interview start and passed into the session prompt only —
    it is never persisted on the interview (the "temporary room" property).
    """
    if not profile and not chunks:
        return ""
    lines: List[str] = []
    p = profile or {}
    if p.get("headline"):
        lines.append(f"Identity: {p['headline']}")
    if p.get("total_experience_years"):
        lines.append(f"Total experience: ~{p['total_experience_years']} years")
    sk = p.get("skills") or {}
    if sk.get("core"):
        lines.append("Core skills: " + ", ".join(map(str, sk["core"][:10])))
    if p.get("summary"):
        lines.append(f"Summary: {p['summary']}")

    # Chunks in priority order (weight desc, experience/projects first)
    ordered = sorted(chunks or [], key=lambda c: -float(c.get("weight") or 0))
    body: List[str] = []
    for c in ordered:
        entry = f"[{c.get('section', 'info').upper()}] {c.get('title', '')}\n{c.get('content', '')}".strip()
        body.append(entry)

    header = "\n".join(lines)
    out = header
    for entry in body:
        if len(out) + len(entry) + 2 > max_chars:
            break
        out += "\n\n" + entry
    return out.strip()


# ─────────────────────────────────────────────────────────────────────────────
# 6) Build pipeline — candidate → profile + chunks (background task entry)
# ─────────────────────────────────────────────────────────────────────────────
async def build_candidate_rag(candidate_id: str) -> bool:
    """
    Full pipeline for one candidate: structure (LLM w/ heuristic fallback) →
    chunk → (optional) embed → persist on the Candidate row. Safe to re-run:
    it rebuilds from candidate.resume_text each time.
    """
    from app.core.database import SessionLocal
    from app.models.models import Candidate

    db = SessionLocal()
    try:
        cand = db.query(Candidate).filter(Candidate.id == candidate_id).first()
        if not cand:
            print(f"[rag] candidate {candidate_id} not found")
            return False
        raw = (cand.resume_text or "").strip()
        if len(raw) < 80:
            cand.rag_status = "failed"
            cand.rag_updated_at = datetime.utcnow()
            db.commit()
            print(f"[rag] {candidate_id}: resume_text too short to build RAG")
            return False

        cand.rag_status = "building"
        db.commit()

        profile = await structure_resume(raw, candidate_id=candidate_id)
        if not profile:
            profile = _profile_from_heuristics(raw)
        chunks = chunk_resume(profile, raw)

        # Optional embeddings — one call for all chunks
        embs = await embed_texts([f"{c['title']}\n{c['content']}" for c in chunks])
        if embs:
            for c, e in zip(chunks, embs):
                c["embedding"] = e

        # Enrich the flat candidate fields from the profile when they're better
        sk = profile.get("skills") or {}
        flat_skills = sorted({str(s) for s in (sk.get("core", []) + sk.get("secondary", [])) if s})
        if flat_skills and len(flat_skills) > len(cand.skills or []):
            cand.skills = flat_skills
        try:
            years = float(profile.get("total_experience_years") or 0)
            if years and not cand.experience_years:
                cand.experience_years = years
        except (TypeError, ValueError):
            pass

        cand.resume_profile = profile
        cand.resume_chunks = chunks
        cand.rag_status = "ready"
        cand.rag_updated_at = datetime.utcnow()
        db.commit()
        print(f"[rag] {candidate_id}: profile + {len(chunks)} chunks ready "
              f"({'llm' if not profile.get('_heuristic_only') else 'heuristic'}"
              f"{'+embeddings' if embs else ''})")
        return True
    except Exception as e:
        print(f"[rag] build failed for {candidate_id}: {e}")
        try:
            cand = db.query(Candidate).filter(Candidate.id == candidate_id).first()
            if cand:
                cand.rag_status = "failed"
                cand.rag_updated_at = datetime.utcnow()
                db.commit()
        except Exception:
            pass
        return False
    finally:
        db.close()


# ─────────────────────────────────────────────────────────────────────────────
# 7) JD ↔ candidate matching — deterministic core + LLM reasoning
# ─────────────────────────────────────────────────────────────────────────────
def _deterministic_match(profile: Dict, chunks: List[Dict], jd_text: str,
                         topics: List[str]) -> Dict:
    """Zero-cost fit signals: skill overlap + topic coverage + experience depth.
    Always available even when the LLM is down."""
    jd_keywords = set(_extract_keywords(jd_text + " " + " ".join(topics or [])))
    cand_keywords: set = set()
    for c in chunks or []:
        cand_keywords.update(c.get("keywords") or [])
    sk = (profile or {}).get("skills") or {}
    for s in (sk.get("core", []) + sk.get("secondary", []) + sk.get("tools", [])):
        cand_keywords.add(str(s).lower())

    matched = sorted(jd_keywords & cand_keywords)
    missing = sorted(jd_keywords - cand_keywords)
    overlap_pct = round(100 * len(matched) / len(jd_keywords)) if jd_keywords else 0

    try:
        years = float((profile or {}).get("total_experience_years") or 0)
    except (TypeError, ValueError):
        years = 0.0
    # Experience curve: 0y→0, 2y→50, 4y→75, 8y+→100 (diminishing returns)
    exp_score = min(100.0, 100 * (1 - math.exp(-years / 3.5)))

    base = 0.7 * overlap_pct + 0.3 * exp_score
    return {
        "skill_overlap_pct": overlap_pct,
        "matched_skills": matched[:25],
        "missing_skills": missing[:15],
        "experience_years": years,
        "deterministic_score": round(base, 1),
    }


_MATCH_SYSTEM = """You are a rigorous technical recruiter. Score how well a candidate fits a job.

Return ONLY a JSON object:
{
  "score": <0-100 integer — overall fit>,
  "verdict": "strong_fit" | "good_fit" | "partial_fit" | "weak_fit",
  "reasons": ["3-5 concrete reasons, citing the candidate's ACTUAL experience"],
  "gaps": ["1-3 genuine gaps vs the JD requirements"],
  "one_liner": "one sentence a recruiter can read at a glance"
}

RULES:
- Judge on demonstrated experience, not keyword presence. A skill listed but never
  used in a role counts less than one used for years.
- Be honest about gaps. Do not inflate. 85+ means you'd fast-track this person.
- Never invent experience the candidate does not have."""


async def match_candidate_to_jd(profile: Dict, chunks: List[Dict], jd_text: str,
                                topics: List[str], job_title: str,
                                *, interview_id: Optional[str] = None,
                                company_id: Optional[str] = None) -> Dict:
    """Blend: 40% deterministic (skill overlap + experience) + 60% LLM judgment.
    Falls back to deterministic-only when the LLM fails."""
    from app.services import ai_service

    det = _deterministic_match(profile, chunks, jd_text, topics)
    brain = build_brain_context(profile, chunks, max_chars=3200)

    llm_part: Optional[Dict] = None
    if brain:
        user_msg = (
            f"JOB: {job_title}\n"
            f"KEY TOPICS: {', '.join(topics or [])}\n"
            f"JOB DESCRIPTION:\n{(jd_text or '(none provided)')[:2500]}\n\n"
            f"CANDIDATE (from parsed resume):\n{brain}\n\n"
            f"Signals already computed: skill overlap {det['skill_overlap_pct']}%, "
            f"~{det['experience_years']} years experience.\n"
            f"Return the JSON verdict."
        )
        try:
            response = await ai_service.call_llm(
                [{"role": "user", "content": user_msg}],
                system=_MATCH_SYSTEM,
                temperature=0.2,
                operation="jd_match",
                interview_id=interview_id,
                company_id=company_id,
            )
            parsed = ai_service._extract_json(response)
            if isinstance(parsed, dict) and "score" in parsed:
                llm_part = parsed
        except Exception as e:
            print(f"[rag] jd match LLM failed: {e}")

    if llm_part:
        try:
            llm_score = max(0.0, min(100.0, float(llm_part.get("score", 0))))
        except (TypeError, ValueError):
            llm_score = det["deterministic_score"]
        final = round(0.4 * det["deterministic_score"] + 0.6 * llm_score, 1)
        verdict = llm_part.get("verdict") or ("strong_fit" if final >= 80 else "good_fit" if final >= 65 else "partial_fit" if final >= 45 else "weak_fit")
        return {
            "score": final,
            "verdict": verdict,
            "one_liner": llm_part.get("one_liner") or "",
            "reasons": llm_part.get("reasons") or [],
            "gaps": llm_part.get("gaps") or det["missing_skills"][:3],
            "skill_overlap_pct": det["skill_overlap_pct"],
            "matched_skills": det["matched_skills"],
            "missing_skills": det["missing_skills"],
            "method": "hybrid",
            "computed_at": datetime.utcnow().isoformat(),
        }

    # Deterministic-only fallback
    final = det["deterministic_score"]
    verdict = "strong_fit" if final >= 80 else "good_fit" if final >= 65 else "partial_fit" if final >= 45 else "weak_fit"
    return {
        "score": final,
        "verdict": verdict,
        "one_liner": f"{det['skill_overlap_pct']}% skill overlap with the JD; ~{det['experience_years']:.0f} yrs experience.",
        "reasons": [f"Matches: {', '.join(det['matched_skills'][:8])}" if det["matched_skills"] else "Limited skill overlap detected."],
        "gaps": det["missing_skills"][:5],
        "skill_overlap_pct": det["skill_overlap_pct"],
        "matched_skills": det["matched_skills"],
        "missing_skills": det["missing_skills"],
        "method": "deterministic",
        "computed_at": datetime.utcnow().isoformat(),
    }
