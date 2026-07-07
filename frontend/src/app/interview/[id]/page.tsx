'use client'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { interviewsApi } from '@/lib/api'
import { autocorrectTranscript } from '@/lib/sttAutocorrect'
import { logEvent } from '@/lib/logEvent'
import { startWhisperStream, type WhisperStreamController } from '@/lib/whisperStream'
import { VoiceAgent } from '@/lib/voiceAgent'
import VoiceStatusDot from '@/components/VoiceStatusDot'
import toast from 'react-hot-toast'
import { Mic, MicOff, Camera, Code2, AlertTriangle, CheckCircle, Clock, Volume2, Loader2 } from 'lucide-react'
import dynamic from 'next/dynamic'

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false })

// Live voice-agent mode: the whole STT→LLM→TTS interview loop runs on the
// voice.foliofyx.in WebSocket instead of our turn-based browser-STT + backend-LLM
// path. Backend still generates the resume-grounded questions (fed into the
// agent's system prompt) and still scores from the transcript we sync back.
// Flip to '0' to fall back to the classic turn-based engine.
const VOICE_AGENT_MODE = (process.env.NEXT_PUBLIC_VOICE_AGENT_MODE ?? '1') === '1'

type Phase = 'loading' | 'preparing' | 'ready' | 'preflight' | 'interview' | 'done' | 'code_required' | 'closed'

// Media-capture constraints tuned for QUIET voice + clean speech recognition.
//
//   autoGainControl    — Chrome boosts low-volume voice 6-12 dB. Single biggest
//                         lever for "user speaking normally but mic shows nothing."
//   noiseSuppression   — kills room hum / fan noise so the speech model doesn't
//                         hunt for it.
//   echoCancellation   — needed because we play AI voice through the same
//                         speakers; without this we'd transcribe our own AI.
//   sampleRate 48000   — better than the 16k default for speech-rec accuracy.
//   channelCount 1     — speech models want mono, not stereo.
const MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  sampleRate: { ideal: 48000 },
  channelCount: { ideal: 1 },
}
const CAMERA_AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  video: true,
  audio: MIC_CONSTRAINTS,
}

/**
 * Intent patterns matched against the candidate's final transcript. When a match
 * is found we short-circuit the long silence wait and submit immediately with a
 * matched-prefix interjection. Keeps the conversation feeling natural.
 *
 * Order matters: first match wins. Anchor with word boundaries.
 */
const INTENT_PATTERNS: Array<{ name: string; re: RegExp; ack: string; score_hint: number }> = [
  // Refusals — submit as-is, AI will say "no problem, moving on"
  { name: 'i_dont_know',  re: /\b(i\s+don'?t\s+know|i\s+do\s+not\s+know|not\s+sure|no\s+idea|idk|i'?m\s+not\s+sure)\b/i,
    ack: "That's okay — let's move on.", score_hint: 1 },
  { name: 'skip',         re: /\b(skip|pass|next\s+(question|one)|move\s+on)\b/i,
    ack: 'Sure, moving on.', score_hint: 0 },
  { name: 'nothing',      re: /^\s*(nothing|none|no)\s*\.?\s*$/i,
    ack: 'No problem, let me try the next one.', score_hint: 0 },
  // Polite acknowledgements — submit but keep tone warm
  { name: 'thanks_opp',   re: /\b(thank(s|\s+you)\s+(for\s+)?(the\s+)?(opportunity|chance|time))\b/i,
    ack: 'Thank you! Glad to have you here.', score_hint: 6 },
  { name: 'thanks',       re: /^\s*(thanks|thank\s+you|cheers)\.?\s*$/i,
    ack: 'You\'re welcome.', score_hint: 5 },
]

/** Match transcript against the intent list. Returns first match or null. */
function matchIntent(text: string): { name: string; ack: string; score_hint: number } | null {
  const cleaned = text.trim()
  if (!cleaned) return null
  for (const p of INTENT_PATTERNS) {
    if (p.re.test(cleaned)) return { name: p.name, ack: p.ack, score_hint: p.score_hint }
  }
  return null
}

interface Question {
  id: string
  text: string
  topic: string
  type: string
  difficulty: string
  coding_starter?: Record<string, string> | null
}

// Web Speech API types
declare global {
  interface Window {
    SpeechRecognition: any
    webkitSpeechRecognition: any
  }
}

