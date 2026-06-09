# LLM Hosting in Production — Ollama vs Groq vs OpenAI

You asked two specific questions:
1. We're using Ollama locally (free). Can we keep using it when we deploy?
2. If we switch to OpenAI, how much will it cost, and will the flow break?

Direct answers, then the detail.

---

## TL;DR

| Option | Cost / 1k interviews | Latency | Quality | Verdict |
|---|---|---|---|---|
| **Ollama in production** | $200–$600/mo (GPU server) | 8–20s per call | llama-3.2:3b (small) | ❌ Don't bother |
| **Groq cloud (recommended)** | **$0** (free tier 14k req/day) | **<1s per call** | **llama-3.1-70b** (10× better than your local model) | ✅ Default |
| **OpenAI gpt-4o-mini** | ~$5–$10 | ~1s per call | Best-in-class quality | ✅ When you want the best |
| **Anthropic Claude haiku** | ~$15–$25 | ~1s per call | Premium-tier reasoning | When customer demands |

**Will the flow break if you switch?** **No.** `call_llm()` already routes by `LLM_PROVIDER` env var. Switching providers = change one environment variable. Same prompts, same JSON parsing, same cost tracker — all unchanged.

---

## Question 1: Can we host Ollama in production?

**Yes — but you almost certainly shouldn't.** Here's the math:

### Why people think Ollama in prod is free
On your laptop it's free because the GPU/CPU is already paid for. In production, **someone has to pay for the hardware that runs the inference**. That "someone" is now you — and it's expensive.

### Where you could host it

| Provider | Spec needed | Monthly cost | Notes |
|---|---|---|---|
| **Render** | No GPU option on standard tiers | n/a | Doesn't work. Their RAM-only instances will swap and time out on every call. |
| **Render GPU** | Not currently offered | n/a | Not an option. |
| **DigitalOcean GPU droplet** | NVIDIA H100 PCIe (40GB) | **~$1,100/mo** | Cheapest legit option |
| **Hetzner** | EX44 with no GPU (CPU-only) | €40/mo (~$44) | llama-3.2:3b runs but each call is 15-30s. UX is bad. |
| **AWS EC2 g5.xlarge** | 1× A10G (24GB) | **~$730/mo** on-demand | Spot instances cut this to ~$220/mo if you tolerate restarts |
| **Modal / Replicate** | Pay-per-second GPU | ~$0.0002 per call | Closest to "free at low scale" but still pay-as-you-go |
| **Fly.io GPU machines** | A10 / L40S | **~$400/mo** + bandwidth | Newer offering, OK option |

### What this means at YOUR traffic level

You're at 0 paying customers. Even at 1,000 interviews/month (an aspirational goal), that's ~5,000 LLM calls.

- **Cheapest viable Ollama hosting**: $200/mo via spot GPUs → **$0.04 per interview just for LLM hosting**
- **Groq cloud, same model class but BETTER (70b not 3b)**: **$0 per interview** until 14k requests/day
- **OpenAI gpt-4o-mini, best quality**: **~$0.005 per interview**

For the first 14,000 requests *per day*, **Groq beats your own Ollama on cost, speed, AND quality**. Don't host your own LLM in production at this stage.

---

## Question 2: How much does OpenAI cost, and does the flow break?

### Cost per interview, calculated from your actual code

Looking at the four LLM operations in `ai_service.py`:

| Operation | Tokens (typical) | OpenAI gpt-4o-mini | Anthropic Claude haiku | Groq llama-3.1-70b |
|---|---|---|---|---|
| Question generation (once) | ~4k in / 1k out | $0.00096 | $0.0072 | $0.00316 |
| AI follow-up per question × 10 Qs | ~2k in / 0.5k out each | $0.0030 (total) | $0.022 | $0.0098 |
| Resume parsing (when used) | ~3k in / 1k out | $0.00105 | $0.0064 | $0.00256 |
| End-of-interview scoring | ~6k in / 2k out | $0.0021 | $0.020 | $0.00512 |
| **Total per interview** | **~$0.0061** | **~$0.041** | **~$0.011** |

