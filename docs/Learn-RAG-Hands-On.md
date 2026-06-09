# Learn RAG By Building It Into HireView

A hands-on path that teaches you Retrieval-Augmented Generation by adding it to *your own product*. You don't read about RAG — you build it, run it, watch it work, then explain it back. That's the best way to learn it.

We'll do it in 5 stages, each ~1–2 hours. By the end you'll understand embeddings, vector stores, retrieval, and grounded generation deeply enough to discuss them in interviews.

---

## What is RAG, in one paragraph

LLMs hallucinate when they don't know facts. **RAG** = *first* retrieve relevant facts from your own data, *then* hand them to the LLM along with the user's question. The LLM stops guessing because the answer is in the prompt. You go from "the AI thinks it knows" → "the AI quotes your data."

In HireView this matters because today our AI interviewer asks **generic questions**. With RAG it will ask questions that **quote the candidate's actual resume** — "I see you led the Postgres → Vitess migration at Stripe. What did you do about foreign-key constraints during the cutover?" That's the USP we keep talking about.

---

## The five things you'll learn

| Stage | Concept | Where it shows up in HireView |
|---|---|---|
| 1 | **Embeddings** — turning text into numbers that capture meaning | Resume text + JD text become vectors |
| 2 | **Vector store** — fast nearest-neighbor search over millions of vectors | We use `pgvector` on the existing Postgres |
| 3 | **Chunking** — splitting long docs so retrieval returns useful slices | Resume is split per section / per role |
| 4 | **Retrieval** — top-K nearest neighbors for a query | Job description retrieves the most relevant resume chunks |
| 5 | **Grounded generation** — system prompt with retrieved chunks injected | Question-generation prompt now includes "Candidate's resume says: …" |

---

## Stage 1 — Embeddings (1 hour)

### Concept
An embedding is a list of ~1000 floating-point numbers that represents the *meaning* of a piece of text. Two texts about the same topic land **close to each other** in that 1000-dimensional space; two texts on different topics land far apart.

Math you don't need yet: distance is usually cosine similarity. Just trust that closer = more semantically similar.

### Hands-on (30 min)

Install:
```bash
cd backend
.\venv\Scripts\pip.exe install openai
```

Add to `.env`:
```
OPENAI_API_KEY=sk-...
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
```

Create `backend/app/services/embeddings.py`:
```python
from openai import OpenAI
from app.core.config import settings

_client = None
def _get_client():
    global _client
    if _client is None:
        _client = OpenAI(api_key=settings.OPENAI_API_KEY)
    return _client

def embed(texts: list[str]) -> list[list[float]]:
    """Returns one embedding vector per input text."""
    resp = _get_client().embeddings.create(
        model=settings.OPENAI_EMBEDDING_MODEL,
        input=texts,
    )
    return [d.embedding for d in resp.data]
```

Try it in a Python REPL:
```python
from app.services.embeddings import embed
vecs = embed([
    "I built REST APIs in Python with FastAPI",
    "I designed a system for scaling distributed databases",
    "I love hiking and photography",
])
print(len(vecs))         # 3
print(len(vecs[0]))      # 1536 (the embedding dimension)

# Distance between resume snippets
import math
def cos(a, b):
    dot = sum(x*y for x,y in zip(a,b))
    na = math.sqrt(sum(x*x for x in a))
    nb = math.sqrt(sum(x*x for x in b))
    return dot / (na * nb)

print(cos(vecs[0], vecs[1]))  # ~0.55 — both about backend engineering
print(cos(vecs[0], vecs[2]))  # ~0.10 — unrelated
```

**What you learned:** text → numbers; semantically-similar texts have similar numbers. Cost: $0.0001 for these 3 embeddings.

### Reflect
- Why does the LLM team use 1536 dimensions for `text-embedding-3-small`? More dimensions = more nuance, more storage. They pick a tradeoff.
- Why is this useful? Because now you can compare two texts' *meanings* with one number — no string matching.

---

## Stage 2 — Vector store (1 hour)

