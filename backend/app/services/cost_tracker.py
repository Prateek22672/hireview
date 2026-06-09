"""
LLM / API call cost tracker.

Every LLM call routes through `track()`, which writes one row to the api_call_log
table with token counts and computed cost. The Insights page aggregates these
rows by company / interview / date range.

Pricing snapshot (USD per 1M tokens). Update as providers change rates.
"""
from __future__ import annotations
from typing import Optional
from sqlalchemy.orm import Session
from app.models.models import ApiCallLog
from app.core.database import SessionLocal


# ── Pricing ───────────────────────────────────────────────────────────────────
# USD per 1,000,000 tokens. Sources: provider docs as of 2026-06.
# Local Ollama models cost $0 — your electricity bill is the only externality.
PRICING_USD_PER_1M = {
    # Ollama / local
    'ollama:llama3.2:3b':                {'input': 0.0,   'output': 0.0},
    'ollama:llama3':                     {'input': 0.0,   'output': 0.0},
    # Groq (very cheap; promotional / free tier supports the same prices)
    'groq:llama-3.1-70b-versatile':      {'input': 0.59,  'output': 0.79},
    'groq:llama-3.1-8b-instant':         {'input': 0.05,  'output': 0.08},
    # OpenAI
    'openai:gpt-4o-mini':                {'input': 0.15,  'output': 0.60},
    'openai:gpt-4o':                     {'input': 2.50,  'output': 10.00},
    'openai:text-embedding-3-small':     {'input': 0.02,  'output': 0.0},
    # Anthropic
    'anthropic:claude-3-5-haiku-20241022': {'input': 0.80, 'output': 4.00},
    'anthropic:claude-3-5-sonnet-20241022': {'input': 3.00, 'output': 15.00},
    # ElevenLabs prices per character not tokens — handled separately below.
}

ELEVENLABS_USD_PER_1K_CHARS = 0.30   # rough mid-tier rate, free voices = 0


def compute_cost(provider: str, model: str, input_tokens: int, output_tokens: int) -> float:
    """Compute USD cost for one call. Returns 0 for unknown / free providers."""
    if provider == 'elevenlabs':
        # token counts are repurposed: input = characters synthesized
        return (input_tokens / 1000.0) * ELEVENLABS_USD_PER_1K_CHARS
    key = f"{provider}:{model}"
    rates = PRICING_USD_PER_1M.get(key)
    if not rates:
        return 0.0
    in_cost = (input_tokens / 1_000_000.0) * rates['input']
    out_cost = (output_tokens / 1_000_000.0) * rates['output']
    return round(in_cost + out_cost, 6)


# Rough token estimator. Decent enough for cost tracking when the provider
# doesn't return usage in the response body. ~1 token per 4 chars in English.
def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, len(text) // 4)


def track(
    *,
    provider: str,
    model: str,
    operation: str,
    input_tokens: int = 0,
    output_tokens: int = 0,
    duration_ms: int = 0,
    status: str = "ok",
    error_message: Optional[str] = None,
    interview_id: Optional[str] = None,
    company_id: Optional[str] = None,
    db: Optional[Session] = None,
) -> None:
    """
    Persist one API call record. Opens its own DB session if one isn't provided
    so it can be called from background tasks safely. Failures here must never
    bubble up — cost tracking is observability, not load-bearing.
    """
    cost = compute_cost(provider, model, input_tokens, output_tokens)
    owns_session = False
    if db is None:
        db = SessionLocal()
        owns_session = True
    try:
        row = ApiCallLog(
            provider=provider, model=model, operation=operation,
            input_tokens=input_tokens, output_tokens=output_tokens,
            duration_ms=duration_ms, cost_usd=cost,
            status=status, error_message=error_message,
            interview_id=interview_id, company_id=company_id,
        )
        db.add(row)
        db.commit()
    except Exception as e:
        print(f"[cost_tracker] failed to record call: {e}")
    finally:
        if owns_session:
            try: db.close()
            except Exception: pass