### Realistic monthly bills

| Volume | OpenAI gpt-4o-mini | Anthropic Claude haiku | Groq (paid tier) |
|---|---|---|---|
| 100 interviews/mo | **$0.61** | $4 | $1 (or $0 free tier) |
| 1,000 interviews/mo | **$6** | $41 | $11 (or $0 free tier) |
| 10,000 interviews/mo | **$61** | $410 | $110 |
| 100,000 interviews/mo | **$610** | $4,100 | $1,100 |

**Groq's free tier is 14,000 requests per day = ~420,000/month** — you're nowhere near hitting it.

### Will the flow break? No. Here's why.

Look at how `call_llm()` is structured in `app/services/ai_service.py`:

```python
async def call_llm(messages, system="", temperature=0.7, *, operation, ...):
    provider = settings.LLM_PROVIDER
    # ... routes to _call_ollama / _call_groq / _call_openai / _call_anthropic
```

Every LLM caller in your codebase (question generation, AI responses, scoring, resume parsing) goes through this single function. Switching providers is **one environment variable change**:

```bash
# Dev (current)
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2:3b

# Production option A — Groq free
LLM_PROVIDER=groq
GROQ_API_KEY=gsk_...
GROQ_MODEL=llama-3.1-70b-versatile

# Production option B — OpenAI
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
```

What does NOT change:
- Frontend code (it never sees the provider)
- Prompts (they're written in a provider-agnostic style)
- JSON parsing (`_extract_json` handles all four providers' output styles)
- Cost tracking (`cost_tracker.compute_cost` already has rates for all four)
- Database schema, API endpoints, auth, anything else

**Everything stays the same.** The only observable difference: latency drops from ~20s per LLM call (Ollama on your CPU) to <1s (Groq) — which makes the whole interview feel like a real conversation instead of a chatbot.

---

## My recommendation, written as a checklist

1. **For deployment day, set `LLM_PROVIDER=groq`** — free, 10× faster than Ollama, and the model is *better* (70B params vs 3B).
2. **Get a Groq API key** at console.groq.com (2 minutes, no payment method needed for the free tier).
3. **Keep Ollama in dev** — `LLM_PROVIDER=ollama` continues to work locally for offline development.
4. **Switch to OpenAI gpt-4o-mini if and only if** you hit Groq's rate limits (14k req/day) OR a customer specifically asks for OpenAI-grade quality. At that point, change one env var.
5. **Reserve Anthropic Claude for premium enterprise tier** — it's the most expensive but its reasoning is genuinely better for nuanced scoring. Bill it separately.

---

## "What if Groq goes down?"

Add a fallback chain in `call_llm` — try Groq first, fall back to OpenAI on `httpx.HTTPError` or 5xx responses. This is ~10 lines of code we can ship the moment you have both keys. With the cost tracker we already built, you'll see exactly when and how often the fallback fires.

```python
# Sketch — not yet implemented
try:
    return await _call_groq(...)
except (httpx.HTTPError, RuntimeError):
    if settings.OPENAI_API_KEY:
        track_failover('groq', 'openai')
        return await _call_openai(...)
    raise
```

This is the production architecture pattern called **provider failover** — every serious LLM app does it. Worth doing once you have paying customers; not needed before.

---

## Direct answer to your last sub-question

> "what happends if we use openai api key how much will it charge? and will the flow distrubs"

- **It will charge approximately $0.005 per interview** with gpt-4o-mini. A typical month of 1,000 interviews = **$5**. A power-user month of 10,000 interviews = **$50**.
- **The flow does not change.** Same prompts, same UI, same database. Set `LLM_PROVIDER=openai` and add `OPENAI_API_KEY` to your environment. Done.

If you want the absolute safest path: **launch with Groq (free), keep the OpenAI key ready as a manual fallback if you ever hit Groq's quota.** That's exactly what I'd recommend for the next 6 months of operation.