### Concept
You'll have 10,000 candidates eventually. Each resume = 5 chunks = 50,000 vectors. When a recruiter creates a new job, you want to find the chunks closest to the JD in <100 ms. A list scan is too slow. A **vector index** (HNSW, IVF, etc.) gets you there in microseconds.

You don't need a separate service like Pinecone. Postgres has **pgvector** — a free extension that adds vector columns and index types. You already have Postgres.

### Hands-on (45 min)

Enable pgvector on your Postgres:
```sql
CREATE EXTENSION IF NOT EXISTS vector;
```
(On Render: open the Postgres "Shell" tab and paste that.)

Add a model:
```python
# backend/app/models/models.py
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy import Float

class ResumeChunk(Base):
    __tablename__ = "resume_chunks"
    id = Column(String, primary_key=True, default=gen_uuid)
    candidate_id = Column(String, ForeignKey("candidates.id"), index=True)
    section = Column(String)        # "experience", "skills", etc.
    text = Column(Text, nullable=False)
    # pgvector: use Float[] in dev (SQLite), Vector(1536) in prod (Postgres)
    embedding = Column(ARRAY(Float), nullable=True)   # MIGRATE to vector(1536) in prod
    created_at = Column(DateTime(timezone=True), server_default=func.now())
```

After running on Postgres, switch to a proper vector column + index:
```sql
ALTER TABLE resume_chunks ALTER COLUMN embedding TYPE vector(1536);
CREATE INDEX ON resume_chunks USING hnsw (embedding vector_cosine_ops);
```

**What you learned:** Vectors live in a column like any other data. Indexes make nearest-neighbor lookup ~constant time. Postgres is enough until you have millions of rows.

---

## Stage 3 — Chunking (30 min)

### Concept
You can't embed an entire 4-page resume as one vector — too much meaning packed into one point. You'd lose specificity. Instead, split it into **chunks** — paragraphs, sections, or fixed-size windows — and embed each.

For resumes the natural chunks are the sections (Skills, Experience per role, Education, Projects). Conveniently, the parser we already built (`_slice_sections`) gives you those.

### Hands-on (20 min)

Add to `app/services/embeddings.py`:
```python
def chunk_resume(parsed) -> list[tuple[str, str]]:
    """Return [(section_name, chunk_text), ...] for embedding."""
    chunks = []
    if parsed.skills:
        chunks.append(("skills", "Skills: " + ", ".join(parsed.skills)))
    # Split experience by line breaks of length > 80 chars
    if parsed.companies:
        for company in parsed.companies:
            chunks.append(("experience", f"At {company}"))
    if parsed.education:
        chunks.append(("education", parsed.education))
    if parsed.text:
        # Catch-all: chunk full text in 1500-char windows with 200 overlap
        full = parsed.text
        for i in range(0, len(full), 1300):
            chunks.append(("full", full[i:i+1500]))
    return chunks
```

**What you learned:** Quality of retrieval depends entirely on chunk quality. Bad chunks = bad RAG. Pick chunk boundaries that match the natural structure of the data.

---

## Stage 4 — Retrieval (1 hour)

