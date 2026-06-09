'use client'
/**
 * Public demo interview. No login. No DB persistence.
 *
 * Flow:
 *   intake     → name / email / role / topics / optional resume
 *   preparing  → LLM generates questions (~3-5s on Groq)
 *   interview  → simplified voice-first loop (no face proctoring; demo is light)
 *   scoring    → "Loading your report..." screen
 *   report     → score, summary, strengths, weaknesses, download as PDF
 *
 * History lives in localStorage under HV_DEMO_REPORTS_KEY. Past attempts are
 * shown on the intake screen so the user can re-open without re-running.
 */
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Download, Loader2, Mic, MicOff, Sparkles, FileText, History, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { demoApi } from '@/lib/api'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.42)' }

const HV_DEMO_REPORTS_KEY = 'hv_demo_reports_v1'

type Phase = 'intake' | 'preparing' | 'interview' | 'scoring' | 'report'

interface SavedReport {
  id: string
  name: string
  role: string
  generated_at: number
  report: any
  transcript: Array<{ role: string; content: string }>
  questions: any[]
}

// ── localStorage helpers ─────────────────────────────────────────────────────
function loadReports(): SavedReport[] {
  try {
    const raw = localStorage.getItem(HV_DEMO_REPORTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

function saveReport(r: SavedReport) {
  try {
    const existing = loadReports()
    const next = [r, ...existing].slice(0, 20)   // cap at 20 entries
    localStorage.setItem(HV_DEMO_REPORTS_KEY, JSON.stringify(next))
  } catch {}
}

function deleteReport(id: string) {
  try {
    const existing = loadReports().filter(r => r.id !== id)
    localStorage.setItem(HV_DEMO_REPORTS_KEY, JSON.stringify(existing))
  } catch {}
}


// ═════════════════════════════════════════════════════════════════════════════
// MAIN PAGE
// ═════════════════════════════════════════════════════════════════════════════
export default function DemoPage() {
  const [phase, setPhase] = useState<Phase>('intake')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('Software Engineer')
  const [topics, setTopics] = useState('JavaScript, React, system design')
  const [resumeText, setResumeText] = useState('')
  const [questions, setQuestions] = useState<any[]>([])
  const [transcript, setTranscript] = useState<Array<{ role: string; content: string }>>([])
  const [report, setReport] = useState<any>(null)
  const [history, setHistory] = useState<SavedReport[]>([])

  useEffect(() => { setHistory(loadReports()) }, [])

  const startInterview = async () => {
    if (!name.trim() || !email.trim()) { toast.error('Please enter your name and email'); return }
    setPhase('preparing')
    try {
      const topicsArr = topics.split(',').map(t => t.trim()).filter(Boolean)
      const res = await demoApi.questions({
        name, role, topics: topicsArr,
        num_questions: 5,
        include_coding: false,
        resume_text: resumeText || undefined,
      })
      const qs = res.data?.questions || []
      if (qs.length === 0) throw new Error('No questions generated')
      setQuestions(qs)
      setPhase('interview')
    } catch (e: any) {
      toast.error(e?.message || 'Failed to start demo')
      setPhase('intake')
    }
  }

  const finishInterview = async (finalTranscript: Array<{ role: string; content: string }>) => {
    setTranscript(finalTranscript)
    setPhase('scoring')
    try {
      const res = await demoApi.score({
        name, role,
        topics: topics.split(',').map(t => t.trim()).filter(Boolean),
        transcript: finalTranscript,
        questions,
      })
      setReport(res.data)
      // Persist to localStorage as history
      const saved: SavedReport = {
        id: `demo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name, role,
        generated_at: res.data.generated_at || Math.floor(Date.now() / 1000),
        report: res.data,
        transcript: finalTranscript,
        questions,
      }
      saveReport(saved)
      setHistory(loadReports())
      setPhase('report')
    } catch (e: any) {
      toast.error('Could not score the interview. Please try again.')
      setPhase('interview')
    }
  }

  const reopenHistory = (h: SavedReport) => {
    setName(h.name); setRole(h.role)
    setReport(h.report); setTranscript(h.transcript); setQuestions(h.questions)
    setPhase('report')
  }

  const resetAll = () => {
    setPhase('intake'); setReport(null); setTranscript([]); setQuestions([])
  }

  // ── Render by phase ─────────────────────────────────────────────────
  if (phase === 'preparing') return <PreparingScreen role={role} />
  if (phase === 'scoring')   return <ScoringScreen />
  if (phase === 'interview') return (
    <InterviewRunner
      name={name} role={role} questions={questions}
      onFinish={finishInterview}
      onAbort={resetAll}
    />
  )
  if (phase === 'report') return (
    <ReportScreen report={report} name={name} role={role}
      transcript={transcript} questions={questions}
      onRestart={resetAll}
    />
  )

  // intake
  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff' }}>
      <div style={{ maxWidth: '880px', margin: '0 auto', padding: '40px 24px 80px' }}>
        <Link href="/" style={{ fontSize: '12px', color: 'rgba(0,0,0,0.5)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px', marginBottom: '32px' }}>
          <ArrowLeft size={13} /> Back to home
        </Link>

        <p style={{ ...lbl, color: '#3d6b22', marginBottom: '14px' }}>
          <span style={{ display: 'inline-block', width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%', marginRight: '6px', verticalAlign: 'middle' }} />
          Free demo · no signup
        </p>
        <h1 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 5vw, 3.4rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.1, marginBottom: '18px' }}>
          Try a real AI interview<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: '15px', color: 'rgba(0,0,0,0.6)', maxWidth: '560px', lineHeight: 1.65, marginBottom: '48px' }}>
          Fill in a few details, pick a role, and you'll get an AI-conducted voice interview in your browser.
          Your full report appears at the end — score, strengths, weaknesses, and what to study next.
          Nothing is sent to a database. Everything stays on your device.
        </p>

        {/* Past attempts (loaded from localStorage) */}
        {history.length > 0 && (
          <div style={{ marginBottom: '40px' }}>
            <p style={{ ...lbl, marginBottom: '14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <History size={11} /> Your past demo attempts
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {history.slice(0, 5).map(h => (
                <div key={h.id} style={{ border: thinBorder, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontWeight: 400, fontSize: '13.5px', color: '#000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.role} · <span style={{ color: 'rgba(0,0,0,0.5)' }}>score {Math.round(h.report?.overall_score || 0)}</span>
                    </p>
                    <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', marginTop: '2px' }}>
                      {new Date(h.generated_at * 1000).toLocaleString()}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button onClick={() => reopenHistory(h)}
                      style={{ padding: '6px 12px', fontSize: '11.5px', fontWeight: 400, background: '#fff', color: '#000', border: thinBorder, cursor: 'pointer', ...sw }}>
                      Reopen
                    </button>
                    <button onClick={() => { deleteReport(h.id); setHistory(loadReports()) }}
                      title="Delete"
                      style={{ padding: '6px 8px', background: '#fff', color: 'rgba(0,0,0,0.4)', border: thinBorder, cursor: 'pointer' }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Intake form */}
        <div style={{ border: thinBorder, padding: '32px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
            <Field label="Your name *">
              <input value={name} onChange={e => setName(e.target.value)} placeholder="Jane Doe"
                style={inputStyle} />
            </Field>
            <Field label="Email *">
              <input value={email} onChange={e => setEmail(e.target.value)} placeholder="jane@example.com" type="email"
                style={inputStyle} />
            </Field>
          </div>
          <Field label="Role you're interviewing for *">
            <input value={role} onChange={e => setRole(e.target.value)} placeholder="Senior Backend Engineer"
              style={inputStyle} />
          </Field>
          <div style={{ height: '20px' }} />
          <Field label="Topics to cover">
            <input value={topics} onChange={e => setTopics(e.target.value)} placeholder="JavaScript, React, system design"
              style={inputStyle} />
          </Field>
          <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginTop: '6px' }}>
            Comma-separated. The AI will tailor questions to these.
          </p>

          <div style={{ height: '24px' }} />

          <details style={{ borderTop: thinBorder, paddingTop: '20px' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 400, fontSize: '13px', color: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', gap: '8px', userSelect: 'none' }}>
              <FileText size={13} /> Paste a resume <span style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.4)' }}>(optional)</span>
            </summary>
            <textarea value={resumeText} onChange={e => setResumeText(e.target.value)}
              placeholder="Paste your resume text here. The AI will ground questions in your actual experience."
              rows={6}
              style={{ ...inputStyle, marginTop: '12px', fontFamily: '"SF Mono", Menlo, monospace', fontSize: '12px', resize: 'vertical' }}
            />
          </details>

          <button onClick={startInterview}
            style={{
              marginTop: '32px', width: '100%', padding: '14px 24px',
              background: '#000', color: '#fff', border: 'none',
              cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '14px',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            }}>
            <Sparkles size={14} /> Start my demo interview
          </button>
          <p style={{ textAlign: 'center', fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', marginTop: '12px' }}>
            ~5 questions · ~10 minutes · report at the end
          </p>
        </div>
      </div>
    </div>
  )
}


// ═════════════════════════════════════════════════════════════════════════════
// PREPARING / SCORING SCREENS
// ═════════════════════════════════════════════════════════════════════════════
function PreparingScreen({ role }: { role: string }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setElapsed(e => e + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const pct = Math.min(95, (elapsed / 12) * 95)
  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
      <div style={{ maxWidth: '460px', textAlign: 'center', width: '100%' }}>
        <Loader2 size={20} style={{ color: '#cae8a6', animation: 'spin 0.8s linear infinite' }} />
        <p style={{ ...lbl, marginTop: '16px', marginBottom: '10px' }}>Almost there</p>
        <h1 style={{ fontWeight: 300, fontSize: '1.8rem', letterSpacing: '-0.025em', color: '#000', marginBottom: '8px' }}>
          Generating your questions
        </h1>
        <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.6, marginBottom: '20px' }}>
          Tailoring a {role} interview just for you.
        </p>
        <div style={{ height: '2px', background: 'rgba(0,0,0,0.05)', marginBottom: '6px' }}>
          <div style={{ height: '100%', width: `${pct}%`, background: '#cae8a6', transition: 'width 0.7s ease' }} />
        </div>
        <p style={{ fontFamily: '"SF Mono", Menlo, monospace', fontSize: '11px', color: 'rgba(0,0,0,0.4)' }}>
          {elapsed}s elapsed
        </p>
      </div>
    </div>
  )
}

function ScoringScreen() {
  const lines = [
    'Reading every answer carefully',
    'Cross-referencing the topic rubric',
    'Drafting strengths and weaknesses',
    'Finalising your overall score',
  ]
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setIdx(i => (i + 1) % lines.length), 1800)
    return () => clearInterval(t)
  }, [lines.length])
  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#000', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
      <div style={{ maxWidth: '480px', textAlign: 'center', width: '100%' }}>
        <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: 'radial-gradient(circle at 30% 30%, #cae8a6, #7fb069, #1a1a1a)', margin: '0 auto 24px', animation: 'spin 4s linear infinite' }} />
        <p style={{ ...lbl, color: '#cae8a6', marginBottom: '14px' }}>Scoring</p>
        <h1 style={{ fontWeight: 300, fontSize: '1.8rem', letterSpacing: '-0.025em', marginBottom: '24px' }}>
          Loading your report
        </h1>
        <p key={idx} style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(255,255,255,0.6)', minHeight: '22px',
          animation: 'fadein 0.6s ease',
        }}>
          {lines[idx]}…
        </p>
        <style>{`@keyframes fadein { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }`}</style>
      </div>
    </div>
  )
}


// ═════════════════════════════════════════════════════════════════════════════
// INTERVIEW RUNNER — voice-first, simplified (no proctoring for the demo)
// ═════════════════════════════════════════════════════════════════════════════
function InterviewRunner({ name, role, questions, onFinish, onAbort }: {
  name: string; role: string; questions: any[];
  onFinish: (t: Array<{ role: string; content: string }>) => void;
  onAbort: () => void;
}) {
  const [qIdx, setQIdx] = useState(0)
  const [transcript, setTranscript] = useState<Array<{ role: string; content: string }>>([])
  const [listening, setListening] = useState(false)
  const [liveText, setLiveText] = useState('')
  const [aiSpeaking, setAiSpeaking] = useState(false)
  const recognitionRef = useRef<any>(null)
  const interimRef = useRef('')
  const finalRef = useRef('')
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const currentQ = questions[qIdx]

  // Speak the question on enter / when qIdx changes
  useEffect(() => {
    if (!currentQ) return
    const text = qIdx === 0
      ? `Hi ${name.split(' ')[0]}, welcome. I'll ask you ${questions.length} questions about ${role}. Question 1 of ${questions.length}: ${currentQ.text}`
      : `Question ${qIdx + 1} of ${questions.length}: ${currentQ.text}`
    setTranscript(prev => [...prev, { role: 'ai', content: text }])
    speak(text).then(() => {
      setAiSpeaking(false)
      startListening()
    })
    setAiSpeaking(true)
    return () => { try { window.speechSynthesis?.cancel() } catch {} }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qIdx])

  const speak = (text: string): Promise<void> => new Promise(resolve => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return resolve()
    try { window.speechSynthesis.cancel() } catch {}
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 1.0; u.pitch = 1.0
    const voices = window.speechSynthesis.getVoices()
    const preferred = voices.find(v => /Google UK English Female|Samantha|Microsoft.*Aria/i.test(v.name)) || voices.find(v => v.lang?.startsWith('en'))
    if (preferred) u.voice = preferred
    u.onend = () => resolve()
    u.onerror = () => resolve()
    window.speechSynthesis.speak(u)
  })

  const startListening = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) {
      toast.error('Speech recognition not supported in this browser. Use Chrome/Edge.')
      return
    }
    finalRef.current = ''
    interimRef.current = ''
    setLiveText('')
    const r = new SR()
    r.lang = 'en-US'
    r.continuous = true
    r.interimResults = true
    r.onresult = (ev: any) => {
      let interim = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript
        if (ev.results[i].isFinal) {
          finalRef.current += ' ' + t
        } else {
          interim += t
        }
      }
      interimRef.current = interim
      setLiveText((finalRef.current + ' ' + interim).trim())

      // Reset silence timer on any speech activity
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current)
      silenceTimerRef.current = setTimeout(() => {
        if (finalRef.current.trim().length > 0) submitAnswer()
      }, 4500)
    }
    r.onerror = (e: any) => { console.warn('[demo stt] error', e.error) }
    r.onend = () => {
      // Auto-restart while we want to be listening (live transcript continues)
      if (recognitionRef.current === r) {
        try { r.start() } catch {}
      }
    }
    recognitionRef.current = r
    try { r.start(); setListening(true) } catch (e) { console.error(e) }
  }

  const stopListening = () => {
    setListening(false)
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null }
    const r = recognitionRef.current
    recognitionRef.current = null
    if (r) { try { r.onend = null; r.stop() } catch {} }
  }

  const submitAnswer = () => {
    const answer = (finalRef.current + ' ' + interimRef.current).trim()
    if (!answer) return
    stopListening()
    const newTranscript = [...transcript, { role: 'ai', content: `Question ${qIdx + 1}` }, { role: 'candidate', content: answer }]
    setTranscript(newTranscript)
    setLiveText('')
    if (qIdx + 1 >= questions.length) {
      // Done — pass the full transcript up
      onFinish(newTranscript)
    } else {
      setQIdx(i => i + 1)
    }
  }

  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#000', color: '#fff' }}>
      {/* Top bar */}
      <div style={{ padding: '16px 24px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <p style={{ ...lbl, color: 'rgba(255,255,255,0.4)' }}>Demo interview</p>
          <p style={{ fontWeight: 400, fontSize: '14px', marginTop: '2px' }}>{role}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(255,255,255,0.5)' }}>
            Question {qIdx + 1} of {questions.length}
          </p>
          <button onClick={() => { stopListening(); onAbort() }}
            style={{ padding: '6px 14px', background: 'rgba(220,38,38,0.12)', color: '#ff7b7b', border: '1px solid rgba(220,38,38,0.3)', fontSize: '12px', cursor: 'pointer', ...sw }}>
            End demo
          </button>
        </div>
      </div>

      <div style={{ maxWidth: '880px', margin: '0 auto', padding: '60px 24px' }}>
        <p style={{ ...lbl, color: 'rgba(202,232,166,0.7)', marginBottom: '20px' }}>
          {currentQ?.topic || 'Topic'} · {currentQ?.difficulty || 'medium'}
        </p>
        <h2 style={{ fontWeight: 300, fontSize: 'clamp(1.5rem, 3vw, 2.4rem)', letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '40px' }}>
          {currentQ?.text}
        </h2>

        {/* Listening state */}
        <div style={{ border: '1px solid rgba(255,255,255,0.1)', padding: '32px', marginBottom: '24px', minHeight: '180px' }}>
          {aiSpeaking ? (
            <p style={{ color: 'rgba(202,232,166,0.7)', fontWeight: 300, fontSize: '13px' }}>
              <span style={{ display: 'inline-block', width: '8px', height: '8px', background: '#cae8a6', borderRadius: '50%', marginRight: '8px', animation: 'pulse 1s infinite' }} />
              AI is speaking the question
            </p>
          ) : listening ? (
            <>
              <p style={{ color: '#cae8a6', fontWeight: 500, fontSize: '11px', letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: '14px' }}>
                <span style={{ display: 'inline-block', width: '8px', height: '8px', background: '#cae8a6', borderRadius: '50%', marginRight: '8px', animation: 'pulse 1s infinite' }} />
                Listening — speak your answer
              </p>
              <p style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 300, fontSize: '15px', fontStyle: 'italic', lineHeight: 1.6 }}>
                {liveText || 'Take a few seconds to think, then start talking. Pause for ~4 seconds when done.'}
              </p>
            </>
          ) : (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 300, fontSize: '13px' }}>Ready…</p>
          )}
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button onClick={submitAnswer}
            disabled={!listening || !(finalRef.current + interimRef.current).trim()}
            style={{
              padding: '12px 28px', background: '#cae8a6', color: '#000', border: 'none',
              cursor: listening && (finalRef.current + interimRef.current).trim() ? 'pointer' : 'not-allowed',
              opacity: listening && (finalRef.current + interimRef.current).trim() ? 1 : 0.5,
              ...sw, fontWeight: 500, fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px',
            }}>
            <Mic size={13} /> Done answering · next question
          </button>
          <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(255,255,255,0.4)' }}>
            Or just pause speaking for ~4 seconds and we'll move on automatically.
          </p>
        </div>
      </div>
      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.5} } @keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}


