/**
 * Live voice-agent client for the voice.foliofyx.in service.
 *
 * Opens a WebSocket to the STT → LLM → TTS agent loop, streams mic audio up as
 * PCM16 mono 16 kHz, and plays the agent's PCM16 24 kHz speech back. The whole
 * conversation runs server-side; we just pipe audio and surface the JSON events
 * (transcripts, agent text, speaking state) so the UI + our transcript logging
 * can react.
 *
 * Half-duplex: the mic is muted while the agent is speaking so it doesn't hear
 * (and transcribe) its own voice.
 *
 * Protocol (from the service's integration guide):
 *   → send once:  {"event":"start","system_prompt":"<interviewer instructions>"}
 *   → then send:  binary PCM16 mono 16 kHz mic frames
 *   ← receive:    binary PCM16 mono 24 kHz agent speech (play it)
 *   ← receive:    JSON events — ready | state(agent|listening) |
 *                 partial_transcript | transcript | agent_text |
 *                 audio_done({sample_rate}) | turn_done
 */

export const VOICE_BASE =
  process.env.NEXT_PUBLIC_VOICE_BASE || 'https://voice.foliofyx.in'

export const VOICE_WS_URL =
  process.env.NEXT_PUBLIC_VOICE_WS_URL || 'wss://voice.foliofyx.in/v1/agent/stream'

export interface VoiceAgentCallbacks {
  /** Server acknowledged the session and is ready to converse. */
  onReady?: () => void
  /** Agent talking-state changed. 'agent' = AI speaking, 'listening' = candidate's turn. */
  onState?: (state: 'agent' | 'listening') => void
  /** Live (non-final) transcript of the candidate as they speak. */
  onPartial?: (text: string) => void
  /** Final transcript of a candidate turn. */
  onTranscript?: (text: string) => void
  /** A chunk of the agent's text (what it just said). */
  onAgentText?: (text: string) => void
  /** Agent finished a full turn (spoke + listened). */
  onTurnDone?: () => void
  /** Smoothed mic input level 0..1, for a live "you're being heard" meter. */
  onLevel?: (level: number) => void
  /** WebSocket opened. */
  onOpen?: () => void
  /** WebSocket closed (either side). */
  onClose?: (ev?: CloseEvent) => void
  /** Any error (getUserMedia, socket, decode). */
  onError?: (err: unknown) => void
  /** Verbose logging hook. */
  onLog?: (msg: string) => void
}

export class VoiceAgent {
  private url = VOICE_WS_URL
  private systemPrompt: string
  private cb: VoiceAgentCallbacks

  private ws: WebSocket | null = null
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private src: MediaStreamAudioSourceNode | null = null
  private proc: ScriptProcessorNode | null = null

  private inRate = 48000
  private ttsRate = 24000
  private nextPlay = 0
  private pendingPause = 0
  private agentActive = false
  private agentPlaying = false
  private endTimer: ReturnType<typeof setTimeout> | null = null
  private started = false
  private closed = false
  private ownsStream = false

  /**
   * @param systemPrompt the interviewer instructions the agent should follow.
   * @param cb           event callbacks.
   * @param existingStream reuse an already-acquired mic MediaStream (recommended —
   *                       the interview page grabs cam+mic up-front). Falls back
   *                       to getUserMedia when omitted.
   */
  private opts: { greet?: boolean; greetingPrompt?: string }

  constructor(
    systemPrompt: string,
    cb: VoiceAgentCallbacks = {},
    existingStream?: MediaStream | null,
    opts: { greet?: boolean; greetingPrompt?: string } = {},
  ) {
    this.systemPrompt = systemPrompt
    this.cb = cb
    this.existingStream = existingStream
    this.opts = opts
  }

  private existingStream?: MediaStream | null

  /** True while the mic should be suppressed (agent talking or its audio still playing). */
  private micMuted() {
    return this.agentActive || this.agentPlaying
  }

