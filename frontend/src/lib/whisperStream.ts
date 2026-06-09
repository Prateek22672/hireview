/**
 * Groq Whisper streaming-STT helper.
 *
 * Captures audio from a MediaStream in 30-second chunks, uploads each to the
 * backend's /interviews/transcribe-chunk endpoint, and emits transcribed text
 * via a callback. The 30s window is deliberate — Groq Whisper bills a 10-second
 * minimum per request, so anything shorter wastes money.
 *
 * Usage:
 *   const stop = startWhisperStream({
 *     stream: micStream,
 *     interviewId: id,
 *     onText: (chunkText) => { ... },
 *     onError: (err) => { ... },
 *   })
 *   // later when answer ends:
 *   await stop()   // forces a final flush, awaits its transcription
 */
import { interviewsApi } from './api'

export interface WhisperStreamOptions {
  stream: MediaStream
  interviewId: string
  /** Called every time a chunk transcribes. The text is APPENDED, not replacing. */
  onText: (chunkText: string) => void
  onError?: (err: unknown) => void
  /** Chunk window in ms. Default 30_000. Don't go below 10_000 (Groq billing floor). */
  chunkMs?: number
}

export interface WhisperStreamController {
  /** Stops the stream and flushes the final chunk. Resolves when last chunk
   *  is transcribed (or fails). */
  stop: () => Promise<void>
  /** True if the stream is still actively recording. */
  isActive: () => boolean
}

export function startWhisperStream(opts: WhisperStreamOptions): WhisperStreamController {
  const chunkMs = opts.chunkMs ?? 30_000

  // Pick the best supported mimeType. webm/opus is the sweet spot for size + Whisper support.
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]
  const mimeType = candidates.find(t => MediaRecorder.isTypeSupported(t)) || ''

  // We use ONE recorder per chunk and rotate it. Slicing a single long
  // recorder produces partial webm headers that confuse Whisper — full
  // start/stop cycles give us a self-contained file per chunk.
  let active = true
  let currentRecorder: MediaRecorder | null = null
  let currentChunks: Blob[] = []
  let rotationTimer: ReturnType<typeof setTimeout> | null = null
  const pendingUploads: Promise<void>[] = []

  const uploadBlob = async (blob: Blob) => {
    if (blob.size < 1000) return  // ~1KB is silence/header-only; skip
    try {
      const res = await interviewsApi.transcribeChunk(opts.interviewId, blob)
      const text = (res.data?.text || '').trim()
      if (text) opts.onText(text)
    } catch (e: any) {
      if (e?.response?.status === 503) {
        // Backend not configured for Groq STT. Caller should fall back.
        opts.onError?.(new Error('STT_NOT_CONFIGURED'))
      } else {
        console.warn('[whisper] chunk upload failed:', e?.message || e)
        opts.onError?.(e)
      }
    }
  }

  const startChunk = () => {
    if (!active) return
    try {
      currentChunks = []
      currentRecorder = mimeType
        ? new MediaRecorder(opts.stream, { mimeType, audioBitsPerSecond: 64000 })
        : new MediaRecorder(opts.stream)

      currentRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) currentChunks.push(e.data)
      }
      currentRecorder.onstop = () => {
        const blob = new Blob(currentChunks, { type: mimeType || 'audio/webm' })
        pendingUploads.push(uploadBlob(blob))
        // If still active, start the next chunk immediately
        if (active) startChunk()
      }
      currentRecorder.start()
      rotationTimer = setTimeout(() => {
        try { currentRecorder?.state === 'recording' && currentRecorder.stop() } catch {}
      }, chunkMs)
    } catch (e) {
      console.error('[whisper] failed to start recorder:', e)
      opts.onError?.(e)
      active = false
    }
  }

  startChunk()

  return {
    isActive: () => active,
    stop: async () => {
      active = false
      if (rotationTimer) { clearTimeout(rotationTimer); rotationTimer = null }
      try {
        if (currentRecorder?.state === 'recording') currentRecorder.stop()
      } catch {}
      // Wait for ALL pending chunk uploads to settle before we resolve.
      // Allow up to a small grace period for the final stop event to fire.
      await new Promise(r => setTimeout(r, 50))
      await Promise.allSettled(pendingUploads)
    },
  }
}