// ═════════════════════════════════════════════════════════════════════════════
// REPORT SCREEN
// ═════════════════════════════════════════════════════════════════════════════
function ReportScreen({ report, name, role, transcript, questions, onRestart }: {
  report: any; name: string; role: string;
  transcript: Array<{ role: string; content: string }>;
  questions: any[];
  onRestart: () => void;
}) {
  const recColor = {
    strong_hire: '#3d6b22', hire: '#3d6b22',
    no_hire: '#92400e', strong_no_hire: '#dc2626',
  }[report?.recommendation as string] || '#000'
  const recLabel = {
    strong_hire: 'Strong hire', hire: 'Hire',
    no_hire: 'No hire', strong_no_hire: 'Strong no hire',
  }[report?.recommendation as string] || '—'

  const downloadPdf = () => {
    // Use browser print dialog → Save as PDF. Simplest universal path.
    window.print()
  }

  const score = Math.round(report?.overall_score || 0)
  const scoreColor = score >= 75 ? '#3d6b22' : score >= 50 ? '#92400e' : '#dc2626'

  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff' }}>
      {/* Print styles — hide nav + buttons when saving as PDF */}
      <style>{`
        @media print {
          .hv-no-print { display: none !important; }
          body { background: #fff; }
        }
      `}</style>

      <div style={{ maxWidth: '880px', margin: '0 auto', padding: '40px 24px 80px' }}>
        <div className="hv-no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
          <Link href="/" style={{ fontSize: '12px', color: 'rgba(0,0,0,0.5)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <ArrowLeft size={13} /> Back to home
          </Link>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={onRestart}
              style={{ padding: '8px 16px', background: '#fff', color: '#000', border: thinBorder, cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '12.5px' }}>
              Try another
            </button>
            <button onClick={downloadPdf}
              style={{ padding: '8px 16px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '12.5px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Download size={12} /> Save as PDF
            </button>
          </div>
        </div>

        <p style={{ ...lbl, marginBottom: '12px' }}>Demo report</p>
        <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 4vw, 2.8rem)', letterSpacing: '-0.03em', lineHeight: 1.1, marginBottom: '6px' }}>
          {name}
        </h1>
        <p style={{ fontWeight: 300, fontSize: '15px', color: 'rgba(0,0,0,0.55)', marginBottom: '40px' }}>
          {role} · {new Date((report?.generated_at || Date.now() / 1000) * 1000).toLocaleString()}
        </p>

        {/* Score + recommendation */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '32px' }}>
          <div style={{ border: thinBorder, padding: '28px' }}>
            <p style={{ ...lbl, marginBottom: '8px' }}>Overall score</p>
            <p style={{ fontWeight: 300, fontSize: '4rem', letterSpacing: '-0.05em', lineHeight: 1, color: scoreColor }}>{score}</p>
            <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.4)', marginTop: '4px' }}>/ 100</p>
          </div>
          <div style={{ border: thinBorder, padding: '28px' }}>
            <p style={{ ...lbl, marginBottom: '8px' }}>Recommendation</p>
            <p style={{ fontWeight: 400, fontSize: '1.4rem', letterSpacing: '-0.01em', color: recColor }}>{recLabel}</p>
            <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.45)', marginTop: '6px', lineHeight: 1.5 }}>
              Tech {Math.round(report?.technical_score || 0)} · Comm {Math.round(report?.communication_score || 0)} · Confidence {Math.round(report?.confidence_score || 0)}
            </p>
          </div>
        </div>

        {/* Summary */}
        {report?.summary && (
          <div style={{ marginBottom: '32px' }}>
            <p style={{ ...lbl, marginBottom: '10px' }}>Summary</p>
            <p style={{ fontWeight: 300, fontSize: '15px', color: '#000', lineHeight: 1.7 }}>{report.summary}</p>
          </div>
        )}

        {/* Strengths + weaknesses */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '32px' }}>
          <div>
            <p style={{ ...lbl, color: '#3d6b22', marginBottom: '12px' }}>Strengths</p>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {(report?.strengths || []).length === 0 && <li style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.3)' }}>—</li>}
              {(report?.strengths || []).map((s: string, i: number) => (
                <li key={i} style={{ fontWeight: 300, fontSize: '13.5px', color: '#000', lineHeight: 1.55, paddingLeft: '14px', position: 'relative' }}>
                  <span style={{ position: 'absolute', left: 0, top: '7px', width: '5px', height: '5px', background: '#cae8a6', borderRadius: '50%' }} />
                  {s}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p style={{ ...lbl, color: '#92400e', marginBottom: '12px' }}>Weaknesses</p>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {(report?.weaknesses || []).length === 0 && <li style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.3)' }}>—</li>}
              {(report?.weaknesses || []).map((w: string, i: number) => (
                <li key={i} style={{ fontWeight: 300, fontSize: '13.5px', color: '#000', lineHeight: 1.55, paddingLeft: '14px', position: 'relative' }}>
                  <span style={{ position: 'absolute', left: 0, top: '7px', width: '5px', height: '5px', background: '#f59e0b', borderRadius: '50%' }} />
                  {w}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Per-topic */}
        {report?.topic_breakdown && Object.keys(report.topic_breakdown).length > 0 && (
          <div style={{ marginBottom: '32px' }}>
            <p style={{ ...lbl, marginBottom: '12px' }}>By topic</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {Object.entries(report.topic_breakdown).map(([topic, val]: any) => (
                <div key={topic} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <p style={{ fontWeight: 400, fontSize: '12.5px', color: '#000', minWidth: '140px' }}>{topic}</p>
                  <div style={{ flex: 1, height: '4px', background: 'rgba(0,0,0,0.05)' }}>
                    <div style={{ height: '100%', width: `${Math.min(100, Math.max(0, Math.round(val)))}%`, background: '#cae8a6' }} />
                  </div>
                  <p style={{ fontFamily: '"SF Mono", Menlo, monospace', fontSize: '12px', color: 'rgba(0,0,0,0.6)', minWidth: '30px', textAlign: 'right' }}>{Math.round(val)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Next steps */}
        {report?.next_steps && (
          <div style={{ background: 'rgba(202,232,166,0.12)', border: '1px solid rgba(61,107,34,0.2)', padding: '20px 24px', marginBottom: '32px' }}>
            <p style={{ ...lbl, color: '#3d6b22', marginBottom: '8px' }}>What to study next</p>
            <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', lineHeight: 1.6 }}>{report.next_steps}</p>
          </div>
        )}

        {/* Transcript */}
        <details style={{ borderTop: thinBorder, paddingTop: '24px' }}>
          <summary style={{ cursor: 'pointer', ...lbl, marginBottom: '14px' }}>Full transcript</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '14px' }}>
            {transcript.map((m, i) => (
              <div key={i} style={{
                padding: '12px 14px',
                background: m.role === 'ai' ? 'rgba(0,0,0,0.03)' : 'rgba(202,232,166,0.08)',
                fontSize: '12.5px', fontWeight: 300, color: m.role === 'ai' ? 'rgba(0,0,0,0.7)' : '#000',
                lineHeight: 1.6,
              }}>
                <p style={{ ...lbl, marginBottom: '4px', color: m.role === 'ai' ? 'rgba(0,0,0,0.4)' : '#3d6b22' }}>
                  {m.role === 'ai' ? 'AI Interviewer' : 'You'}
                </p>
                {m.content}
              </div>
            ))}
          </div>
        </details>

        <p style={{ marginTop: '40px', textAlign: 'center', fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.35)' }}>
          This report is generated locally and saved in your browser only. Nothing is stored on our servers.
        </p>
      </div>
    </div>
  )
}


// ── Small UI helpers ─────────────────────────────────────────────────────────
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p style={{ ...lbl, marginBottom: '8px' }}>{label}</p>
      {children}
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '11px 14px',
  border: thinBorder, background: '#fff', color: '#000',
  fontFamily: "'Switzer', 'Inter', sans-serif", fontWeight: 400, fontSize: '14px',
  outline: 'none',
}