  async start() {
    if (this.started) return
    this.started = true
    try {
      const Ctx = (window.AudioContext || (window as any).webkitAudioContext)
      this.ctx = new Ctx()
      if (this.ctx.state === 'suspended') { try { await this.ctx.resume() } catch {} }
      this.inRate = this.ctx.sampleRate

      // Reuse the interview's existing mic stream if given (avoids a 2nd permission
      // prompt and keeps echo-cancellation settings consistent).
      if (this.existingStream && this.existingStream.getAudioTracks().length) {
        this.stream = this.existingStream
        this.ownsStream = false
      } else {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
        this.ownsStream = true
      }

      this.ws = new WebSocket(this.url)
      this.ws.binaryType = 'arraybuffer'
      this.ws.onopen = () => this.onOpen()
      this.ws.onmessage = (ev) => this.onMessage(ev)
      this.ws.onerror = (e) => this.cb.onError?.(e)
      this.ws.onclose = (e) => {
        if (!this.closed) this.cb.onClose?.(e)
      }
    } catch (e) {
      this.started = false
      this.cb.onError?.(e)
      throw e
    }
  }

  private onOpen() {
    if (!this.ws || !this.ctx || !this.stream) return
    this.cb.onLog?.('ws open — sending start')
    // greet:true makes the agent open the conversation on its own (arrives as
    // normal agent_text + audio; no fake candidate transcript is emitted).
    const startMsg: Record<string, unknown> = { event: 'start', system_prompt: this.systemPrompt }
    if (this.opts.greet) startMsg.greet = true
    if (this.opts.greetingPrompt) startMsg.greeting_prompt = this.opts.greetingPrompt
    this.ws.send(JSON.stringify(startMsg))
    this.cb.onOpen?.()

    this.src = this.ctx.createMediaStreamSource(this.stream)
    // ScriptProcessor is deprecated but universally supported and dead-simple for
    // raw PCM capture. 4096-frame buffer ≈ 85 ms at 48 kHz — fine for speech.
    this.proc = this.ctx.createScriptProcessor(4096, 1, 1)
    this.proc.onaudioprocess = (e) => {
      const f32 = e.inputBuffer.getChannelData(0)

      if (this.micMuted()) {
        this.cb.onLevel?.(0)   // agent is speaking — mic is suppressed
        return
      }

      // Report a smoothed input level so the UI's "you're being heard" meter reacts.
      if (this.cb.onLevel) {
        let sumSq = 0
        for (let i = 0; i < f32.length; i++) sumSq += f32[i] * f32[i]
        const rms = Math.sqrt(sumSq / f32.length)
        this.cb.onLevel(Math.min(1, rms * 12))
      }

      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
      const ds = this.downsample(f32, this.inRate)
      const i16 = new Int16Array(ds.length)
      for (let i = 0; i < ds.length; i++) {
        i16[i] = Math.max(-1, Math.min(1, ds[i])) * 32767
      }
      this.ws.send(i16.buffer)
    }
    this.src.connect(this.proc)
    // ScriptProcessor only fires while connected to a destination.
    this.proc.connect(this.ctx.destination)
  }

  private onMessage(ev: MessageEvent) {
    if (typeof ev.data === 'string') {
      let d: any
      try { d = JSON.parse(ev.data) } catch { return }
      const type = d.type || d.event
      switch (type) {
        case 'ready':
          this.cb.onReady?.()
          break
        case 'state':
          this.agentActive = d.state === 'agent'
          if (this.agentActive) { this.cb.onLevel?.(0) }
          this.cb.onState?.(d.state)
          break
        case 'partial_transcript':
          if (d.text) this.cb.onPartial?.(d.text)
          break
        case 'transcript':
          if (d.text) this.cb.onTranscript?.(d.text)
          break
        case 'agent_text':
          if (d.text) this.cb.onAgentText?.(d.text)
          break
        case 'audio_done':
          this.ttsRate = d.sample_rate || 24000
          this.pendingPause = 0.22
          break
        case 'turn_done':
          this.cb.onTurnDone?.()
          break
        default:
          this.cb.onLog?.(`event: ${type}`)
      }
    } else {
      this.playChunk(ev.data as ArrayBuffer)
    }
  }