### Concept
Given a JD and a candidate, find the top-K resume chunks most similar to the JD. "Similar" = high cosine similarity in embedding space. Postgres + pgvector does the heavy lifting:
```sql
SELECT text, embedding <=> :query_vec AS distance
FROM resume_chunks
WHERE candidate_id = :cid
ORDER BY distance
LIMIT 8;
```
(`<=>` is pgvector's cosine-distance operator.)

### Hands-on (45 min)

```python
# backend/app/services/rag.py
from app.services.embeddings import embed
from app.models.models import ResumeChunk

def retrieve_relevant_resume_chunks(
    db, candidate_id: str, query_text: str, k: int = 8,
) -> list[str]:
    query_vec = embed([query_text])[0]
    # SQL Alchemy 2.x + pgvector — using ARRAY[Float] fallback for dev
    rows = db.execute(text("""
        SELECT text FROM resume_chunks
        WHERE candidate_id = :cid AND embedding IS NOT NULL
        ORDER BY embedding <=> :qv
        LIMIT :k
    """), {"cid": candidate_id, "qv": query_vec, "k": k}).fetchall()
    return [r[0] for r in rows]
```

Test it in a Python REPL with a real candidate:
```python
chunks = retrieve_relevant_resume_chunks(
    db, candidate_id="...",
    query_text="Senior backend role with Postgres scaling experience",
    k=5,
)
for c in chunks:
    print('---')
    print(c)
```

**What you learned:** A vector DB is just a SQL table you query by similarity instead of equality. Speed comes from the index. Quality comes from the embeddings + chunking.

---

## Stage 5 — Grounded generation (1 hour)

This is the payoff. Modify `generate_interview_questions` in `ai_service.py` to inject retrieved chunks into the system prompt.

### Hands-on (60 min)

```python
async def generate_interview_questions(
    *, job_title, topics, resume_text, candidate_id=None, job_description="", db=None, ...
):
    grounding = ""
    if db is not None and candidate_id:
        from app.services.rag import retrieve_relevant_resume_chunks
        retrieved = retrieve_relevant_resume_chunks(
            db, candidate_id,
            query_text=f"{job_title} {job_description} {' '.join(topics)}",
            k=6,
        )
        if retrieved:
            grounding = (
                "\n\n--- CANDIDATE RESUME (use these to ground your questions) ---\n"
                + "\n\n".join(f"[chunk]\n{c}" for c in retrieved)
            )

    system = f"""You are an expert technical interviewer for a {job_title} role.
Use the candidate's RESUME chunks below to write questions that reference their
specific projects, companies, and tools. Don't invent details that aren't in the
chunks. If a chunk says "Stripe" don't say "Square"; if a chunk says "Postgres"
don't say "MySQL". Quote them directly when relevant.{grounding}

Return only a JSON array of question objects with fields: id, text, topic, type,
difficulty, expected_points, follow_ups."""
    ...
```

### What happens

| Without RAG | With RAG |
|---|---|
| *"Tell me about a system design challenge you've solved."* | *"Your resume mentions you led the Stripe migration from sharded MySQL to Vitess in 2024. What did you do about the foreign-key constraint problem during cutover?"* |

Compare a generated question batch with `LLM_PROVIDER=openai` against the same input without RAG. Save both side-by-side — that's your USP demo.

---

## Costs you'll incur learning this

| Stage | What you spend money on | Cost |
|---|---|---|
| Stage 1 | ~50 embeddings of test text | $0.001 |
| Stage 2 | Nothing (pgvector is free) | $0 |
| Stage 3 | Nothing | $0 |
| Stage 4 | ~20 retrieval queries × 1 embedding each | $0.0004 |
| Stage 5 | 5 question-generation calls with gpt-4o-mini | ~$0.005 |

**Total to learn RAG end-to-end while building it into your own product: ~$0.01.** That's one cent.

---

## What to study after this (for interviews)

Now you'll understand vocabulary like:
- **HNSW** — the graph-based vector index pgvector uses
- **IVF** — alternative index, partition-based
- **Reciprocal Rank Fusion** — combining results from multiple retrievers
- **Hybrid search** — BM25 (keyword) + dense (embedding) together
- **Re-ranking** — second-pass scoring of top-K with a heavier model
- **Query expansion** — rewrite the question into multiple queries
- **Hypothetical Document Embeddings (HyDE)** — embed a fake "ideal answer" and search for similar real chunks
- **Eval pipelines** — RAGAS, TruLens, custom precision@k tests

You'll be ahead of 90% of engineers claiming "I've used RAG" in interviews. The other 10% will be the ones who actually built it. Which is now you.

---

## How to talk about it in interviews

> *"I built RAG into our AI interview product. The candidate uploads a resume, we extract text with a cascading pdfplumber → PyPDF2 parser, chunk by section, embed each chunk with OpenAI text-embedding-3-small (1536 dims), store in pgvector on the existing Postgres with an HNSW index. At interview-creation time we retrieve the top 6 chunks most similar to the JD + topics, inject them into the question-generation prompt with explicit grounding instructions. The result is interview questions that quote the candidate's actual projects — 'tell me about the Vitess migration at Stripe' instead of 'tell me about a system design challenge'. Costs ~$0.001 per interview at OpenAI's current rates."*

That's a real engineering story. Now go build it.
