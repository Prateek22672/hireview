/**
 * Lightweight client-side event logger. Posts to /insights/event so any
 * operational issue (mic blocked, camera denied, parse error, etc.) shows up in
 * the recruiter's Usage page right next to the LLM call log.
 *
 * Endpoint is public (no auth) so candidates can write events too. We pass
 * the interview_id whenever we have one so the event is linkable.
 *
 * Fire-and-forget: failures are swallowed — logging must never break the app.
 */
import { api } from './api'

export type EventSource =
  | 'mic'         // SpeechRecognition / getUserMedia(audio)
  | 'camera'      // getUserMedia(video)
  | 'face'        // face-api.js
  | 'phone'       // COCO-SSD phone detector
  | 'stt'         // transcript / autocorrect
  | 'voice_agent' // live voice-agent WS (voice.foliofyx.in)
  | 'resume'      // parsing
  | 'ui'          // UI-side errors
  | 'browser'    // generic
  | 'system'      // catch-all

export type EventStatus = 'ok' | 'warning' | 'error'

interface LogEventArgs {
  source: EventSource
  operation: string             // short id, e.g. "permission_denied"
  status?: EventStatus          // default "ok"
  message?: string              // human-readable detail
  interview_id?: string
}

/** Suppression: don't spam-log identical events. Coalesce by source+operation
 *  within a 30s window. */
const _recent: Map<string, number> = new Map()
const SUPPRESS_WINDOW_MS = 30_000

export function logEvent({ source, operation, status = 'ok', message, interview_id }: LogEventArgs) {
  try {
    const key = `${source}:${operation}:${status}`
    const last = _recent.get(key) || 0
    const now = Date.now()
    if (now - last < SUPPRESS_WINDOW_MS) return  // suppressed
    _recent.set(key, now)

    api.post('/insights/event', {
      source, operation, status, message, interview_id,
    }).catch(() => { /* fire-and-forget */ })
  } catch {
    // never throw from the logger
  }
}