export default function InterviewRoom() {
  const params = useParams()
  const interviewId = params.id as string

  const [phase, setPhase] = useState<Phase>('loading')
  const [interviewInfo, setInterviewInfo] = useState<any>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0)
  const [aiMessage, setAiMessage] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [liveTranscript, setLiveTranscript] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [code, setCode] = useState('')
  const [codeLang, setCodeLang] = useState('python')
  const [elapsedSec, setElapsedSec] = useState(0)
  const [isAiSpeaking, setIsAiSpeaking] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [integrityScore, setIntegrityScore] = useState(100)
  const [transcript, setTranscript] = useState<Array<{ role: string; text: string }>>([])
  const [questionsReady, setQuestionsReady] = useState(false)
  // Hands-free is now the only mode. Kept as a constant so existing logic referencing
  // `handsFreeMode` / `handsFreeModeRef` continues to compile without touching it.
  const handsFreeMode = true
  // STT auto-correct toggle. Currently OFF by default — flip to true once we
  // verify the tech-vocabulary map doesn't introduce false positives.
  const [autocorrectOn, setAutocorrectOn] = useState(false)
  const [prepareStatus, setPrepareStatus] = useState<string>('questions_generating')
  const [prepareElapsed, setPrepareElapsed] = useState<number>(0)
  // Phased flow: 'intro' (untimed warm chat) → 'structured' (per-Q countdown + total cap)
  const [convoPhase, setConvoPhase] = useState<'intro' | 'structured'>('intro')
  const [perQuestionSec, setPerQuestionSec] = useState(180)
  const [totalSec, setTotalSec] = useState(30 * 60)
  const [questionRemaining, setQuestionRemaining] = useState(0)
  const [totalRemaining, setTotalRemaining] = useState(30 * 60)
  const [faceEnrolled, setFaceEnrolled] = useState(false)
  const [faceCapturing, setFaceCapturing] = useState(false)
  // Track mic permission separately. If the candidate denies it the whole
  // interview is unusable, so we surface this prominently rather than letting
  // them hit "start" and discover later that nothing is being transcribed.
  const [micGranted, setMicGranted] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  // Real-time mic input level (0..1). Visible proof the mic is alive.
  const [micLevel, setMicLevel] = useState(0)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const audioRafRef = useRef<number | null>(null)
  // Forgiving face checks: count consecutive issues per type. Only after N misses
  // do we actually report a cheat flag (which deducts integrity). First few misses
  // get a soft toast nudge instead.
  const faceWarningsRef = useRef<Record<string, number>>({ no_face: 0, face_mismatch: 0, phone_detected: 0 })
  const FACE_WARNING_THRESHOLD = 2   // 2 consecutive misses before integrity hit (was 3 — too forgiving)
  // Persistent face-warning banner. Shown until cleared by a successful detection.
  const [persistentFaceWarning, setPersistentFaceWarning] = useState<string | null>(null)
  // Resume brain active for this session — the AI interviewer was loaded with
  // the candidate's parsed resume and will ask experience-grounded questions.
  const [brainOn, setBrainOn] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const faceCheckRef = useRef<NodeJS.Timeout | null>(null)
  const recognitionRef = useRef<any>(null)
  // Whisper streaming controller — non-null only when premium STT is active.
  const whisperRef = useRef<WhisperStreamController | null>(null)
  // True after we discover the backend doesn't have Groq STT configured,
  // so we permanently fall back to browser SpeechRecognition for this session.
  const whisperUnavailableRef = useRef<boolean>(false)
  const finalTranscriptRef = useRef('')
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null)
  // Time of the last speech-recognition result (either interim or final). Used to
  // detect "true silence" — i.e. how long since the candidate actually spoke a word,
  // independent of the SpeechRecognition's own internal session timing.
  const lastSpeechAtRef = useRef<number>(0)
  // Idle-nudge state machine. Tracks which prompt we've already shown so we don't
  // pester the candidate twice with the same line. Reset on every new question.
  const nudgeStageRef = useRef<'idle' | 'nudged' | 'skip_offered'>('idle')
  const nudgeTimerRef = useRef<NodeJS.Timeout | null>(null)
  const perQuestionCapTimerRef = useRef<NodeJS.Timeout | null>(null)
  const selectedVoiceRef = useRef<SpeechSynthesisVoice | null>(null)
  const handsFreeModeRef = useRef(true)
  const phaseRef = useRef<Phase>('loading')
  const isListeningRef = useRef(false)
  const isProcessingRef = useRef(false)
  const pollTimerRef = useRef<NodeJS.Timeout | null>(null)
  const questionTimerRef = useRef<NodeJS.Timeout | null>(null)
  const totalTimerRef = useRef<NodeJS.Timeout | null>(null)
  const convoPhaseRef = useRef<'intro' | 'structured'>('intro')
  const faceRefDescriptorRef = useRef<Float32Array | null>(null)
  const faceCheckIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const phoneDetectorIntervalRef = useRef<NodeJS.Timeout | null>(null)
  // ── Live voice-agent (voice.foliofyx.in WS) ────────────────────────────────
  const voiceAgentRef = useRef<VoiceAgent | null>(null)
  // Authoritative transcript for backend sync + scoring, normalized to the
  // {role: 'candidate'|'ai', content, timestamp} shape the scorer expects.
  const agentMsgsRef = useRef<Array<{ role: 'candidate' | 'ai'; content: string; timestamp: string }>>([])
  // Buffer for the agent's current turn (arrives as chunks); flushed as one entry.
  const pendingAgentTextRef = useRef<string>('')
  const agentEndingRef = useRef<boolean>(false)
  // Guards endInterview against double-invocation (e.g. auto-end + manual end).
  const interviewEndedRef = useRef<boolean>(false)
  const currentQ = questions[currentQuestionIdx]
  useEffect(() => { convoPhaseRef.current = convoPhase }, [convoPhase])

  // Keep refs in sync with state so closures (Web Speech callbacks) see fresh values.
  useEffect(() => { handsFreeModeRef.current = handsFreeMode }, [handsFreeMode])
  useEffect(() => { phaseRef.current = phase }, [phase])

  // Elapsed-time ticker for the Preparing screen. Resets to 0 when we leave the
  // preparing phase so a returning visit doesn't show stale time.
  useEffect(() => {
    if (phase !== 'preparing') { setPrepareElapsed(0); return }
    setPrepareElapsed(0)
    const t = setInterval(() => setPrepareElapsed(s => s + 1), 1000)
    return () => clearInterval(t)
  }, [phase])

  // Re-attach the camera stream after every phase change that involves the
  // <video> element. Phases 'preflight' and 'interview' both render their own
  // <video> in different DOM positions, so the ref points to a new element
  // each time. Without this effect the new element shows a black box.
  useEffect(() => {
    if (phase !== 'preflight' && phase !== 'interview') return
    if (!videoRef.current || !streamRef.current) return
    const videoTracks = streamRef.current.getVideoTracks()
    if (!videoTracks.length) return
    if (videoRef.current.srcObject) return  // already attached
    console.log('[camera] re-attaching video stream after phase change ->', phase)
    videoRef.current.srcObject = new MediaStream(videoTracks)
    videoRef.current.play().catch(() => {})
  }, [phase])
  useEffect(() => { isListeningRef.current = isListening }, [isListening])
  useEffect(() => { isProcessingRef.current = isProcessing }, [isProcessing])

  // Tear down the live voice agent if the candidate navigates away mid-interview.
  useEffect(() => () => { try { voiceAgentRef.current?.stop() } catch {} }, [])

  // ── Best TTS voice picker (browser speechSynthesis) ────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return
    const pick = () => {
      const voices = window.speechSynthesis.getVoices()
      if (!voices.length) return
      // Prefer smooth, natural-sounding *female* voices. Order matters: most natural first.
      const ranked = [
        /Microsoft (Aria|Jenny|Ava|Emma|Sonia).*Neural/i,  // Windows 11 neural female
        /Microsoft.*(Aria|Jenny|Ava|Emma|Sonia)/i,         // Windows 10 female
        /Google UK English Female/i,
        /Google US English/i,                              // Google's default is female-leaning
        /Samantha/i,                                       // macOS premium female
        /Microsoft Zira/i,                                 // Windows 7+ female
        /en.*Female/i,
        /Microsoft.*Neural/i,                              // any neural
        /en-US/i,
      ]
      for (const re of ranked) {
        const v = voices.find(v => re.test(v.name) || re.test(v.voiceURI))
        if (v) { selectedVoiceRef.current = v; console.log('TTS voice:', v.name); return }
      }
      selectedVoiceRef.current = voices.find(v => v.lang?.startsWith('en')) ?? voices[0]
      if (selectedVoiceRef.current) console.log('TTS voice (fallback):', selectedVoiceRef.current.name)
    }
    pick()
    window.speechSynthesis.onvoiceschanged = pick
    return () => { window.speechSynthesis.onvoiceschanged = null as any }
  }, [])

  // ── Load interview info + poll until questions are ready ──────────────────
  useEffect(() => {
    let cancelled = false

    const evaluateStatus = (data: any) => {
      const status = data?.status
      // ONE-TIME LINK: a completed/cancelled interview is closed forever (until
      // the recruiter reschedules it, which resets status server-side).
      if (status === 'completed' || status === 'cancelled') return 'closed'
      const questionsArr = data?.generated_questions || []
      // Treat anything with non-empty generated_questions OR status 'questions_ready' as ready.
      if (questionsArr.length > 0 || status === 'questions_ready' || status === 'scheduled' || status === 'in_progress') {
        return 'ready'
      }
      if (status === 'questions_failed') return 'failed'
      if (status === 'questions_generating') return 'preparing'
      return 'ready'
    }

    const tick = async () => {
      if (cancelled) return
      try {
        // 1) Try the authenticated path first (works for logged-in users).
        // 2) If it 401/403s, fall back to the code-based public access.
        let data: any = null
        try {
          const res = await interviewsApi.get(interviewId)
          data = res.data
        } catch (err: any) {
          const status = err?.response?.status
          if (status === 401 || status === 403 || status === 404) {
            // Try previously-saved access code from localStorage (per-interview key).
            const savedCode = (typeof window !== 'undefined' && localStorage.getItem(`hv_code_${interviewId}`)) || ''
            if (savedCode) {
              try {
                const res = await interviewsApi.accessByCode(interviewId, savedCode)
                data = res.data
              } catch {
                // saved code no longer valid (recruiter rotated it) — clear it
                try { localStorage.removeItem(`hv_code_${interviewId}`) } catch {}
              }
            }
            if (!data) {
              // Need a code from the candidate.
              setPhase('code_required' as any)
              return
            }
          } else {
            throw err
          }
        }
        if (cancelled || !data) return
        setInterviewInfo(data)
        const s = evaluateStatus(data)
        setPrepareStatus(data?.status || 'questions_generating')
        if (s === 'closed') {
          setPhase('closed')
          if (pollTimerRef.current) { clearTimeout(pollTimerRef.current); pollTimerRef.current = null }
        } else if (s === 'ready') {
          setPhase('ready')
          if (pollTimerRef.current) { clearTimeout(pollTimerRef.current); pollTimerRef.current = null }
        } else if (s === 'failed') {
          setPhase('ready')
          toast.error('Question generation failed. The interview will use fallback questions.')
          if (pollTimerRef.current) { clearTimeout(pollTimerRef.current); pollTimerRef.current = null }
        } else {
          setPhase('preparing')
          pollTimerRef.current = setTimeout(tick, 4000)
        }
      } catch {
        if (!cancelled) toast.error('Interview not found')
      }
    }

    tick()
    return () => {
      cancelled = true
      if (pollTimerRef.current) { clearTimeout(pollTimerRef.current); pollTimerRef.current = null }
    }
  }, [interviewId])

  // ── Camera only (no audio capture needed — Web Speech handles it) ──────────
  // Face enrollment happens in the pre-flight gate BEFORE phase='interview', so we don't
  // kick it off here. We just start the lightweight cheat detection background loops.
  const startCamera = useCallback(async () => {
    try {
      // If preflight already grabbed the stream, reuse it. Otherwise grab fresh.
      if (!streamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia(CAMERA_AUDIO_CONSTRAINTS)
        streamRef.current = stream
        micStreamRef.current = new MediaStream(stream.getAudioTracks())
        setMicGranted(true)
      }
      // CRITICAL: always (re-)attach the video tracks to the current video element.
      // When the phase changes from preflight → interview, the <video> in the JSX
      // re-mounts in a new location with a fresh srcObject. We MUST set it again,
      // otherwise the candidate sees a blank box (the bug in the screenshot).
      if (videoRef.current) {
        const videoTracks = streamRef.current.getVideoTracks()
        if (videoTracks.length) {
          videoRef.current.srcObject = new MediaStream(videoTracks)
          // Some Chrome builds drop autoplay if the element re-mounted; force it
          videoRef.current.play().catch(() => {})
        }
      }
      startCheatDetection()
      if (faceRefDescriptorRef.current && !faceCheckIntervalRef.current) {
        startPeriodicFaceVerification()
      }
    } catch (e) {
      console.error('[camera] startCamera failed:', e)
      toast.error('Camera + microphone access required.')
      logEvent({ source: 'camera', operation: 'start_failed', status: 'error',
                 message: String(e), interview_id: interviewId })
    }
  }, [])

  const startCheatDetection = () => {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) reportCheat('tab_switch', 'medium', 'Tab switched')
    })
    // Lightweight camera-covered detection (in addition to face-api verification)
    setTimeout(() => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      let darkCount = 0
      faceCheckRef.current = setInterval(() => {
        if (!videoRef.current || !ctx) return
        const w = videoRef.current.videoWidth, h = videoRef.current.videoHeight
        if (!w || !h) return
        canvas.width = w; canvas.height = h
        ctx.drawImage(videoRef.current, 0, 0)
        const d = ctx.getImageData(w/2-10, h/2-10, 20, 20).data
        const avg = d.reduce((s:number,v:number,i:number) => i%4===3?s:s+v, 0) / (20*20*3)
        if (avg < 3) { darkCount++; if (darkCount >= 3) { reportCheat('no_face','high','Camera covered'); darkCount=0 } }
        else darkCount = 0
      }, 8000)
    }, 20000)
  }

  // ── Face-ID enrollment + verify-every-10s using face-api.js ────────────────
  // Models served from a public CDN; loaded lazily so the page first paint stays fast.
  const FACE_API_MODELS = 'https://justadudewhohacks.github.io/face-api.js/models'
  const FACE_MATCH_THRESHOLD = 0.55  // Euclidean distance. <0.55 = same person, >0.65 likely different.

  const enrollAndStartFaceVerification = async () => {
    if (faceEnrolled || !videoRef.current) return
    try {
      const faceapi = await import('face-api.js')
      // Load once. tinyFaceDetector is small + fast; recognition needs landmark + descriptor nets.
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(FACE_API_MODELS),
        faceapi.nets.faceLandmark68Net.loadFromUri(FACE_API_MODELS),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_API_MODELS),
      ])

      // Capture reference face — retry a few times in case the video frame isn't ready.
      let ref: any = null
      for (let i = 0; i < 6 && !ref; i++) {
        ref = await faceapi
          .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 320 }))
          .withFaceLandmarks()
          .withFaceDescriptor()
        if (!ref) await new Promise(r => setTimeout(r, 600))
      }

      if (!ref) {
        toast.error('Could not detect your face. Make sure you are clearly visible to the camera.')
        return
      }

      faceRefDescriptorRef.current = ref.descriptor
      setFaceEnrolled(true)
      toast.success('Face verified — interview ready to begin.')

      // Periodic verification — interval comes from job config (default 60s; 10s minimum).
      // Sparse checks are cheaper for the browser AND avoid hammering the cheat-flag endpoint.
      const intervalSec = Math.max(10, interviewInfo?.job?.face_check_interval_sec ?? 30)
      faceCheckIntervalRef.current = setInterval(async () => {
        if (!videoRef.current || !faceRefDescriptorRef.current) return
        try {
          const det = await faceapi
            .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 320 }))
            .withFaceLandmarks()
            .withFaceDescriptor()

          if (!det) {
            reportCheat('no_face', 'medium', 'Face not detected on camera')
            return
          }
          const distance = faceapi.euclideanDistance(det.descriptor, faceRefDescriptorRef.current)
          if (distance > FACE_MATCH_THRESHOLD) {
            reportCheat(
              'face_mismatch',
              distance > 0.75 ? 'high' : 'medium',
              `Face does not match enrolled identity (distance=${distance.toFixed(2)})`,
            )
          }
        } catch (e) {
          console.warn('face verify error:', e)
        }
      }, intervalSec * 1000)
    } catch (e) {
      console.error('face-api enrollment failed:', e)
      toast.error('Face verification unavailable — interview will continue without it.')
      logEvent({ source: 'face', operation: 'enrollment_failed', status: 'warning',
                 message: String(e), interview_id: interviewId })
    }
  }

  // One-shot face enrollment used by the pre-interview gate (no periodic timer yet).
  // Returns true on success, false on failure.
  const enrollFaceOnly = async (): Promise<boolean> => {
    if (!videoRef.current) return false
    try {
      const faceapi = await import('face-api.js')
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(FACE_API_MODELS),
        faceapi.nets.faceLandmark68Net.loadFromUri(FACE_API_MODELS),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_API_MODELS),
      ])
      let ref: any = null
      for (let i = 0; i < 6 && !ref; i++) {
        ref = await faceapi
          .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 320 }))
          .withFaceLandmarks()
          .withFaceDescriptor()
        if (!ref) await new Promise(r => setTimeout(r, 600))
      }
      if (!ref) return false
      faceRefDescriptorRef.current = ref.descriptor
      setFaceEnrolled(true)
      return true
    } catch (e) {
      console.error('enrollFaceOnly failed:', e)
      return false
    }
  }

  // Starts the periodic face match loop after enrollment, using the configured interval.
  const startPeriodicFaceVerification = () => {
    if (faceCheckIntervalRef.current) return  // already running
    const intervalSec = Math.max(10, interviewInfo?.job?.face_check_interval_sec ?? 30)
    faceCheckIntervalRef.current = setInterval(async () => {
      if (!videoRef.current || !faceRefDescriptorRef.current) return
      try {
        const faceapi = await import('face-api.js')
        // detectAllFaces returns every face in the frame — so we can catch a
        // second person walking into view, not just identity mismatch.
        const detections = await faceapi
          .detectAllFaces(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 320 }))
          .withFaceLandmarks()
          .withFaceDescriptors()

        if (!detections || detections.length === 0) {
          reportCheatForgiving('no_face', 'medium', 'Face not detected on camera')
          return
        }
        // Multi-face detection: anyone else in the frame is a hard problem.
        // We fire the cheat flag immediately — no soft-warning ladder — because
        // the candidate should know this is not allowed mid-interview.
        if (detections.length > 1) {
          // Surface the persistent banner directly without the warning ladder
          setPersistentFaceWarning(`Multiple people detected on camera (${detections.length}). Only the verified candidate may be in frame.`)
          reportCheat('multiple_faces', 'high',
            `Detected ${detections.length} faces in the frame`)
          return
        }
        // Single face — verify identity against enrolled descriptor
        const det = detections[0]
        const distance = faceapi.euclideanDistance(det.descriptor, faceRefDescriptorRef.current)
        if (distance > FACE_MATCH_THRESHOLD) {
          reportCheatForgiving('face_mismatch', distance > 0.75 ? 'high' : 'medium',
            `Face does not match enrolled identity (distance=${distance.toFixed(2)})`)
        } else {
          // Successful detection — clear the soft-warning counters
          resetFaceWarnings()
        }
      } catch (e) { console.warn('face verify error:', e) }
    }, intervalSec * 1000)

    // Phone / second-device detection — only fires if the recruiter enabled it for this job.
    // Runs at ~10s cadence; the COCO-SSD model is ~6 MB and loads from CDN on first use.
    if (interviewInfo?.job?.enable_phone_detection) {
      startPhoneDetection()
    }
  }

  // Lazy-loads TF.js COCO-SSD and polls the camera frame for phones / second devices.
  const startPhoneDetection = async () => {
    if (phoneDetectorIntervalRef.current) return
    try {
      const { loadPhoneDetector } = await import('@/lib/phoneDetection')
      const detector = await loadPhoneDetector()
      // Track repeats so we don't spam the cheat-flag endpoint for the same lingering phone.
      let lastFlaggedAt = 0
      phoneDetectorIntervalRef.current = setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return
        try {
          const hits = await detector.detect(videoRef.current)
          if (hits.length === 0) return
          const phone = hits.find(h => h.class === 'cell phone')
          const top = phone || hits[0]
          const now = Date.now()
          if (now - lastFlaggedAt < 15000) return  // throttle: 1 flag per 15s
          lastFlaggedAt = now
          reportCheatForgiving(
            top.class === 'cell phone' ? 'phone_detected' : 'second_device',
            top.score > 0.8 ? 'high' : 'medium',
            `${top.class === 'cell phone' ? 'Phone' : top.class} detected in camera frame (confidence ${(top.score * 100).toFixed(0)}%)`,
          )
        } catch (e) { console.warn('phone detect error:', e) }
      }, 10000)
    } catch (e) {
      console.warn('Phone detector failed to initialize:', e)
      logEvent({ source: 'phone', operation: 'init_failed', status: 'warning',
                 message: String(e), interview_id: interviewId })
    }
  }

  /**
   * Forgiving wrapper around reportCheat for soft, transient issues (face missing,
   * mismatch, phone glimpse). For the first FACE_WARNING_THRESHOLD-1 occurrences
   * in a row we only show the candidate a soft nudge ("come into better lighting").
   * Only on the Nth consecutive miss do we actually report the cheat flag and dent
   * the integrity score. Any successful frame anywhere resets the counter.
   */
  const reportCheatForgiving = (type: string, severity: string, details: string) => {
    faceWarningsRef.current[type] = (faceWarningsRef.current[type] || 0) + 1
    const count = faceWarningsRef.current[type]
    const messages: Record<string, string> = {
      no_face: 'Your face isn\'t fully visible. Move into brighter light and face the camera.',
      multiple_faces: 'More than one person is visible to the camera. Please make sure you\'re alone.',
      face_mismatch: 'We\'re having trouble matching your face — sit still and look straight at the camera.',
      phone_detected: 'Please put away your phone. Continued use will lower your integrity score.',
    }
    if (count < FACE_WARNING_THRESHOLD) {
      // Soft nudge only — no integrity hit yet. We BOTH toast AND set the
      // persistent banner so the candidate sees it even if they were away.
      const msg = `${messages[type] || details}  (warning ${count}/${FACE_WARNING_THRESHOLD})`
      toast(`⚠️ ${msg}`, { duration: 6000 })
      setPersistentFaceWarning(msg)
      return
    }
    // Threshold reached — actually report the cheat (deducts integrity).
    setPersistentFaceWarning(`Integrity deduction · ${messages[type] || details}`)
    reportCheat(type, severity, details)
  }

  // Call this any time we successfully see the right face — resets the soft-warning counters
  const resetFaceWarnings = () => {
    faceWarningsRef.current = { no_face: 0, face_mismatch: 0, phone_detected: 0 }
    setPersistentFaceWarning(null)
  }

  const reportCheat = async (type: string, severity: string, details: string) => {
    try {
      const res = await interviewsApi.cheatFlag({ interview_id: interviewId, flag_type: type, severity, details, timestamp: Date.now()/1000 })
      setIntegrityScore(res.data.integrity_score)
      // Backend ended the interview because integrity dropped below the configured threshold.
      if (res.data.auto_ended) {
        toast.error(
          `Interview ended: integrity score (${Math.round(res.data.integrity_score)}%) fell below the ${res.data.threshold}% threshold.`,
          { duration: 6000 },
        )
        endInterview()
      } else if (severity === 'high' || type === 'face_mismatch' || type === 'no_face') {
        toast(`⚠️ ${details}`, { duration: 3000 })
      }
    } catch {}
  }

  // ── Speech Recognition (Web Speech API — free, built-in) ──────────────────
  /**
   * Real-time audio level monitor. Hooks WebAudio into the mic stream and reports
   * RMS volume on every animation frame. The candidate sees a pulsing dot that
   * reacts to their voice — concrete proof the mic is actually capturing audio.
   * Also doubles as a diagnostic: if the meter is dead-quiet while speaking,
   * the mic is broken at the hardware/permission level, not the SpeechRecognition layer.
   */
  const startAudioLevelMonitor = () => {
    if (audioRafRef.current) return  // already running
    const stream = micStreamRef.current || streamRef.current
    if (!stream) {
      console.warn('[mic] No stream available for level monitor')
      return
    }
    const audioTracks = stream.getAudioTracks()
    if (!audioTracks.length) {
      console.warn('[mic] No audio tracks in stream — mic permission was likely denied')
      return
    }
    console.log('[mic] starting audio level monitor on track:', audioTracks[0].label)
    try {
      const Ctx = (window.AudioContext || (window as any).webkitAudioContext)
      const ctx = audioCtxRef.current || new Ctx()
      audioCtxRef.current = ctx
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      analyserRef.current = analyser
      const data = new Uint8Array(analyser.frequencyBinCount)

      const tick = () => {
        if (!analyserRef.current) { audioRafRef.current = null; return }
        analyserRef.current.getByteTimeDomainData(data)
        // RMS volume — more meaningful than peak for "is speech happening?"
        let sumSq = 0
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128
          sumSq += v * v
        }
        const rms = Math.sqrt(sumSq / data.length)
        // Normalize for visual feedback. Quiet speech RMS ≈ 0.01-0.04; loud speech
        // ≈ 0.05-0.2. We multiply 12× so quiet-but-real voice still moves the
        // meter visibly. Previous 6× under-represented soft speakers.
        setMicLevel(Math.min(1, rms * 12))
        audioRafRef.current = requestAnimationFrame(tick)
      }
      audioRafRef.current = requestAnimationFrame(tick)
    } catch (e) {
      console.error('[mic] failed to start audio level monitor:', e)
    }
  }

  /**
   * Idle-nudge ladder. Runs the moment `startListening` opens the mic.
   *  Stage 1 — after `idle_nudge_seconds` (default 60s) of TOTAL silence (no speech at all):
   *           AI says "Hey, are you there? Want me to repeat the question?"
   *  Stage 2 — after `idle_skip_seconds` (default 180s) and still no speech:
   *           AI says "I'll skip this question — we can come back if there's time."
   *           Auto-submit whatever (likely empty) so the backend can advance.
   * Voice detection at any stage resets the counter.
   */
  const startIdleNudgeLadder = () => {
    clearIdleNudgeLadder()
    const nudgeAt = (interviewInfo?.job?.idle_nudge_seconds ?? 60) * 1000
    const skipAt  = (interviewInfo?.job?.idle_skip_seconds ?? 180) * 1000

    const tick = () => {
      if (!isListeningRef.current) return
      const silenceFor = Date.now() - lastSpeechAtRef.current
      const hasContent = finalTranscriptRef.current.trim().length > 0

      // If they already said something substantive, the silence timer in onresult
      // will handle submitting. The ladder is for *no engagement at all*.
      if (hasContent) {
        nudgeTimerRef.current = setTimeout(tick, 5000)
        return
      }

      const firstName = (interviewInfo?.candidate?.full_name || 'there').split(' ')[0]
      if (silenceFor >= skipAt && nudgeStageRef.current !== 'skip_offered') {
        nudgeStageRef.current = 'skip_offered'
        console.log('[mic] idle ladder: skip threshold hit')
        speakAttentivePhrase(`I'll move us on — let's try the next question.`)
        // Submit an empty-ish answer so the backend advances. The score is
        // already going to be low (heuristic fallback handles "nothing").
        setTimeout(() => {
          if (isListeningRef.current) {
            finalTranscriptRef.current = finalTranscriptRef.current.trim() || '[no answer]'
            stopListeningAndSubmit()
          }
        }, 2200)
      } else if (silenceFor >= nudgeAt && nudgeStageRef.current === 'idle') {
        nudgeStageRef.current = 'nudged'
        console.log('[mic] idle ladder: nudge threshold hit')
        speakAttentivePhrase(`Hey ${firstName}, are you there? Want me to repeat the question?`)
      }
      nudgeTimerRef.current = setTimeout(tick, 5000)
    }
    nudgeTimerRef.current = setTimeout(tick, 5000)
  }

  const clearIdleNudgeLadder = () => {
    if (nudgeTimerRef.current) { clearTimeout(nudgeTimerRef.current); nudgeTimerRef.current = null }
    nudgeStageRef.current = 'idle'
  }

  /**
   * Per-question hard cap. Once the configured time runs out, submit whatever
   * the candidate has so far (or "[no answer]" if nothing) so the interview
   * doesn't stall on one question. This is the recruiter's per_question_seconds.
   */
  const startPerQuestionCap = () => {
    clearPerQuestionCap()
    const capSec = interviewInfo?.job?.per_question_seconds ?? 180
    perQuestionCapTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current) return
      console.log('[mic] per-question cap reached, auto-submitting')
      const txt = finalTranscriptRef.current.trim()
      if (!txt) finalTranscriptRef.current = '[no answer — time expired]'
      speakAttentivePhrase("Let's move to the next question.")
      setTimeout(() => stopListeningAndSubmit(), 1500)
    }, capSec * 1000)
  }

  const clearPerQuestionCap = () => {
    if (perQuestionCapTimerRef.current) { clearTimeout(perQuestionCapTimerRef.current); perQuestionCapTimerRef.current = null }
  }

  /**
   * Speak a short attentive phrase WITHOUT triggering our own barge-in.
   * We temporarily pause the mic, speak, then resume — so the synthesized voice
   * doesn't loop back into recognition and pollute the transcript.
   */
  const speakAttentivePhrase = async (text: string) => {
    if (!text || typeof window === 'undefined' || !window.speechSynthesis) return
    // Pause the mic without ending the listening session
    if (recognitionRef.current) {
      try { recognitionRef.current.onend = null; recognitionRef.current.abort() } catch {}
    }
    await speakText(text)
    setAiMessage(text)
    // Resume listening on the same session — re-init recognition
    if (isListeningRef.current) {
      const r = initSpeechRecognition()
      if (r) {
        recognitionRef.current = r
        try { r.start() } catch (e) { console.warn('[mic] resume after attentive phrase failed:', e) }
      }
    }
  }

  const stopAudioLevelMonitor = () => {
    if (audioRafRef.current) {
      cancelAnimationFrame(audioRafRef.current)
      audioRafRef.current = null
    }
    analyserRef.current = null
    setMicLevel(0)
  }

  const initSpeechRecognition = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      toast.error('Speech recognition not supported. Use Chrome or Edge.')
      return null
    }
    const recognition = new SpeechRecognition()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = 'en-US'
    recognition.maxAlternatives = 1

    recognition.onresult = (event: any) => {
      let interim = ''
      let final = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript
        if (event.results[i].isFinal) final += t
        else interim += t
      }
      // CRITICAL FIX: when Whisper is the authoritative STT, browser STT must
      // NOT write into the buffer — Whisper would later append the same content
      // (more accurately) and we'd end up with doubled, partly-mangled text.
      //
      // Browser STT still runs (we use it for the instant interim preview that
      // makes the UI feel responsive) but its "final" output is discarded when
      // Whisper is active.
      const whisperActive = !!whisperRef.current && !whisperUnavailableRef.current
      if (final && !whisperActive) {
        finalTranscriptRef.current += ' ' + final
      }
      const combined = whisperActive
        // When Whisper is active, show only Whisper's confirmed text + browser's interim preview.
        ? (finalTranscriptRef.current + ' ' + interim).trim()
        : (finalTranscriptRef.current + ' ' + interim).trim()
      setLiveTranscript(combined)
      lastSpeechAtRef.current = Date.now()
      // Any spoken word kills the idle ladder — they're clearly here
      if (nudgeStageRef.current !== 'idle') {
        nudgeStageRef.current = 'idle'
        if (nudgeTimerRef.current) { clearTimeout(nudgeTimerRef.current); nudgeTimerRef.current = null }
      }
      console.log('[mic] onresult', { interim, final, combined })

      // Intent matching: if the candidate says a refusal / acknowledgement,
      // short-circuit and submit immediately. No need to wait for silence.
      if (final) {
        const intent = matchIntent(finalTranscriptRef.current.trim())
        if (intent) {
          console.log('[mic] intent matched:', intent.name)
          if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null }
          // Brief delay so any in-flight interim text gets included
          setTimeout(() => {
            if (isListeningRef.current) stopListeningAndSubmit(intent.ack)
          }, 350)
          return
        }
      }

      // Smart silence-based auto-submit. Longer threshold (8s instead of 3.5s)
      // gives slow/quiet speakers the breathing room to think mid-sentence.
      // The per-question hard cap (set by recruiter) is the upper bound; this
      // timer only fires *between* per-question cap and a much shorter window.
      if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null }
      if (finalTranscriptRef.current.trim() && handsFreeModeRef.current) {
        silenceTimerRef.current = setTimeout(() => {
          if (isListeningRef.current && finalTranscriptRef.current.trim()) {
            console.log('[mic] silence threshold (8s) reached, submitting')
            stopListeningAndSubmit()
          }
        }, 8000)
      }
    }

    recognition.onerror = (event: any) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return  // benign
      if (event.error === 'not-allowed') {
        setMicError('Microphone is blocked by the browser. Click the 🔒 icon in the address bar → allow microphone → refresh.')
        toast.error('Microphone blocked.')
        logEvent({ source: 'mic', operation: 'permission_denied', status: 'error',
                   message: 'Browser blocked mic permission', interview_id: interviewId })
        setIsListening(false)
        return
      }
      if (event.error === 'audio-capture') {
        setMicError('No microphone detected on this device. Plug one in and refresh.')
        toast.error('No microphone detected.')
        setIsListening(false)
        logEvent({ source: 'mic', operation: 'no_audio_device', status: 'error',
                   message: 'No microphone detected by the browser', interview_id: interviewId })
        return
      }
      if (event.error === 'network') {
        setMicError('Speech recognition needs internet. Check your connection.')
        toast.error('Network error during transcription.')
        logEvent({ source: 'stt', operation: 'network_error', status: 'error',
                   message: 'SpeechRecognition network failure', interview_id: interviewId })
        return
      }
      console.error('Speech error:', event.error)
      logEvent({ source: 'stt', operation: 'recognition_error', status: 'warning',
                 message: String(event.error), interview_id: interviewId })
    }

    recognition.onend = () => {
      console.log('[mic] recognition.onend fired', { stillListening: isListeningRef.current })
      // Browser stops recognition after long silence — restart if user is still meant to be listening.
      if (isListeningRef.current) {
        try { recognition.start(); console.log('[mic] auto-restart ok') }
        catch (e) { console.warn('[mic] auto-restart failed:', e) }
      } else {
        stopAudioLevelMonitor()
      }
    }

    return recognition
  }

  const startListening = () => {
    console.log('[mic] startListening() called', { isProcessing: isProcessingRef.current })
    if (isProcessingRef.current) {
      console.log('[mic] aborted: processing in flight')
      return
    }
    // Barge-in: cut off the AI mid-sentence if the candidate starts talking.
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel()
    }
    setIsAiSpeaking(false)

    finalTranscriptRef.current = ''
    setLiveTranscript('')
    lastSpeechAtRef.current = Date.now()
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null }

    // Kick off the audio-level meter so the candidate sees their mic working
    startAudioLevelMonitor()
    // Idle nudge ladder + per-question hard cap — both ride along with listening
    startIdleNudgeLadder()
    startPerQuestionCap()

    // PREMIUM PATH: if Groq Whisper is configured and we haven't already
    // detected it as unavailable, use chunked MediaRecorder upload.
    // The browser SpeechRecognition still runs underneath for instant interim
    // text in the UI; Whisper overwrites with its more accurate version.
    const micStream = micStreamRef.current || streamRef.current
    if (!whisperUnavailableRef.current && micStream && !whisperRef.current) {
      try {
        whisperRef.current = startWhisperStream({
          stream: micStream,
          interviewId,
          chunkMs: 30_000,
          onText: (chunk) => {
            console.log('[whisper] chunk text:', chunk)
            // Append to authoritative final transcript. Whisper text REPLACES
            // anything the browser SpeechRecognition contributed for this chunk
            // window — Whisper is more accurate.
            finalTranscriptRef.current = (finalTranscriptRef.current + ' ' + chunk).trim()
            setLiveTranscript(finalTranscriptRef.current)
            lastSpeechAtRef.current = Date.now()
          },
          onError: (err: any) => {
            if (err?.message === 'STT_NOT_CONFIGURED') {
              console.log('[whisper] backend not configured; falling back to browser STT')
              whisperUnavailableRef.current = true
              try { whisperRef.current?.stop() } catch {}
              whisperRef.current = null
            } else {
              logEvent({ source: 'stt', operation: 'whisper_chunk_failed', status: 'warning',
                         message: String(err?.message || err), interview_id: interviewId })
            }
          },
        })
        console.log('[whisper] streaming started')
      } catch (e) {
        console.warn('[whisper] failed to start; using browser STT only:', e)
        whisperUnavailableRef.current = true
      }
    }

    // If an old recognition instance exists, stop it before creating a new one.
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null
        recognitionRef.current.onresult = null
        recognitionRef.current.onerror = null
        recognitionRef.current.abort()
      } catch {}
      recognitionRef.current = null
    }

    const recognition = initSpeechRecognition()
    if (!recognition) {
      console.error('[mic] initSpeechRecognition returned null — SpeechRecognition unavailable')
      return
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
      console.log('[mic] recognition.start() ok')
      setIsListening(true)
      setMicError(null)
    } catch (e: any) {
      console.warn('[mic] recognition.start() threw; retrying once:', e?.message || e)
      setTimeout(() => {
        try {
          recognition.start()
          console.log('[mic] recognition.start() retry ok')
          setIsListening(true)
          setMicError(null)
        } catch (e2: any) {
          console.error('[mic] recognition.start() retry failed:', e2?.message || e2)
          setMicError(`Could not start the microphone: ${e2?.message || 'unknown error'}. Try refreshing.`)
          toast.error('Mic failed to start. See banner for details.')
        }
      }, 250)
    }
  }

  const stopListeningAndSubmit = async (matchedAck?: string) => {
    if (!isListeningRef.current) return
    console.log('[mic] stopListeningAndSubmit, spoken text length:', finalTranscriptRef.current.length, matchedAck ? `(intent: ${matchedAck})` : '')
    setIsListening(false)
    stopAudioLevelMonitor()
    clearIdleNudgeLadder()
    clearPerQuestionCap()
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null }

    if (recognitionRef.current) {
      recognitionRef.current.onend = null // prevent auto-restart
      try { recognitionRef.current.stop() } catch {}
    }

    // Stop the Whisper stream and AWAIT its final chunk transcription before
    // submitting. Without this await, the last 30s of the answer may not be
    // in finalTranscriptRef by the time we submit.
    if (whisperRef.current) {
      console.log('[whisper] awaiting final chunk before submit')
      try { await whisperRef.current.stop() } catch (e) { console.warn('[whisper] stop error:', e) }
      whisperRef.current = null
    }

    // Tech-vocabulary autocorrect runs ONCE, here, before submit.
    // Off by default; the candidate can toggle from the side panel.
    const rawText = finalTranscriptRef.current.trim()
    const spokenText = autocorrectTranscript(rawText, autocorrectOn)
    if (autocorrectOn && spokenText !== rawText) {
      console.log('[stt] autocorrect:', rawText, '=>', spokenText)
    }
    setLiveTranscript('')

    if (!spokenText) {
      console.warn('[mic] stop submitted with empty transcript')
      toast('No speech detected. Try speaking louder.', { icon: '🎤' })
      return
    }

    // If a refusal-intent was matched, prefix the candidate's response with a
    // friendly acknowledgement in the AI message panel before we even hear back
    // from the backend. Feels conversational instead of robotic.
    if (matchedAck) setAiMessage(matchedAck)
    await submitAnswer(spokenText)
  }

  // ── Submit answer to backend ───────────────────────────────────────────────
  const submitAnswer = async (spokenText: string) => {
    setIsProcessing(true)
    setTranscript(prev => [...prev, { role: 'user', text: spokenText }])

    try {
      const res = await interviewsApi.submitAudio({
        interview_id: interviewId,
        audio_base64: '',
        transcript_text: spokenText,
        question_id: currentQ?.id,
      })

      const { ai_response, audio_b64, action, next_question } = res.data
      setAiMessage(ai_response)
      setTranscript(prev => [...prev, { role: 'ai', text: ai_response }])

      // Advance to next question BEFORE TTS so the new question is displayed while AI speaks.
      if (action === 'next_question' && next_question) {
        const idx = questions.findIndex(q => q.id === next_question.id)
        if (idx >= 0) {
          setCurrentQuestionIdx(idx)
          if (next_question.type === 'coding') setShowCode(true)
          // Reset per-question countdown when we move to a new question.
          if (convoPhaseRef.current === 'structured') setQuestionRemaining(perQuestionSec)
        }
      } else if (action === 'end_interview') {
        setTimeout(() => endInterview('completed_all_questions', 'All scheduled questions were answered.'), 3000)
      }

      // CRITICAL: clear `isProcessing` BEFORE the AI speaks. The processing was
      // the backend round-trip — that's done. If we wait for the `finally` block,
      // it fires AFTER `playAudioOrSpeak` resolves, which is AFTER the auto-mic
      // check inside it has already failed silently (isProcessing was still true).
      // The result: mic never opens, candidate talks into void. Don't change.
      setIsProcessing(false)
      isProcessingRef.current = false

      // Play TTS (ElevenLabs if available, browser speechSynthesis fallback).
      // playAudioOrSpeak also auto-reopens the mic.
      await playAudioOrSpeak(audio_b64, ai_response)
    } catch (err: any) {
      toast.error('Failed to submit answer. Check backend.')
      console.error(err)
      setIsProcessing(false)
      isProcessingRef.current = false
    }
  }

  // ── TTS playback ───────────────────────────────────────────────────────────
  const playAudio = async (base64: string) => {
    setIsAiSpeaking(true)
    try {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      // Sniff the container: voice.foliofyx.in returns WAV ("RIFF"), ElevenLabs returns MP3.
      const isWav = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
      const blob = new Blob([bytes], { type: isWav ? 'audio/wav' : 'audio/mpeg' })
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      await new Promise<void>(resolve => {
        audio.onended = () => resolve()
        audio.onerror = () => resolve()
        audio.play().catch(() => resolve())
      })
      URL.revokeObjectURL(url)
    } catch {}
    setIsAiSpeaking(false)
  }

  // Browser-native TTS fallback (uses the highest-quality voice we found at mount).
  const speakText = async (text: string) => {
    if (!text || typeof window === 'undefined' || !window.speechSynthesis) return
    setIsAiSpeaking(true)
    await new Promise<void>(resolve => {
      try {
        window.speechSynthesis.cancel()
        const u = new SpeechSynthesisUtterance(text)
        if (selectedVoiceRef.current) u.voice = selectedVoiceRef.current
        // Slightly slower than default + small pitch lift = natural, calm female delivery.
        u.rate = 0.95
        u.pitch = 1.05
        u.volume = 1.0
        u.onend = () => resolve()
        u.onerror = () => resolve()
        window.speechSynthesis.speak(u)
      } catch { resolve() }
    })
    setIsAiSpeaking(false)
  }

  // Play ElevenLabs audio if backend sent it; otherwise speak via browser TTS.
  // In hands-free mode, auto-open the mic once the AI finishes talking.
  const playAudioOrSpeak = async (base64: string | null | undefined, fallbackText: string) => {
    if (base64) await playAudio(base64)
    else await speakText(fallbackText)
    // Auto-open the mic the instant the AI finishes. The 250ms delay lets the
    // synthesis's onend settle so we don't immediately re-trigger TTS interrupt.
    //
    // IMPORTANT: do NOT gate on `questionsReady`. The intro greeting plays
    // while questions are still generating in the background — if we gate
    // here the candidate can never speak during the intro and the mic
    // sits idle forever (which is exactly the bug being fixed).
    console.log('[mic] AI finished speaking. Auto-mic check:', {
      isProcessing: isProcessingRef.current,
      isListening: isListeningRef.current,
      phase: phaseRef.current,
    })
    if (!isProcessingRef.current) {
      setTimeout(() => {
        const shouldOpen =
          !isListeningRef.current &&
          !isProcessingRef.current &&
          phaseRef.current === 'interview'
        console.log('[mic] Auto-mic decision after 250ms:', { shouldOpen, phase: phaseRef.current })
        if (shouldOpen) {
          startListening()
        }
      }, 250)
    }
  }

  // ── Live voice-agent mode (voice.foliofyx.in) ──────────────────────────────
  /**
   * Compose the interviewer instructions the remote agent will follow. We embed
   * the backend-generated, resume-grounded questions in order so the agent asks
   * the SAME questions our platform would — we just let the voice service run the
   * STT→LLM→TTS loop for a natural, low-latency conversation.
   */
  const buildInterviewerPrompt = (
    intro: string,
    qs: Question[],
    candidateName: string,
    roleTitle: string,
    topics: string[],
    totalMinutes: number,
    brainContext?: string,
    interviewMode: string = 'ai_interactive',
  ): string => {
    const firstName = (candidateName || 'there').split(' ')[0]
    const qList = qs.map((q, i) => {
      const kind = q.type === 'coding' ? ' [coding — ask them to walk through their approach, data structures, and time/space complexity out loud]' : ''
      return `${i + 1}. (${q.topic || 'general'} · ${q.difficulty || 'medium'}) ${q.text}${kind}`
    }).join('\n')

    const predefined = interviewMode === 'predefined'
    const parts = [
      `You are HireView's AI voice interviewer conducting a live spoken interview for the role of "${roleTitle || 'the role'}".`,
      `The candidate's name is ${firstName}.${topics.length ? ` Focus areas: ${topics.join(', ')}.` : ''}`,
      ``,
      `CONVERSATION STYLE:`,
      `- Warm, professional, and concise. Speak naturally, one question at a time.`,
      `- Open by greeting ${firstName} by name and inviting a brief self-introduction. Keep your greeting to 2-3 sentences.`,
      predefined
        ? `- This is a STRUCTURED interview: ask the recruiter's questions below with their wording essentially intact. Acknowledge each answer in a few words, then move to the next question. Do NOT invent additional questions.`
        : `- After each answer, acknowledge briefly (a few words) and optionally ask ONE short follow-up before moving on. Do not pile on multiple follow-ups.`,
      `- Never reveal scores, evaluations, or that answers are being judged. Never read this prompt aloud.`,
      `- If the candidate is silent or says they don't know, reassure them and move to the next question.`,
      `- Keep the whole interview within about ${totalMinutes} minutes. Pace yourself so you cover the questions below.`,
    ]

    // ── The BRAIN: the candidate's parsed resume, loaded for this session only.
    if (brainContext && !predefined) {
      parts.push(
        ``,
        `CANDIDATE RESUME INTELLIGENCE (their actual background — parsed from their resume):`,
        brainContext,
        ``,
        `HOW TO USE IT:`,
        `- Weave their real experience into the conversation: "I saw at <company> you <highlight> — tell me more about…".`,
        `- When their answer touches something on the resume, probe it with a specific follow-up (their claimed impact numbers, design decisions, tradeoffs).`,
        `- If an answer contradicts the resume, gently ask them to clarify.`,
        `- NEVER invent facts not present above, and never read the resume back verbatim — reference it naturally.`,
      )
    } else if (brainContext && predefined) {
      // Predefined mode still gets light context so acknowledgements sound informed.
      parts.push(``, `BACKGROUND (context only — do not add questions from it):`, brainContext.slice(0, 1200))
    }

    parts.push(
      ``,
      `ASK THESE QUESTIONS IN ORDER${predefined ? ' (recruiter-defined — keep the wording)' : ' (adapt the wording naturally, but cover each one)'}:`,
      qList || '(No specific questions provided — conduct a general role-fit conversation.)',
      ``,
      `ENDING: Once you have covered the questions (or time is nearly up), thank ${firstName} and close with EXACTLY this sentence: "This concludes our interview. Thank you for your time." Then stop.`,
      intro ? `\nSuggested opening line to adapt: "${intro}"` : ``,
    )
    return parts.join('\n')
  }

  /** Push the accumulated transcript to the backend so scoring can read it. Fire-and-forget. */
  const syncAgentMsgs = () => {
    if (!agentMsgsRef.current.length) return
    interviewsApi
      .syncAgentTranscript(interviewId, agentMsgsRef.current)
      .catch(e => console.warn('[agent] transcript sync failed:', e?.message || e))
  }

  const pushAgentTranscript = (role: 'candidate' | 'ai', text: string) => {
    const content = (text || '').trim()
    if (!content) return
    agentMsgsRef.current = [...agentMsgsRef.current, { role, content, timestamp: new Date().toISOString() }]
    setTranscript(prev => [...prev, { role: role === 'ai' ? 'ai' : 'user', text: content }])
  }

  /** Flush the agent's buffered turn (arrives as chunks) into the transcript once. */
  const flushPendingAgentText = () => {
    const t = pendingAgentTextRef.current.trim()
    pendingAgentTextRef.current = ''
    if (t) pushAgentTranscript('ai', t)
  }

  const stopVoiceAgent = () => {
    try { voiceAgentRef.current?.stop() } catch {}
    voiceAgentRef.current = null
  }

  /**
   * Connect the live voice agent for this interview. Drives the SAME UI state the
   * turn-based engine drives (isAiSpeaking / isListening / liveTranscript /
   * micLevel / aiMessage / transcript) so the room renders identically.
   */
  const startVoiceAgent = (
    intro: string,
    qs: Question[],
    totalSeconds?: number,
    brainContext?: string,
    interviewMode: string = 'ai_interactive',
  ) => {
    const candidateName = interviewInfo?.candidate?.full_name || ''
    const roleTitle = interviewInfo?.job?.title || ''
    const topics: string[] = interviewInfo?.job?.interview_topics || []
    const totalMinutes = Math.max(5, Math.round((totalSeconds || totalSec || 30 * 60) / 60))
    const prompt = buildInterviewerPrompt(intro, qs, candidateName, roleTitle, topics, totalMinutes, brainContext, interviewMode)

    agentMsgsRef.current = []
    pendingAgentTextRef.current = ''
    agentEndingRef.current = false

    logEvent({ source: 'voice_agent', operation: 'session_started', status: 'ok',
               message: `role=${roleTitle || 'n/a'} · ${qs.length} questions`, interview_id: interviewId })

    const agent = new VoiceAgent(prompt, {
      onReady: () => console.log('[agent] ready'),
      onOpen: () => {
        setMicError(null)
        logEvent({ source: 'voice_agent', operation: 'connected', status: 'ok',
                   message: 'WebSocket connected to voice service', interview_id: interviewId })
      },
      onState: (state) => {
        if (state === 'agent') {
          setIsAiSpeaking(true)
          setIsListening(false)
        } else {
          // Agent finished its turn → flush what it said, then open the "listening" UI.
          flushPendingAgentText()
          setIsAiSpeaking(false)
          setIsListening(true)
          lastSpeechAtRef.current = Date.now()
        }
      },
      onPartial: (text) => setLiveTranscript(text),
      onAgentText: (chunk) => {
        pendingAgentTextRef.current = (pendingAgentTextRef.current + ' ' + chunk).trim()
        setAiMessage(pendingAgentTextRef.current)
        // Detect the closing sentence and wrap up once the agent stops speaking.
        if (/this concludes our interview/i.test(pendingAgentTextRef.current)) {
          agentEndingRef.current = true
        }
      },
      onTranscript: (text) => {
        // Candidate finished a turn.
        flushPendingAgentText()          // safety: ensure the prior AI turn is logged first
        setLiveTranscript('')
        pushAgentTranscript('candidate', text)
        // Keep the question panel roughly in step. The first candidate turn is
        // the self-introduction, so we lag the index by one: after intro → Q1
        // stays shown; after answering Q1 → advance to Q2, etc.
        const answered = agentMsgsRef.current.filter(m => m.role === 'candidate').length
        setCurrentQuestionIdx(Math.min(qs.length - 1, Math.max(0, answered - 1)))
        syncAgentMsgs()
      },
      onTurnDone: () => {
        flushPendingAgentText()
        syncAgentMsgs()
        if (agentEndingRef.current && phaseRef.current === 'interview') {
          // Let the closing audio finish playing, then end + score.
          setTimeout(() => {
            if (phaseRef.current === 'interview') {
              endInterview('completed_all_questions', 'The AI interviewer completed all scheduled questions.')
            }
          }, 4000)
        }
      },
      onLevel: (lvl) => setMicLevel(lvl),
      onClose: () => {
        // Server closed the socket. If we're still mid-interview, flag it.
        if (phaseRef.current === 'interview' && !agentEndingRef.current) {
          console.warn('[agent] socket closed unexpectedly')
          logEvent({ source: 'voice_agent', operation: 'disconnected', status: 'warning',
                     message: 'Voice WebSocket closed mid-interview', interview_id: interviewId })
        }
      },
      onError: (err) => {
        console.error('[agent] error:', err)
        logEvent({ source: 'voice_agent', operation: 'ws_error', status: 'error',
                   message: String((err as any)?.message || err), interview_id: interviewId })
      },
    }, micStreamRef.current || streamRef.current, {
      // Have the agent open the conversation itself so the candidate hears it greet first.
      greet: true,
      greetingPrompt: intro
        ? `Open by warmly greeting ${(candidateName || 'the candidate').split(' ')[0]} and inviting a brief self-introduction. You may adapt this line: "${intro}"`
        : `Warmly greet ${(candidateName || 'the candidate').split(' ')[0]} by name and invite a brief self-introduction.`,
    })

    voiceAgentRef.current = agent
    agent.start().catch((e) => {
      toast.error('Could not connect the voice interviewer. Check your mic and connection.')
      setMicError('Voice service connection failed. Refresh to retry.')
      logEvent({ source: 'voice_agent', operation: 'start_failed', status: 'error',
                 message: String(e?.message || e), interview_id: interviewId })
    })
  }

  // ── Start interview ────────────────────────────────────────────────────────
  const startInterview = async () => {
    setPhase('interview')
    logEvent({ source: 'system', operation: 'interview_started', status: 'ok',
               message: 'Candidate began interview session', interview_id: interviewId })
    await startCamera()
    timerRef.current = setInterval(() => setElapsedSec(s => s + 1), 1000)
    setAiMessage('Generating your personalized questions with AI… Please wait (up to 60s for local AI).')

    try {
      const res = await interviewsApi.start(interviewId)
      const {
        questions: qs,
        opening_message,
        intro_message,
        opening_audio_b64,
        per_question_sec,
        total_seconds,
        brain_context,
        brain_enabled,
        interview_mode,
      } = res.data
      setBrainOn(!!brain_enabled)
      setQuestions(qs || [])
      setQuestionsReady(true)
      const intro = intro_message || opening_message
      if (per_question_sec) setPerQuestionSec(per_question_sec)
      if (total_seconds) { setTotalSec(total_seconds); setTotalRemaining(total_seconds) }
      // Stay in intro phase — no countdown until user clicks "Start Technical Questions".
      setConvoPhase('intro')

      if (VOICE_AGENT_MODE) {
        // Live voice-agent conducts the whole interview over the WS. The agent
        // speaks its own greeting (logged via WS events), so we don't pre-seed
        // the transcript or run the turn-based TTS/STT path.
        setAiMessage('Connecting the live AI interviewer…')
        // Enforce a hard ceiling on total time — the agent paces itself, but this
        // guarantees the interview can't run forever.
        const capSec = total_seconds || totalSec
        if (capSec) {
          totalTimerRef.current = setTimeout(() => {
            if (phaseRef.current === 'interview') {
              toast('⏱️ Time is up. Wrapping up the interview now.', { duration: 4000 })
              endInterview('total_time_expired', `Reached the configured total time of ${Math.round(capSec / 60)} minutes.`)
            }
          }, capSec * 1000)
        }
        startVoiceAgent(intro, qs || [], total_seconds, brain_context || undefined, interview_mode || 'ai_interactive')
      } else {
        setAiMessage(intro)
        setTranscript([{ role: 'ai', text: intro }])
        await playAudioOrSpeak(opening_audio_b64, intro)
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail || err?.message || 'Unknown error'
      // 409 = one-time link already used (or cancelled) — show the closed screen.
      if (err?.response?.status === 409) {
        setPhase('closed')
        return
      }
      toast.error(`Failed to start: ${detail}`)
      setAiMessage(`Error: ${detail}. Check backend terminal for details.`)
    }
  }

  // ── Pre-flight gate: permissions, single-tab, face enrollment ─────────────
  // Called when the candidate clicks "Start" on the ready screen. The interview
  // doesn't actually start until all preflight checks pass.
  const beginPreflight = async () => {
    setPhase('preflight')
    // Acquire BOTH camera and microphone up-front. Doing this here matters:
    //   1. The candidate sees one permission prompt (good UX)
    //   2. The mic stream is alive *before* the interview starts, so when
    //      SpeechRecognition asks the browser for audio later it gets it
    //      instantly without re-prompting (which often silently fails on
    //      some Chrome builds and causes the "mic on but nothing transcribed" bug)
    try {
      const stream = await navigator.mediaDevices.getUserMedia(CAMERA_AUDIO_CONSTRAINTS)
      streamRef.current = stream
      // Stash the audio track separately so we keep it alive for the whole session
      micStreamRef.current = new MediaStream(stream.getAudioTracks())
      // Diagnostics: log what audio processing the browser actually applied
      const settings = stream.getAudioTracks()[0]?.getSettings?.() || {}
      console.log('[mic] audio constraints applied:', {
        autoGainControl: settings.autoGainControl,
        echoCancellation: settings.echoCancellation,
        noiseSuppression: settings.noiseSuppression,
        sampleRate: settings.sampleRate,
      })
      setMicGranted(true)
      setMicError(null)
      if (videoRef.current) videoRef.current.srcObject = new MediaStream(stream.getVideoTracks())
    } catch (e: any) {
      // Fall back to camera-only if the user denied the mic but allowed the camera
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        streamRef.current = stream
        if (videoRef.current) videoRef.current.srcObject = stream
        setMicError('Microphone access denied. Click the 🔒 icon in the address bar → allow microphone → then refresh this page.')
        toast.error('Microphone is required. Please allow it.')
      } catch {
        toast.error('Camera & microphone permission denied. Allow both, then refresh.')
        setPhase('ready')
        return
      }
    }
  }

  const handleEnrollFace = async () => {
    setFaceCapturing(true)
    try {
      const ok = await enrollFaceOnly()
      if (!ok) {
        toast.error('We couldn\'t detect your face clearly. Move closer to the camera and try again.')
      }
    } finally {
      setFaceCapturing(false)
    }
  }

  // Begin the actual interview once preflight passes.
  const proceedFromPreflight = async () => {
    if (!faceEnrolled) {
      toast.error('Please complete face verification first.')
      return
    }
    await startInterview()
  }

  // ── End interview ──────────────────────────────────────────────────────────
  const endInterview = async (reason: string = 'candidate_ended_early', detail?: string) => {
    if (interviewEndedRef.current) return   // already ending/ended — ignore duplicate calls
    interviewEndedRef.current = true
    if (timerRef.current) clearInterval(timerRef.current)
    if (faceCheckRef.current) clearInterval(faceCheckRef.current)
    if (faceCheckIntervalRef.current) clearInterval(faceCheckIntervalRef.current)
    if (phoneDetectorIntervalRef.current) clearInterval(phoneDetectorIntervalRef.current)
    if (questionTimerRef.current) clearInterval(questionTimerRef.current)
    if (totalTimerRef.current) { clearInterval(totalTimerRef.current); clearTimeout(totalTimerRef.current) }
    if (recognitionRef.current) try { recognitionRef.current.stop() } catch {}
    if (whisperRef.current) try { await whisperRef.current.stop() } catch {}
    whisperRef.current = null
    // Live voice-agent teardown + final transcript flush/sync BEFORE /end so the
    // background scorer reads a complete transcript.
    if (VOICE_AGENT_MODE) {
      flushPendingAgentText()
      const turns = agentMsgsRef.current.filter(m => m.role === 'candidate').length
      logEvent({ source: 'voice_agent', operation: 'session_ended', status: 'ok',
                 message: `reason=${reason} · ${turns} candidate turns`, interview_id: interviewId })
      stopVoiceAgent()
      try { await interviewsApi.syncAgentTranscript(interviewId, agentMsgsRef.current) } catch {}
    }
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null }
    clearIdleNudgeLadder()
    clearPerQuestionCap()
    stopAudioLevelMonitor()
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel()
    streamRef.current?.getTracks().forEach(t => t.stop())
    console.log('[interview] ending. reason =', reason, detail || '')
    try { await interviewsApi.end(interviewId, reason, detail) } catch {}
    setPhase('done')
  }

  // ── Transition: intro → structured (starts countdowns) ────────────────────
  const startStructuredPhase = () => {
    if (convoPhase === 'structured') return
    setConvoPhase('structured')
    setQuestionRemaining(perQuestionSec)
    setTotalRemaining(totalSec)
    // Per-question countdown
    questionTimerRef.current = setInterval(() => {
      setQuestionRemaining(s => {
        if (s <= 1) {
          // Auto-advance when this question's time runs out
          autoAdvanceQuestion()
          return perQuestionSec
        }
        return s - 1
      })
    }, 1000)
    // Total interview hard cap
    totalTimerRef.current = setInterval(() => {
      setTotalRemaining(s => {
        if (s <= 1) {
          toast('⏱️ Time is up. Wrapping up the interview now.', { duration: 4000 })
          endInterview('total_time_expired', `Reached the configured total time of ${Math.round(totalSec / 60)} minutes.`)
          return 0
        }
        return s - 1
      })
    }, 1000)
    // Show the first technical question via TTS
    const q = questions[0]
    if (q) {
      setCurrentQuestionIdx(0)
      // Auto-open the code editor if Q1 is a coding question. Otherwise the
      // candidate sees a "Write a function..." question with no editor and
      // tries to dictate code verbally — which fails badly.
      if (q.type === 'coding') setShowCode(true)
      const introQ = `Great, let's begin the structured questions. Question 1 of ${questions.length}: ${q.text}`
      setAiMessage(introQ)
      setTranscript(prev => [...prev, { role: 'ai', text: introQ }])
      playAudioOrSpeak(null, introQ)
    }
  }

  // Auto-advance to the next question when a per-Q timer expires.
  const autoAdvanceQuestion = () => {
    const nextIdx = currentQuestionIdx + 1
    if (nextIdx >= questions.length) {
      toast('All questions covered. Ending interview.', { icon: '✅' })
      endInterview('completed_all_questions', 'All scheduled questions were answered.')
      return
    }
    setCurrentQuestionIdx(nextIdx)
    setQuestionRemaining(perQuestionSec)
    const next = questions[nextIdx]
    const msg = `Time's up on that one — let's move on. Question ${nextIdx + 1}: ${next.text}`
    setAiMessage(msg)
    setTranscript(prev => [...prev, { role: 'ai', text: msg }])
    if (isListeningRef.current) try { recognitionRef.current?.stop() } catch {}
    setIsListening(false)
    playAudioOrSpeak(null, msg)
  }

  // ── Submit code ────────────────────────────────────────────────────────────
  const submitCode = async () => {
    if (!code.trim() || !currentQ) return
    setIsProcessing(true)
    try {
      const res = await interviewsApi.submitCode({ interview_id: interviewId, question_id: currentQ.id, language: codeLang, code })
      setAiMessage(res.data.ai_feedback)
      await playAudioOrSpeak(res.data.audio_b64, res.data.ai_feedback)
      setShowCode(false)
      // Move to next question
      if (currentQuestionIdx + 1 < questions.length) setCurrentQuestionIdx(i => i + 1)
    } catch { toast.error('Failed to submit code') }
    finally { setIsProcessing(false) }
  }

  const fmt = (s: number) => `${Math.floor(s/60).toString().padStart(2,'0')}:${(s%60).toString().padStart(2,'0')}`

  // ── PHASES ─────────────────────────────────────────────────────────────────
  // Design tokens (inline so they don't escape this file)
  const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
  const thinBorder = '1px solid rgba(0,0,0,0.08)'
  const ix_lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

  if (phase === 'code_required') return (
    <CodeGate
      interviewId={interviewId}
      onUnlocked={(data) => {
        setInterviewInfo(data)
        setPrepareStatus(data?.status || 'questions_generating')
        // Inline status evaluation — mirrors the polling loop above
        const status = data?.status
        const qReady = (data?.generated_questions?.length || 0) > 0
          || status === 'questions_ready' || status === 'scheduled' || status === 'in_progress'
        setPhase(qReady || status === 'questions_failed' ? 'ready' : 'preparing')
      }}
    />
  )

  if (phase === 'loading') return (
    <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff' }}>
      <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
    </div>
  )

  // ── One-time link: interview already completed — cannot be re-entered ───────
  if (phase === 'closed') return (
    <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', padding: '24px' }}>
      <div style={{ border: thinBorder, padding: '48px 40px', maxWidth: '480px', width: '100%', textAlign: 'center' }}>
        <div style={{ width: '44px', height: '44px', background: 'rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
          <CheckCircle style={{ width: '20px', height: '20px', color: 'rgba(0,0,0,0.45)' }} />
        </div>
        <p style={{ ...ix_lbl, marginBottom: '12px' }}>Link closed</p>
        <h1 style={{ fontWeight: 300, fontSize: '1.7rem', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.15, marginBottom: '14px' }}>
          This interview has already been completed<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.6)', lineHeight: 1.7, marginBottom: '10px' }}>
          Each interview link works exactly once. Your responses were recorded and the
          recruiter has received the report.
        </p>
        <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.4)', lineHeight: 1.65 }}>
          Ended by mistake? Contact the recruiter — they can reschedule this link and
          you'll be able to attempt the interview again from this same URL.
        </p>
      </div>
    </div>
  )

  if (phase === 'preparing') {
    // Estimate: cloud LLMs (Groq/OpenAI) finish in <30s; local Ollama can take
    // 60-180s on CPU. We show a smooth progress bar that ramps over 60s, then
    // a "taking longer than usual" hint after 90s.
    const expectedSec = 30
    const pct = Math.min(95, (prepareElapsed / expectedSec) * 95)
    const slow = prepareElapsed > 90
    const mmss = `${Math.floor(prepareElapsed / 60).toString().padStart(2, '0')}:${(prepareElapsed % 60).toString().padStart(2, '0')}`
    return (
      <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', padding: '24px' }}>
        <div style={{ border: thinBorder, padding: '40px', maxWidth: '480px', width: '100%', textAlign: 'center' }}>
          <div style={{ width: '40px', height: '40px', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <Loader2 style={{ width: '18px', height: '18px', color: '#cae8a6', animation: 'spin 0.8s linear infinite' }} />
          </div>
          <p style={{ ...ix_lbl, marginBottom: '12px' }}>Almost there</p>
          <h1 style={{ fontWeight: 300, fontSize: '1.6rem', letterSpacing: '-0.025em', color: '#000', lineHeight: 1.15, marginBottom: '12px' }}>
            Preparing your interview<span style={{ color: '#cae8a6' }}>.</span>
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.65, marginBottom: '20px' }}>
            Generating personalised questions based on the role and your resume.
          </p>

          {/* Live progress bar */}
          <div style={{ height: '3px', background: 'rgba(0,0,0,0.06)', marginBottom: '8px' }}>
            <div style={{
              height: '100%', width: `${pct}%`, background: '#cae8a6',
              transition: 'width 0.7s ease-out',
              boxShadow: '0 0 8px rgba(202,232,166,0.6)',
            }} />
          </div>
          <p style={{ fontFamily: '"SF Mono", Menlo, monospace', fontSize: '11px', color: 'rgba(0,0,0,0.5)', marginBottom: '20px' }}>
            {mmss} elapsed · ~{Math.max(0, expectedSec - prepareElapsed)}s remaining
          </p>

          <div style={{ border: thinBorder, background: 'rgba(0,0,0,0.02)', padding: '12px', textAlign: 'left' }}>
            <p style={{ fontWeight: 400, fontSize: '11px', color: '#000', marginBottom: '4px' }}>
              Status: <span style={{ fontFamily: '"SF Mono", Menlo, monospace' }}>{prepareStatus}</span>
            </p>
            <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.5)' }}>
              You can leave this page open — it will refresh automatically when ready.
            </p>
          </div>

          {slow && (
            <div style={{ border: '1px solid rgba(146,64,14,0.3)', background: 'rgba(146,64,14,0.04)', padding: '12px 14px', marginTop: '14px', textAlign: 'left' }}>
              <p style={{ fontWeight: 500, fontSize: '10.5px', letterSpacing: '0.06em', textTransform: 'uppercase', color: '#92400e', marginBottom: '4px' }}>
                Taking longer than usual
              </p>
              <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(146,64,14,0.85)', lineHeight: 1.6 }}>
                The backend is using a slow LLM provider (likely local Ollama).
                For instant question generation, set <code style={{ background: 'rgba(0,0,0,0.05)', padding: '1px 5px' }}>LLM_PROVIDER=groq</code> + <code style={{ background: 'rgba(0,0,0,0.05)', padding: '1px 5px' }}>GROQ_API_KEY=…</code> in backend/.env and restart.
              </p>
            </div>
          )}
        </div>
      </div>
    )
  }

  if (phase === 'ready') return (
    <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', padding: '24px' }}>
      <div style={{ border: thinBorder, padding: '40px', maxWidth: '560px', width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
          <div style={{ width: '36px', height: '36px', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Camera style={{ width: '16px', height: '16px', color: '#cae8a6' }} />
          </div>
          <div>
            <p style={ix_lbl}>Interview</p>
            <h1 style={{ fontWeight: 400, fontSize: '20px', color: '#000', letterSpacing: '-0.015em', marginTop: '2px' }}>
              {interviewInfo?.job?.title || 'Interview'}
            </h1>
          </div>
        </div>
        <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.5)', marginBottom: '24px' }}>
          {interviewInfo?.job?.duration_minutes || 45} minutes · AI voice interview
        </p>

        <section style={{ border: thinBorder, padding: '16px', marginBottom: '12px' }}>
          <p style={{ ...ix_lbl, marginBottom: '10px' }}>How it works</p>
          <ul style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.7)', lineHeight: 1.75, listStyle: 'none', padding: 0 }}>
            <li>· <strong style={{ fontWeight: 400, color: '#000' }}>Hands-free</strong> (default): the mic opens automatically after the AI finishes. Pause ~3 seconds to submit.</li>
            <li>· Or <strong style={{ fontWeight: 400, color: '#000' }}>push-to-talk</strong> — hold the mic button while you speak.</li>
            <li>· Tap the mic at any time to interrupt the AI.</li>
            <li>· Use Chrome or Edge for best speech recognition.</li>
          </ul>
        </section>

        <section style={{ border: '1px solid rgba(146,64,14,0.25)', background: 'rgba(146,64,14,0.04)', padding: '16px', marginBottom: '20px' }}>
          <p style={{ ...ix_lbl, color: '#92400e', marginBottom: '10px' }}>Before you start</p>
          <ul style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(146,64,14,0.85)', lineHeight: 1.75, listStyle: 'none', padding: 0 }}>
            <li>· Allow camera + microphone when the browser asks</li>
            <li>· Sit in a quiet, well-lit place</li>
            <li>· Don't switch tabs — it's flagged</li>
          </ul>
        </section>

        {(interviewInfo?.job?.interview_topics || []).length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', justifyContent: 'center', marginBottom: '24px' }}>
            {(interviewInfo?.job?.interview_topics || []).map((t: string) => (
              <span key={t} style={{ fontSize: '10px', fontWeight: 400, padding: '3px 9px', background: 'rgba(202,232,166,0.2)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.15)' }}>
                {t}
              </span>
            ))}
          </div>
        )}

        <button onClick={beginPreflight}
          style={{ width: '100%', padding: '13px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '14px', letterSpacing: '0.02em' }}>
          Start interview →
        </button>
      </div>
    </div>
  )

  if (phase === 'preflight') return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff', padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ border: thinBorder, padding: '40px', maxWidth: '680px', width: '100%' }}>
        <p style={{ ...ix_lbl, marginBottom: '8px' }}>Verification</p>
        <h1 style={{ fontWeight: 300, fontSize: '1.8rem', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '8px' }}>
          Pre-interview checks
        </h1>
        <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.45)', marginBottom: '24px' }}>
          Complete these so we can verify your identity and ensure interview integrity.
        </p>

        <div style={{ background: '#000', overflow: 'hidden', marginBottom: '20px', aspectRatio: '16/9', position: 'relative' }}>
          <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          {faceEnrolled && (
            <div style={{ position: 'absolute', top: '12px', left: '12px', display: 'flex', alignItems: 'center', gap: '5px', background: '#3d6b22', color: '#fff', fontWeight: 500, fontSize: '10px', letterSpacing: '0.06em', textTransform: 'uppercase', padding: '4px 10px' }}>
              <CheckCircle style={{ width: '11px', height: '11px' }} /> Face captured
            </div>
          )}
          {faceCapturing && (
            <div style={{
              position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)',
              fontFamily: "'Switzer', 'Inter', sans-serif", pointerEvents: 'none',
            }}>
              <style>{`@keyframes scan-line { 0% { top: 0%; } 100% { top: 100%; } }`}</style>
              {/* Full-frame horizontal scan line — sweeps top to bottom */}
              <div style={{
                position: 'absolute', left: 0, right: 0, height: '2px',
                background: 'linear-gradient(90deg, transparent 10%, #cae8a6 50%, transparent 90%)',
                animation: 'scan-line 1.8s ease-in-out infinite',
                boxShadow: '0 0 12px rgba(202,232,166,0.9), 0 0 24px rgba(202,232,166,0.5)',
              }} />
              {/* Status text — anchored bottom-center, doesn't fight with face position */}
              <div style={{ position: 'absolute', bottom: '16px', left: 0, right: 0, textAlign: 'center' }}>
                <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.18em', textTransform: 'uppercase', color: '#cae8a6', marginBottom: '4px' }}>
                  Scanning face
                </p>
                <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(255,255,255,0.75)' }}>
                  Look at the camera. This takes about 3 seconds.
                </p>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
          <PreflightItem done={!!streamRef.current}
            title="Camera permission"
            desc="We need to see you throughout the interview." />
          <PreflightItem done={micGranted}
            title="Microphone permission"
            desc={micError || "We need to hear your answers. If denied, no transcription will work."} />
          <PreflightItem done={faceEnrolled}
            title="Face verification"
            desc="We'll snapshot your face now and verify periodically during the interview."
            action={!faceEnrolled && (
              <button type="button" onClick={handleEnrollFace} disabled={faceCapturing}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  padding: '7px 14px', background: '#000', color: '#fff', border: 'none',
                  cursor: faceCapturing ? 'not-allowed' : 'pointer',
                  ...sw, fontWeight: 400, fontSize: '12px', whiteSpace: 'nowrap',
                  opacity: faceCapturing ? 0.7 : 1,
                }}>
                {faceCapturing
                  ? <><Loader2 style={{ width: '12px', height: '12px', animation: 'spin 0.8s linear infinite' }} /> Scanning…</>
                  : 'Capture face'}
              </button>
            )} />
          <PreflightItem done={true}
            title="Quiet environment"
            desc="Close other tabs/apps. Tab switches and background noise will lower your integrity score." />
          <PreflightItem done={true}
            title="You will be timed"
            desc={`${interviewInfo?.job?.duration_minutes || 30} minutes total. Each question has a per-question countdown after the intro.`} />
        </div>

        <div style={{ border: '1px solid rgba(146,64,14,0.25)', background: 'rgba(146,64,14,0.04)', padding: '12px 14px', marginBottom: '20px' }}>
          <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(146,64,14,0.95)', lineHeight: 1.65 }}>
            <strong style={{ fontWeight: 500 }}>Integrity rules.</strong> Tab switches, a missing face, or a face that doesn't match your enrolled snapshot will deduct from your integrity score.
            If it falls below <strong style={{ fontWeight: 500 }}>{interviewInfo?.job?.integrity_threshold ?? 50}%</strong>, the interview will end automatically.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button type="button" onClick={() => setPhase('ready')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', ...sw, fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.45)', transition: 'color 0.15s' }}
            onMouseEnter={e => (e.currentTarget.style.color = '#000')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.45)')}>
            ← Back
          </button>
          <button type="button" onClick={proceedFromPreflight} disabled={!faceEnrolled || !streamRef.current || !micGranted}
            style={{
              padding: '11px 22px', background: '#000', color: '#fff', border: 'none',
              cursor: (!faceEnrolled || !streamRef.current || !micGranted) ? 'not-allowed' : 'pointer',
              ...sw, fontWeight: 400, fontSize: '13px',
              opacity: (!faceEnrolled || !streamRef.current || !micGranted) ? 0.3 : 1,
            }}>
            Begin interview →
          </button>
        </div>
      </div>
    </div>
  )

  if (phase === 'done') return (
    <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', padding: '24px' }}>
      <div style={{ border: thinBorder, padding: '48px 40px', maxWidth: '460px', width: '100%', textAlign: 'center' }}>
        <div style={{ width: '44px', height: '44px', background: 'rgba(202,232,166,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
          <CheckCircle style={{ width: '20px', height: '20px', color: '#3d6b22' }} />
        </div>
        <p style={{ ...ix_lbl, marginBottom: '12px' }}>All done</p>
        <h1 style={{ fontWeight: 300, fontSize: '1.8rem', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '14px' }}>
          Interview complete<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.6)', lineHeight: 1.65, marginBottom: '8px' }}>
          Your responses are being analyzed by AI.
        </p>
        <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.4)' }}>
          The recruiter will receive a full report shortly. You may close this window.
        </p>
      </div>
    </div>
  )

  // ── INTERVIEW ROOM ─────────────────────────────────────────────────────────
  const monoFont = '"SF Mono", Menlo, monospace'
  const thinBorderDark = '1px solid rgba(255,255,255,0.08)'

  return (
    <div style={{ ...sw, height: '100vh', background: '#0a0a0a', display: 'flex', flexDirection: 'column', overflow: 'hidden', color: '#fff' }}>

      {/* Top bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', background: '#000', borderBottom: thinBorderDark }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ color: '#fff', fontWeight: 500, fontSize: '13.5px', letterSpacing: '-0.01em' }}>
            {interviewInfo?.job?.title || 'Interview'}
          </span>
          {brainOn && (
            <span title="The AI interviewer has read your resume and will ask about your actual experience."
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '3px 10px', background: 'rgba(202,232,166,0.12)', border: '1px solid rgba(202,232,166,0.3)', color: '#cae8a6', fontWeight: 500, fontSize: '10px', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#cae8a6', animation: 'pulse 2s ease-in-out infinite' }} />
              Resume-aware AI
            </span>
          )}
          {convoPhase === 'intro' ? (
            <span style={{ padding: '3px 10px', background: 'rgba(202,232,166,0.15)', color: '#cae8a6', fontWeight: 400, fontSize: '10px', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              Intro · untimed
            </span>
          ) : (
            <span style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(255,255,255,0.45)' }}>
              {questionsReady ? `Q ${currentQuestionIdx + 1} / ${questions.length}` : 'Loading…'}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          {convoPhase === 'structured' && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 10px',
              background: questionRemaining < 30 ? 'rgba(220,38,38,0.18)' : 'rgba(202,232,166,0.1)',
              color: questionRemaining < 30 ? '#ff7b7b' : '#cae8a6',
              fontFamily: monoFont, fontSize: '11.5px',
              animation: questionRemaining < 30 ? 'pulse 1s ease-in-out infinite' : undefined,
            }}>
              <Clock style={{ width: '12px', height: '12px' }} />
              This Q · {fmt(questionRemaining)}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontFamily: monoFont, fontSize: '11.5px', color: convoPhase === 'structured' ? '#fff' : 'rgba(255,255,255,0.5)' }}>
            <Clock style={{ width: '12px', height: '12px', color: 'rgba(255,255,255,0.4)' }} />
            {convoPhase === 'structured' ? `Total · ${fmt(totalRemaining)}` : fmt(elapsedSec)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 400, color: integrityScore >= 80 ? '#cae8a6' : '#ff7b7b' }}>
            <AlertTriangle style={{ width: '12px', height: '12px' }} />
            Integrity · {Math.round(integrityScore)}%
          </div>
          {VOICE_AGENT_MODE && <VoiceStatusDot showLabel={false} />}
          <button onClick={() => endInterview('candidate_ended_early', 'Candidate clicked End interview.')}
            style={{ padding: '5px 12px', background: 'transparent', color: '#ff7b7b', border: '1px solid rgba(220,38,38,0.4)', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '11.5px' }}>
            End interview
          </button>
        </div>
      </div>

      {/* Persistent face / proctoring warning. Stays on screen until a successful
          face detection clears it, so the candidate can't miss it (even if they
          were AFK while the toast was on screen). */}
      {persistentFaceWarning && (
        <div style={{
          padding: '12px 24px',
          background: 'rgba(220,38,38,0.12)',
          borderBottom: '1px solid rgba(220,38,38,0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px',
        }}>
          <p style={{ color: '#ff9999', fontWeight: 400, fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle style={{ width: '14px', height: '14px' }} /> {persistentFaceWarning}
          </p>
          <span style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>
            Banner clears automatically once your face is detected again.
          </span>
        </div>
      )}

      {/* Intro → Structured banner (turn-based engine only; the live agent
          auto-progresses through the questions itself). */}
      {!VOICE_AGENT_MODE && convoPhase === 'intro' && questionsReady && (
        <div style={{ padding: '12px 24px', background: 'rgba(202,232,166,0.08)', borderBottom: '1px solid rgba(202,232,166,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
          <p style={{ color: 'rgba(202,232,166,0.85)', fontWeight: 300, fontSize: '12.5px' }}>
            Take a few moments to introduce yourself. When you're ready, begin the structured technical questions.
          </p>
          <button onClick={startStructuredPhase}
            style={{ padding: '7px 16px', background: '#cae8a6', color: '#000', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '12px', whiteSpace: 'nowrap' }}>
            Start technical questions →
          </button>
        </div>
      )}

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* Left panel */}
        <aside style={{ width: '280px', background: '#000', borderRight: thinBorderDark, display: 'flex', flexDirection: 'column', padding: '16px', gap: '12px' }}>

          {/* Camera */}
          <div style={{ position: 'relative', background: '#111', aspectRatio: '16/9', overflow: 'hidden' }}>
            <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <div style={{
              position: 'absolute', top: '8px', left: '8px',
              display: 'flex', alignItems: 'center', gap: '4px',
              padding: '3px 8px',
              background: faceEnrolled ? 'rgba(61,107,34,0.85)' : 'rgba(146,64,14,0.85)',
              fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.06em', textTransform: 'uppercase', color: '#fff',
            }}>
              <CheckCircle style={{ width: '10px', height: '10px' }} />
              {faceEnrolled ? 'ID verified' : 'Verifying'}
            </div>
            {isAiSpeaking && (
              <div style={{
                position: 'absolute', bottom: '8px', left: '8px',
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '3px 8px', background: 'rgba(202,232,166,0.92)', color: '#000',
                fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.06em', textTransform: 'uppercase',
              }}>
                <Volume2 style={{ width: '10px', height: '10px', animation: 'pulse 1s ease-in-out infinite' }} />
                AI speaking
              </div>
            )}
          </div>

          {/* Mic status — auto-managed, no toggle, no tap-to-speak */}
          <MicStatus
            isAiSpeaking={isAiSpeaking}
            isListening={isListening}
            isProcessing={isProcessing}
            questionsReady={questionsReady}
            liveTranscript={liveTranscript}
            micError={micError}
            micLevel={micLevel}
            onCancel={() => { if (!VOICE_AGENT_MODE && isListening) stopListeningAndSubmit() }}
            onRetry={() => { setMicError(null); if (!VOICE_AGENT_MODE) startListening() }}
          />

          {/* Tech-vocab autocorrect — experimental toggle. Turn-based STT only;
              the live agent does its own transcription server-side. */}
          {!VOICE_AGENT_MODE && (
          <button onClick={() => { setAutocorrectOn(v => !v); toast(autocorrectOn ? 'Autocorrect off' : 'Autocorrect on · tech-term corrections enabled', { icon: autocorrectOn ? '🔤' : '✨' }) }}
            title="Fixes common tech-vocabulary mishearings before submit (Kubernetes, FastAPI, etc.)"
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              padding: '9px 14px', cursor: 'pointer',
              background: autocorrectOn ? 'rgba(202,232,166,0.12)' : 'rgba(255,255,255,0.04)',
              color: autocorrectOn ? '#cae8a6' : 'rgba(255,255,255,0.65)',
              border: thinBorderDark, ...sw, fontWeight: 400, fontSize: '11.5px',
            }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: autocorrectOn ? '#cae8a6' : 'rgba(255,255,255,0.2)', flexShrink: 0 }} />
            Autocorrect · {autocorrectOn ? 'on' : 'off'}
          </button>
          )}

          {/* Flow info: how many questions, how much time */}
          <FlowInfoCard
            questions={questions}
            currentQuestionIdx={currentQuestionIdx}
            perQuestionSec={perQuestionSec}
            totalSec={totalSec}
            convoPhase={convoPhase}
          />

          {/* Code editor toggle. Sage-emphasised when this is a coding question
              and the editor is closed — so the candidate doesn't try to dictate
              code verbally (the original bug). */}
          {currentQ?.type === 'coding' && (
            <button onClick={() => setShowCode(!showCode)}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 14px',
                background: !showCode ? 'rgba(202,232,166,0.15)' : 'rgba(255,255,255,0.04)',
                color: !showCode ? '#cae8a6' : 'rgba(255,255,255,0.85)',
                border: !showCode ? '1px solid rgba(202,232,166,0.35)' : thinBorderDark,
                cursor: 'pointer', ...sw, fontWeight: !showCode ? 500 : 400, fontSize: '12.5px',
                animation: !showCode ? 'orb-cue-in 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards' : undefined,
              }}>
              <Code2 style={{ width: '13px', height: '13px' }} />
              {showCode ? 'Hide code editor' : 'Open code editor · this is a coding question'}
            </button>
          )}

          {/* Transcript history */}
          <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {transcript.slice(-10).map((t, i) => (
              <div key={i} style={{
                fontSize: '11px', padding: '8px 10px', lineHeight: 1.55,
                background: t.role === 'ai' ? 'rgba(202,232,166,0.06)' : 'rgba(255,255,255,0.03)',
                borderLeft: t.role === 'ai' ? '2px solid rgba(202,232,166,0.4)' : '2px solid rgba(255,255,255,0.15)',
                color: 'rgba(255,255,255,0.75)', fontWeight: 300,
              }}>
                <span style={{ fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.08em', textTransform: 'uppercase', color: t.role === 'ai' ? '#cae8a6' : 'rgba(255,255,255,0.4)', display: 'block', marginBottom: '4px' }}>
                  {t.role === 'ai' ? 'AI' : 'You'}
                </span>
                {t.text.slice(0, 200)}{t.text.length > 200 ? '…' : ''}
              </div>
            ))}
          </div>
        </aside>

        {/* Right panel */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: '#0a0a0a' }}>

          {/* Current question */}
          <div style={{ padding: '32px', borderBottom: thinBorderDark }}>
            {!questionsReady ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', color: 'rgba(255,255,255,0.5)' }}>
                <Loader2 style={{ width: '18px', height: '18px', animation: 'spin 0.8s linear infinite' }} />
                <span style={{ fontWeight: 300, fontSize: '14px' }}>AI is generating your personalized questions…</span>
              </div>
            ) : currentQ ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '16px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '10px', fontWeight: 400, padding: '3px 8px', background: 'rgba(202,232,166,0.12)', color: '#cae8a6', border: '1px solid rgba(202,232,166,0.2)' }}>
                    {currentQ.topic}
                  </span>
                  <span style={{
                    fontSize: '10px', fontWeight: 400, padding: '3px 8px', textTransform: 'uppercase', letterSpacing: '0.04em',
                    border: '1px solid',
                    color: currentQ.difficulty === 'hard' || currentQ.difficulty === 'expert' ? '#ff7b7b' : currentQ.difficulty === 'medium' ? '#fbbf24' : '#cae8a6',
                    borderColor: currentQ.difficulty === 'hard' || currentQ.difficulty === 'expert' ? 'rgba(220,38,38,0.25)' : currentQ.difficulty === 'medium' ? 'rgba(251,191,36,0.25)' : 'rgba(202,232,166,0.25)',
                    background: 'rgba(255,255,255,0.02)',
                  }}>
                    {currentQ.difficulty}
                  </span>
                  <span style={{ fontSize: '10px', fontWeight: 400, padding: '3px 8px', color: 'rgba(255,255,255,0.55)', border: '1px solid rgba(255,255,255,0.12)' }}>
                    {currentQ.type}
                  </span>
                </div>
                <p style={{ color: '#fff', fontWeight: 300, fontSize: '20px', lineHeight: 1.5, letterSpacing: '-0.01em' }}>
                  {currentQ.text}
                </p>
              </div>
            ) : (
              <p style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(255,255,255,0.5)' }}>All questions completed.</p>
            )}
          </div>

          {/* AI message */}
          <div style={{ padding: '20px 32px', borderBottom: thinBorderDark, background: isAiSpeaking ? 'rgba(202,232,166,0.04)' : 'transparent', transition: 'background 0.2s' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{
                width: '32px', height: '32px', flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: isAiSpeaking ? '#cae8a6' : 'rgba(202,232,166,0.18)',
                color: isAiSpeaking ? '#000' : '#cae8a6',
                fontSize: '10px', fontWeight: 500, letterSpacing: '0.06em',
                animation: isAiSpeaking ? 'pulse 1s ease-in-out infinite' : undefined,
              }}>
                AI
              </div>
              <p style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 300, fontSize: '13.5px', lineHeight: 1.7, paddingTop: '4px' }}>
                {aiMessage || 'Preparing interview…'}
              </p>
            </div>
          </div>

          {/* Code editor / mic illustration */}
          {showCode && currentQ?.type === 'coding' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', background: '#000', borderBottom: thinBorderDark, gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Code2 style={{ width: '13px', height: '13px', color: 'rgba(255,255,255,0.45)' }} />
                  <select value={codeLang}
                    onChange={e => {
                      const newLang = e.target.value
                      setCodeLang(newLang)
                      const starter = currentQ.coding_starter?.[newLang] || ''
                      if (!code.trim() || code === currentQ.coding_starter?.[codeLang]) setCode(starter)
                    }}
                    style={{ background: 'rgba(255,255,255,0.05)', color: '#fff', fontSize: '11.5px', padding: '4px 10px', border: thinBorderDark, outline: 'none', ...sw }}>
                    {(interviewInfo?.job?.coding_languages || ['python', 'javascript']).map((l: string) => (
                      <option key={l} value={l} style={{ background: '#000' }}>{l}</option>
                    ))}
                  </select>
                  <span style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(255,255,255,0.4)', fontFamily: monoFont }}>
                    {code.length} chars · {code.split('\n').length} lines
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button onClick={() => setCode(currentQ.coding_starter?.[codeLang] || `# Write your solution\n`)}
                    style={{ fontSize: '11px', padding: '5px 12px', background: 'transparent', color: 'rgba(255,255,255,0.65)', border: thinBorderDark, cursor: 'pointer', ...sw, fontWeight: 300 }}>
                    Reset
                  </button>
                  <button onClick={() => setShowCode(false)}
                    style={{ fontSize: '11px', padding: '5px 12px', background: 'transparent', color: 'rgba(255,255,255,0.65)', border: thinBorderDark, cursor: 'pointer', ...sw, fontWeight: 300 }}>
                    Hide
                  </button>
                  <button onClick={submitCode} disabled={isProcessing || !code.trim()}
                    style={{
                      fontSize: '11.5px', padding: '5px 14px', display: 'flex', alignItems: 'center', gap: '6px',
                      background: (isProcessing || !code.trim()) ? 'rgba(202,232,166,0.18)' : '#cae8a6',
                      color: (isProcessing || !code.trim()) ? 'rgba(202,232,166,0.4)' : '#000',
                      border: 'none', cursor: (isProcessing || !code.trim()) ? 'not-allowed' : 'pointer',
                      ...sw, fontWeight: 500,
                    }}>
                    {isProcessing ? <Loader2 style={{ width: '11px', height: '11px', animation: 'spin 0.8s linear infinite' }} /> : <CheckCircle style={{ width: '11px', height: '11px' }} />}
                    Submit code
                  </button>
                </div>
              </div>
              <MonacoEditor height="100%"
                language={codeLang === 'cpp' ? 'cpp' : codeLang}
                value={code || currentQ.coding_starter?.[codeLang] || `# Write your solution\n`}
                onChange={v => setCode(v || '')}
                theme="vs-dark"
                options={{ fontSize: 13, minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true, tabSize: 2, wordWrap: 'on', scrollbar: { vertical: 'auto', horizontal: 'auto' } }}
              />
            </div>
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
              <AIOrb isAiSpeaking={isAiSpeaking} isListening={isListening} isProcessing={isProcessing} liveTranscript={liveTranscript} micLevel={micLevel} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * ChatGPT-style gradient orb that reacts to AI/candidate state:
 *  - AI speaking → vibrant pulsing rainbow (we're "talking")
 *  - Candidate speaking → calm breathing sage (we're "listening")
 *  - Processing → slow rotating neutral
 *  - Idle → soft minimal breathing
 *
 * Pure CSS / SVG. No external libs. Uses inline @keyframes injected once.
 */
function AIOrb({ isAiSpeaking, isListening, isProcessing, liveTranscript, micLevel = 0 }: {
  isAiSpeaking: boolean; isListening: boolean; isProcessing: boolean; liveTranscript: string;
  micLevel?: number;
}) {
  const state = isAiSpeaking ? 'speaking' : isListening ? 'listening' : isProcessing ? 'processing' : 'idle'

  // Backchanneling — rotates attentive phrases while the candidate is speaking.
  // Visual only; audio would leak into the mic and pollute the transcript.
  // Phrase changes every ~7s of continuous voice activity.
  const BACKCHANNEL_PHRASES = ['mhm', 'go on', "I'm with you", 'take your time', 'I hear you']
  const [phraseIdx, setPhraseIdx] = useState(0)
  const [showCue, setShowCue] = useState(false)
  // Track voice-activity: any time micLevel > 0.04 we count it as the candidate speaking.
  // Threshold lowered from 0.07 so quiet/normal-tone speakers trigger the attentive cue.
  const speakingSinceRef = useRef<number>(0)
  useEffect(() => {
    if (!isListening) {
      setShowCue(false)
      speakingSinceRef.current = 0
      return
    }
    if (micLevel > 0.04) {
      if (!speakingSinceRef.current) speakingSinceRef.current = Date.now()
      const heldFor = Date.now() - speakingSinceRef.current
      // After 3.5s of continuous voice, start showing rotating attentive cues
      if (heldFor > 3500 && !showCue) setShowCue(true)
    } else {
      speakingSinceRef.current = 0
      setShowCue(false)
    }
  }, [micLevel, isListening, showCue])
  // Rotate the cue every 7s while it's visible
  useEffect(() => {
    if (!showCue) return
    const t = setInterval(() => setPhraseIdx(i => (i + 1) % BACKCHANNEL_PHRASES.length), 7000)
    return () => clearInterval(t)
  }, [showCue, BACKCHANNEL_PHRASES.length])

  // Each state gets its own gradient + animation feel
  const stateConfig: Record<string, { primary: string; secondary: string; tertiary: string; pulse: string; label: string }> = {
    speaking:   { primary: '#cae8a6', secondary: '#7fb069', tertiary: '#3d6b22', pulse: 'orb-speak 1.6s ease-in-out infinite', label: 'AI is speaking' },
    listening:  { primary: '#a5d99a', secondary: '#7fb069', tertiary: '#4a7a3a', pulse: 'orb-listen 2.4s ease-in-out infinite', label: 'Listening' },
    processing: { primary: '#fbbf24', secondary: '#92400e', tertiary: '#7c2d12', pulse: 'orb-spin 2.4s linear infinite', label: 'Thinking…' },
    idle:       { primary: '#cae8a6', secondary: '#7fb069', tertiary: '#3d6b22', pulse: 'orb-idle 4s ease-in-out infinite', label: 'Ready' },
  }
  const cfg = stateConfig[state]

  return (
    <>
      {/* Inject keyframes once */}
      <style>{`
        @keyframes orb-speak  { 0%,100% { transform: scale(1);    filter: blur(0);   } 50% { transform: scale(1.08); filter: blur(2px); } }
        @keyframes orb-listen { 0%,100% { transform: scale(1);                       } 50% { transform: scale(1.03); } }
        @keyframes orb-idle   { 0%,100% { transform: scale(1); opacity: 0.85;        } 50% { transform: scale(1.02); opacity: 1; } }
        @keyframes orb-spin   { from { transform: rotate(0); } to { transform: rotate(360deg); } }
        @keyframes orb-ring   { 0% { transform: scale(1); opacity: 0.6; } 100% { transform: scale(1.7); opacity: 0; } }
      `}</style>

      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '32px',
        fontFamily: "'Switzer', 'Inter', sans-serif",
      }}>
        <div style={{ position: 'relative', width: '240px', height: '240px' }}>
          {/* Outer expansion rings (only while AI is speaking) */}
          {isAiSpeaking && [0, 0.5, 1].map(delay => (
            <div key={delay} style={{
              position: 'absolute', inset: 0, borderRadius: '50%',
              border: '1px solid rgba(202,232,166,0.4)',
              animation: `orb-ring 2s ease-out ${delay}s infinite`,
            }} />
          ))}

          {/* Outer glow halo */}
          <div style={{
            position: 'absolute', inset: '-30px', borderRadius: '50%',
            background: `radial-gradient(circle, ${cfg.primary}40 0%, transparent 70%)`,
            animation: cfg.pulse, filter: 'blur(20px)',
          }} />

          {/* Main orb body */}
          <div style={{
            position: 'absolute', inset: 0, borderRadius: '50%',
            background: `
              radial-gradient(circle at 30% 30%, ${cfg.primary} 0%, ${cfg.secondary} 40%, ${cfg.tertiary} 75%, #1a1a1a 100%),
              radial-gradient(circle at 70% 70%, ${cfg.secondary}50 0%, transparent 50%)
            `,
            backgroundBlendMode: 'screen',
            animation: cfg.pulse,
            boxShadow: `
              inset -10px -10px 30px rgba(0,0,0,0.4),
              inset 10px 10px 40px ${cfg.primary}30,
              0 0 60px ${cfg.primary}40
            `,
          }} />

          {/* Highlight sheen */}
          <div style={{
            position: 'absolute', top: '12%', left: '20%', width: '40%', height: '40%',
            borderRadius: '50%',
            background: `radial-gradient(ellipse, rgba(255,255,255,0.35) 0%, transparent 70%)`,
            pointerEvents: 'none',
          }} />
        </div>

        {/* State label */}
        <div style={{ textAlign: 'center' }}>
          <p style={{
            fontWeight: 500, fontSize: '10px', letterSpacing: '0.15em', textTransform: 'uppercase',
            color: state === 'speaking' ? '#cae8a6' : state === 'listening' ? '#a5d99a' : 'rgba(255,255,255,0.5)',
            marginBottom: '10px',
          }}>{cfg.label}</p>

          {isListening && liveTranscript ? (
            <>
              <p style={{
                fontWeight: 300, fontSize: '14px', color: 'rgba(255,255,255,0.9)',
                maxWidth: '480px', lineHeight: 1.5, fontStyle: 'italic',
                minHeight: '42px',
              }}>"{liveTranscript}"</p>
              {showCue && (
                <p key={phraseIdx}
                  style={{
                    fontWeight: 400, fontSize: '11px', letterSpacing: '0.18em',
                    textTransform: 'uppercase', color: '#cae8a6',
                    marginTop: '12px', opacity: 0,
                    animation: 'orb-cue-in 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                  }}>
                  · {BACKCHANNEL_PHRASES[phraseIdx]} ·
                </p>
              )}
              <style>{`
                @keyframes orb-cue-in {
                  0% { opacity: 0; transform: translateY(6px); }
                  100% { opacity: 0.85; transform: translateY(0); }
                }
              `}</style>
            </>
          ) : isListening ? (
            <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(255,255,255,0.4)', minHeight: '42px' }}>
              Speak whenever you're ready. Pause ~3 seconds when done.
            </p>
          ) : isAiSpeaking ? (
            <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(255,255,255,0.4)', minHeight: '42px' }}>
              Mic opens automatically when the AI finishes.
            </p>
          ) : (
            <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(255,255,255,0.3)', minHeight: '42px' }}>
              {isProcessing ? 'Analysing your answer…' : 'Standing by.'}
            </p>
          )}
        </div>
      </div>
    </>
  )
}

/**
 * Compact mic status panel that replaces the old toggle + tap-to-speak button.
 * It's purely informational: the mic auto-opens/closes — but we let candidates
 * cancel a runaway listen with the small × control.
 */
function MicStatus({ isAiSpeaking, isListening, isProcessing, questionsReady, liveTranscript, micError, micLevel, onCancel, onRetry }: {
  isAiSpeaking: boolean; isListening: boolean; isProcessing: boolean;
  questionsReady: boolean; liveTranscript: string;
  micError: string | null;
  micLevel: number;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
  const thinBorderDark = '1px solid rgba(255,255,255,0.08)'

  // Error state takes priority over everything else
  if (micError) {
    return (
      <div style={{ ...sw, padding: '12px 14px', background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.3)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#ff7b7b' }} />
          <span style={{ fontSize: '12px', fontWeight: 400, color: '#ff7b7b' }}>Mic problem</span>
        </div>
        <p style={{ fontSize: '11px', fontWeight: 300, color: 'rgba(255,200,200,0.85)', lineHeight: 1.55 }}>
          {micError}
        </p>
        <button onClick={onRetry}
          style={{ marginTop: '4px', padding: '5px 10px', background: '#ff7b7b', color: '#000', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '11px' }}>
          Try mic again
        </button>
      </div>
    )
  }

  let label = 'Standing by'
  let color = 'rgba(255,255,255,0.5)'
  let bg = 'rgba(255,255,255,0.03)'
  let dot = 'rgba(255,255,255,0.3)'
  let dotPulse = false
  if (!questionsReady) { label = 'Preparing'; color = 'rgba(255,255,255,0.5)'; dot = '#92400e' }
  else if (isProcessing) { label = 'Processing answer'; color = '#fbbf24'; bg = 'rgba(251,191,36,0.06)'; dot = '#fbbf24'; dotPulse = true }
  else if (isListening) { label = 'Listening — speak now'; color = '#cae8a6'; bg = 'rgba(202,232,166,0.08)'; dot = '#cae8a6'; dotPulse = true }
  else if (isAiSpeaking) { label = 'AI speaking'; color = '#cae8a6'; bg = 'rgba(202,232,166,0.04)'; dot = '#cae8a6'; dotPulse = true }
  else { label = 'Mic opens automatically'; color = 'rgba(255,255,255,0.45)' }

  // When listening, the dot's size pulses with the actual voice level — concrete
  // proof the mic is alive. If the user is talking and this dot doesn't grow,
  // the mic is broken (permission denied / wrong device) and they can debug.
  const liveDotSize = isListening ? 8 + micLevel * 18 : 7
  const liveDotGlow = isListening ? `0 0 ${4 + micLevel * 16}px ${dot}` : 'none'

  return (
    <div style={{ ...sw, padding: '12px 14px', background: bg, border: thinBorderDark, display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{
            width: `${liveDotSize}px`, height: `${liveDotSize}px`, borderRadius: '50%',
            background: dot, transition: 'width 0.06s, height 0.06s, box-shadow 0.06s',
            boxShadow: liveDotGlow,
            animation: dotPulse && !isListening ? 'pulse 1s ease-in-out infinite' : undefined,
          }} />
          <span style={{ fontSize: '12px', fontWeight: 400, color, letterSpacing: '0.01em' }}>{label}</span>
        </div>
        {isListening && (
          <button onClick={onCancel} title="Stop listening"
            style={{
              fontSize: '10px', fontWeight: 300, color: 'rgba(255,255,255,0.45)',
              background: 'transparent', border: thinBorderDark, padding: '2px 8px',
              cursor: 'pointer', ...sw,
            }}>
            stop
          </button>
        )}
      </div>

      {/* Live voice level bar — concrete proof the mic is actually receiving audio */}
      {isListening && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ height: '4px', background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
            <div style={{
              height: '100%', width: `${Math.min(100, micLevel * 100)}%`,
              background: 'linear-gradient(90deg, #cae8a6, #7fb069)',
              boxShadow: micLevel > 0.03 ? '0 0 6px rgba(202,232,166,0.6)' : 'none',
              transition: 'width 0.06s',
            }} />
          </div>
          <p style={{ fontSize: '9.5px', fontWeight: 500, letterSpacing: '0.1em', textTransform: 'uppercase', color: micLevel > 0.03 ? '#cae8a6' : 'rgba(255,255,255,0.3)' }}>
            {micLevel > 0.03 ? 'Voice detected' : 'Waiting for voice'}
          </p>
        </div>
      )}

      {isListening && liveTranscript && (
        <p style={{ fontSize: '11px', fontWeight: 300, color: 'rgba(255,255,255,0.65)', fontStyle: 'italic', lineHeight: 1.55 }}>
          "{liveTranscript}"
        </p>
      )}
    </div>
  )
}

/**
 * Compact "what's the plan?" card. Expands to show every question + timing so the
 * candidate has clarity — addresses the "I didn't know what was about to happen"
 * complaint and makes premature endings impossible to confuse with bugs.
 */
function FlowInfoCard({ questions, currentQuestionIdx, perQuestionSec, totalSec, convoPhase }: {
  questions: Question[]
  currentQuestionIdx: number
  perQuestionSec: number
  totalSec: number
  convoPhase: 'intro' | 'structured'
}) {
  const [open, setOpen] = useState(false)
  const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
  const thinBorderDark = '1px solid rgba(255,255,255,0.08)'

  return (
    <div style={{ border: thinBorderDark, background: 'rgba(255,255,255,0.03)' }}>
      <button onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 14px', background: 'transparent', border: 'none', cursor: 'pointer',
          color: 'rgba(255,255,255,0.7)', ...sw, fontWeight: 400, fontSize: '11.5px',
        }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Clock style={{ width: '12px', height: '12px' }} />
          Flow · {questions.length || 0} Q · {Math.round(totalSec / 60)} min total
        </span>
        <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.4)' }}>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div style={{ padding: '0 14px 14px', borderTop: thinBorderDark }}>
          <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(255,255,255,0.5)', marginTop: '10px', lineHeight: 1.55, marginBottom: '10px' }}>
            Phase: <strong style={{ color: '#cae8a6', fontWeight: 500 }}>{convoPhase === 'intro' ? 'Intro · untimed' : 'Structured · timed'}</strong>.
            Per-question cap: <strong style={{ color: '#fff', fontWeight: 400 }}>{Math.round(perQuestionSec / 60)} min</strong>.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
            {questions.map((q, i) => {
              const isCurrent = i === currentQuestionIdx && convoPhase === 'structured'
              const isDone = i < currentQuestionIdx && convoPhase === 'structured'
              return (
                <div key={q.id || i} style={{
                  display: 'flex', alignItems: 'flex-start', gap: '8px',
                  padding: '7px 9px',
                  background: isCurrent ? 'rgba(202,232,166,0.1)' : 'transparent',
                  borderLeft: isCurrent ? '2px solid #cae8a6' : isDone ? '2px solid rgba(202,232,166,0.4)' : '2px solid rgba(255,255,255,0.1)',
                }}>
                  <span style={{ fontWeight: 500, fontSize: '10px', color: isCurrent ? '#cae8a6' : isDone ? '#cae8a6' : 'rgba(255,255,255,0.35)', minWidth: '14px' }}>
                    {isDone ? '✓' : `Q${i + 1}`}
                  </span>
                  <span style={{ fontWeight: 300, fontSize: '11px', color: isCurrent ? '#fff' : 'rgba(255,255,255,0.55)', lineHeight: 1.45, flex: 1 }}>
                    {q.text.length > 70 ? q.text.slice(0, 70) + '…' : q.text}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Code-gate. Shown when an unauthenticated candidate opens an interview URL.
 * Prompts for the 6-digit access code their recruiter shared. On success,
 * caches the code in localStorage so subsequent visits skip the prompt.
 */
function CodeGate({ interviewId, onUnlocked }: { interviewId: string; onUnlocked: (data: any) => void }) {
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }

  const submit = async () => {
    const clean = code.replace(/\D/g, '').slice(0, 6)
    if (clean.length !== 6) { setError('Enter the 6-digit code'); return }
    setSubmitting(true); setError(null)
    try {
      const res = await interviewsApi.accessByCode(interviewId, clean)
      try { localStorage.setItem(`hv_code_${interviewId}`, clean) } catch {}
      onUnlocked(res.data)
    } catch (err: any) {
      const status = err?.response?.status
      setError(status === 403 ? 'That code doesn\'t match. Double-check with your recruiter.' :
               status === 404 ? 'Interview not found.' :
               'Something went wrong — try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
      <div style={{ maxWidth: '440px', width: '100%', textAlign: 'center' }}>
        <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.4)', marginBottom: '14px' }}>
          Interview access
        </p>
        <h1 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 5vw, 3rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.1, marginBottom: '14px' }}>
          Enter your code<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.6, marginBottom: '32px' }}>
          Your recruiter shared a 6-digit code. Type it below to unlock the interview.
          You can come back to this page any time using the same code.
        </p>

        <input
          autoFocus
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={code}
          onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(null) }}
          onKeyDown={e => { if (e.key === 'Enter') submit() }}
          placeholder="000000"
          style={{
            width: '100%', maxWidth: '320px',
            padding: '18px 0', textAlign: 'center',
            fontFamily: '"SF Mono", Menlo, monospace',
            fontSize: 'clamp(28px, 5vw, 38px)', fontWeight: 400,
            letterSpacing: '0.4em',
            color: '#000', background: '#fff',
            border: 'none', borderBottom: error ? '2px solid #dc2626' : '1px solid rgba(0,0,0,0.2)',
            outline: 'none',
          }}
        />
        {error && (
          <p style={{ fontWeight: 300, fontSize: '12.5px', color: '#dc2626', marginTop: '12px' }}>{error}</p>
        )}

        <button onClick={submit} disabled={submitting || code.length !== 6}
          style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            marginTop: '28px', padding: '12px 28px', minWidth: '180px',
            background: code.length === 6 ? '#000' : 'rgba(0,0,0,0.15)',
            color: '#fff', border: 'none',
            cursor: (submitting || code.length !== 6) ? 'not-allowed' : 'pointer',
            ...sw, fontWeight: 400, fontSize: '13.5px', letterSpacing: '0.02em',
          }}>
          {submitting ? 'Unlocking…' : 'Unlock interview'}
        </button>

        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.4)', marginTop: '24px', lineHeight: 1.55 }}>
          Don't have a code? Email your recruiter — they can resend it.
        </p>
      </div>
    </div>
  )
}

function PreflightItem({ done, title, desc, action }: { done: boolean; title: string; desc: string; action?: React.ReactNode }) {
  const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
  return (
    <div style={{
      ...sw, display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px 14px',
      background: done ? 'rgba(202,232,166,0.12)' : 'rgba(0,0,0,0.02)',
      border: done ? '1px solid rgba(61,107,34,0.2)' : '1px solid rgba(0,0,0,0.08)',
    }}>
      <div style={{
        width: '22px', height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        background: done ? '#3d6b22' : 'rgba(0,0,0,0.18)',
      }}>
        {done ? <CheckCircle style={{ width: '12px', height: '12px', color: '#fff' }} /> : <span style={{ width: '5px', height: '5px', background: '#fff' }} />}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <p style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>{title}</p>
          {action}
        </div>
        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.5)', marginTop: '3px', lineHeight: 1.55 }}>{desc}</p>
      </div>
    </div>
  )
}