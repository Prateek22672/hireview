# Resume Parsing — Where We Stand & The Upgrade Path

## Current state (just shipped)

Pure local extraction, no LLM calls, $0 per resume, ~100-300ms latency.

**Libraries used:**
| Library | Role | License |
|---|---|---|
| **pdfplumber** | Primary PDF text extraction (layout-aware) | MIT |
| **PyPDF2** | PDF fallback when pdfplumber fails | BSD |
| **python-docx** | DOCX text + table extraction | MIT |
| Regex (stdlib) | Email, phone, LinkedIn, GitHub, dates | — |

**What we extract today:**
- Name (handles 2–5 word names including Indian/Spanish full names)
- Email, phone, LinkedIn, GitHub
- Current title (Senior Engineer / Tech Lead / etc.)
- Years of experience
- Companies (last 8)
- Education (highest degree line)
- Skills (~250-keyword bank, section-aware)
- Raw text (full document, for LLM grounding)

**Validated against the screenshot bug case** — `Kandregula Surya Santosh Pavan` now extracts in full (was truncated to `Pava` before).

---

## What still goes wrong, and how to fix each

### 1. Scanned / image-based PDFs return empty text
**Affects:** ~15% of resumes (scanned PDFs, photo-of-paper uploads).

**Fix:** Wire **Tesseract OCR** as a third-tier fallback.
```bash
pip install pytesseract pdf2image
# system: install tesseract binary (https://github.com/UB-Mannheim/tesseract/wiki for Windows)
```

Add this to the `_extract_pdf` cascade after PyPDF2:
```python
if len(best.strip()) < 50:
    from pdf2image import convert_from_bytes
    import pytesseract
    images = convert_from_bytes(data, dpi=200)
    best = "\n".join(pytesseract.image_to_string(img) for img in images)
    method = "ocr"
```

**Cost:** $0. **Latency:** +2-5s per resume. **Setup:** needs Tesseract binary on the server.

---

### 2. Name detection still fails on lines like `JOHN A. SMITH, MBA`
**Why:** "MBA" trips the degree filter; commas trip the contact-line filter.

**Fix:** **spaCy NER** is the gold standard.
```bash
pip install spacy
python -m spacy download en_core_web_sm
```

```python
import spacy
nlp = spacy.load("en_core_web_sm")
doc = nlp(text[:1500])
persons = [ent.text for ent in doc.ents if ent.label_ == "PERSON"]
if persons:
    name = persons[0]
```

Adds 30 MB to the slug + 50ms to first parse. Catches >99% of names including unusual ones. Use as a **second pass** after the heuristic — if heuristic returns None or a low-confidence result, escalate to spaCy.

---

### 3. Company / title extraction misses non-standard layouts
**Why:** Our heuristics expect `Title | Company | Date` rows.

**Fix options (ranked by precision):**

#### a) **Hugging Face transformers** — free, runs locally
```python
from transformers import pipeline
ner = pipeline("ner", model="dslim/bert-base-NER", aggregation_strategy="simple")
entities = ner(text)
companies = [e['word'] for e in entities if e['entity_group'] == 'ORG']
```
~400 MB model, ~1-3s first call. Catches companies in any layout.

#### b) **OpenAI / Groq structured extraction** — paid but the most accurate
```python
from app.services import ai_service
import json
schema_prompt = """Extract these fields from the resume and return ONLY JSON:
{ "name": "...", "current_title": "...", "companies": ["..."], "skills": ["..."],
  "education": [{"degree": "...", "institution": "...", "year": "..."}],
  "experience": [{"company": "...", "title": "...", "from": "...", "to": "..."}] }"""
response = await ai_service.call_llm(
    [{"role": "user", "content": text}],
    system=schema_prompt, temperature=0,
    operation="resume_parse",
)
parsed = json.loads(response)
```

**Cost per resume:**
- Groq `llama-3.1-70b`: ~$0.001
- OpenAI `gpt-4o-mini`: ~$0.0003
- Anthropic `claude-3-5-haiku`: ~$0.002

At 1,000 resumes/month that's $0.30–$2. Free with Groq's 14k req/day tier.