  // Schedule agent PCM16 chunks back-to-back so playback is gapless.
  private playChunk(arrbuf: ArrayBuffer) {
    if (!this.ctx) return
    try {
      const i16 = new Int16Array(arrbuf)
      const f32 = new Float32Array(i16.length)
      for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768
      const buf = this.ctx.createBuffer(1, f32.length, this.ttsRate)
      buf.copyToChannel(f32, 0)
      const node = this.ctx.createBufferSource()
      node.buffer = buf
      node.connect(this.ctx.destination)
      const now = this.ctx.currentTime
      if (this.nextPlay < now + 0.12) this.nextPlay = now + 0.12
      if (this.pendingPause) { this.nextPlay += this.pendingPause; this.pendingPause = 0 }
      node.start(this.nextPlay)
      this.nextPlay += buf.duration
      this.agentPlaying = true
      if (this.endTimer) clearTimeout(this.endTimer)
      this.endTimer = setTimeout(() => { this.agentPlaying = false }, (this.nextPlay - now) * 1000 + 250)
    } catch (e) {
      this.cb.onError?.(e)
    }
  }

  // Average-decimate to 16 kHz (the rate the agent's STT expects).
  private downsample(f32: Float32Array, inRate: number): Float32Array {
    if (inRate === 16000) return f32
    const ratio = inRate / 16000
    const outLen = Math.floor(f32.length / ratio)
    const out = new Float32Array(outLen)
    for (let i = 0; i < outLen; i++) {
      const s = Math.floor(i * ratio)
      const e = Math.floor((i + 1) * ratio)
      let sum = 0, n = 0
      for (let j = s; j < e && j < f32.length; j++) { sum += f32[j]; n++ }
      out[i] = n ? sum / n : 0
    }
    return out
  }

  /** Tear down the session. Idempotent. */
  stop() {
    if (this.closed) return
    this.closed = true
    try { this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.send(JSON.stringify({ event: 'close' })) } catch {}
    try { this.ws && this.ws.close() } catch {}
    try { this.proc && (this.proc.onaudioprocess = null as any, this.proc.disconnect()) } catch {}
    try { this.src && this.src.disconnect() } catch {}
    // Only stop tracks we created ourselves — the interview page owns the shared stream.
    if (this.ownsStream) {
      try { this.stream && this.stream.getTracks().forEach(t => t.stop()) } catch {}
    }
    try { this.ctx && this.ctx.close() } catch {}
    if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null }
    this.cb.onLevel?.(0)
  }
}

/** Health probe for the green/red status dot. Returns 'up' | 'down'.
 *
 * Tries the authoritative /v1/status first (some deployments require the vk_ key
 * there). If that's unavailable or key-gated, falls back to the ALWAYS-public
 * /v1/tts/catalog as a reachability probe — so the dot reads green whenever the
 * service is actually up, with or without a key. */
export async function checkVoiceStatus(apiKey?: string): Promise<'up' | 'down'> {
  try {
    const r = await fetch(`${VOICE_BASE}/v1/status`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      cache: 'no-store',
    })
    if (r.ok) {
      const d = await r.json()
      if (d.ok && d.api_key_valid !== false) return 'up'
    }
  } catch { /* fall through to the public probe */ }

  // Public liveness probe — no key required.
  try {
    const r = await fetch(`${VOICE_BASE}/v1/tts/catalog`, { cache: 'no-store' })
    if (r.ok) {
      const d = await r.json()
      if (Array.isArray(d?.voices) && d.voices.length) return 'up'
    }
  } catch { /* offline */ }
  return 'down'
}