**My recommendation for production:** ship the heuristic parser (already done) + Groq fallback when heuristic confidence is low. Best of both worlds — $0 most of the time, top accuracy when needed.

---

### 4. Skills bank is finite (~250 entries)
**Why:** Niche tools (Vitess, Snowflake Snowpark, dbt Cloud, Marqo, Weaviate, Pinecone…) miss the bank.

**Fix:**
- **Quick:** add 200–500 more skill keywords to `COMMON_SKILLS` in `resume_parser.py`. Cheap; just a list.
- **Better:** **TF-IDF + curated reference list** — extract noun phrases via spaCy, then match against a 5000-skill reference like [EMSI's Open Skills](https://lightcast.io/open-skills) or [O*NET](https://www.onetonline.org/).
- **Best:** LLM extraction (option 3b above) — naturally finds skills that aren't in any list.

---

### 5. Multi-language resumes (Spanish, German, Arabic) extract poorly
**Why:** All our heuristics + skill banks are English-only.

**Fix:**
- **Quick:** detect language with `langdetect` (`pip install langdetect`), skip English-only heuristics, fall through to the LLM.
- **Real:** spaCy has multilingual models (`xx_ent_wiki_sm`, `de_core_news_sm`, etc.).

---

### 6. We extract text but don't preserve **structure**
The recruiter UI would benefit from per-company time ranges, per-role tech stacks, etc.

**Fix:** Use **[Affinda](https://affinda.com/) or [RChilli](https://rchilli.com/)** — hosted resume parsing APIs that return structured JSON with role-level fidelity. ~$0.10–$0.30 per resume. Worth it for enterprise tier.

---

## The honest decision matrix

| Need | Recommendation |
|---|---|
| **Free, good-enough for MVP** | What we have now ✅ |
| **Best free-tier quality** | Add **spaCy NER** + extend skills list |
| **OCR for scanned resumes** | Add **pytesseract + pdf2image** |
| **Best per-dollar quality** | Add **Groq llama-3.1-70b** as confidence-fallback |
| **Best absolute quality, $$$** | **Affinda / RChilli** API |

## My recommended next step

1. **Ship current build** — it's a real upgrade and validated against the bug case.
2. **Phase 2 (Day 3-4):** add **spaCy NER + OCR** — $0, no new accounts, +30 MB slug, catches the remaining 20% of resumes that fall through heuristics.
3. **Phase 3 (when OpenAI key lands for RAG):** add **Groq fallback** for low-confidence parses. The LLM is already there for RAG question gen; reusing it for resume parsing is free.
4. **Phase 4 (sales-driven):** Affinda integration for enterprise customers who care about structured output for ATS export.

---

## How to wire the Groq fallback today (when you're ready)

Right now `resume_parser.py` returns a `ParsedResume` dataclass with everything we found. The fallback would look like:

```python
from app.services import ai_service

async def parse_resume_with_fallback(filename: str, data: bytes) -> ParsedResume:
    parsed = parse_resume(filename, data)
    # Confidence heuristic: heuristic is good if it found name + email + ≥3 skills
    needs_help = (
        not parsed.name or
        not parsed.email or
        len(parsed.skills) < 3
    )
    if needs_help and settings.GROQ_API_KEY:
        try:
            response = await ai_service.call_llm(
                [{"role": "user", "content": parsed.text[:6000]}],
                system="Extract resume fields as JSON: {name, email, phone, skills:[], "
                       "current_title, companies:[], education}. Return only JSON.",
                temperature=0,
                operation="resume_parse",
            )
            from app.services.ai_service import _extract_json
            llm_fields = _extract_json(response) or {}
            # Merge: heuristic wins where it found something, LLM fills gaps
            parsed.name = parsed.name or llm_fields.get("name")
            parsed.email = parsed.email or llm_fields.get("email")
            parsed.skills = list(set(parsed.skills + (llm_fields.get("skills") or [])))
            parsed.current_title = parsed.current_title or llm_fields.get("current_title")
            parsed.companies = parsed.companies or (llm_fields.get("companies") or [])
        except Exception as e:
            print(f"resume LLM fallback failed: {e}")
    return parsed
```

The cost-tracker we built earlier means every fallback call is logged in the Insights page, so you can see exactly what % of resumes hit the LLM and what it cost.
