'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import toast from 'react-hot-toast'
import { jobsApi } from '@/lib/api'
import {
  Plus, X, ChevronLeft, ChevronRight, Loader2, Check,
  Briefcase, SlidersHorizontal, Tags, ShieldCheck, ListChecks,
} from 'lucide-react'
import Link from 'next/link'

const TOPIC_SUGGESTIONS = [
  'Python', 'JavaScript', 'TypeScript', 'React', 'Node.js', 'System Design',
  'Data Structures', 'Algorithms', 'SQL', 'AWS', 'Docker', 'Machine Learning',
  'REST APIs', 'GraphQL', 'Microservices', 'Git', 'Linux', 'Security',
  'Testing', 'CI/CD', 'Java', 'Go', 'Rust', 'C++',
]

const schema = z.object({
  title: z.string().min(2, 'Job title required'),
  description: z.string().optional(),
  department: z.string().optional(),
  difficulty_level: z.enum(['easy', 'medium', 'hard', 'expert']),
  duration_minutes: z.number().min(15).max(180),
  num_questions: z.number().min(3).max(20),
  include_coding: z.boolean(),
  use_resume_questions: z.boolean(),
  coding_languages: z.array(z.string()),
  interview_topics: z.array(z.string()).min(1, 'Add at least one topic'),
  custom_questions: z.array(z.string()),
  integrity_threshold: z.number().min(0).max(100),
  enable_auto_terminate: z.boolean(),
  face_check_interval_sec: z.number().min(10).max(300),
  per_question_seconds: z.number().min(30).max(900),
  idle_nudge_seconds: z.number().min(20).max(300),
  idle_skip_seconds: z.number().min(60).max(900),
  ai_avatar_style: z.enum(['orb', 'none', 'face_male', 'face_female']),
  enable_phone_detection: z.boolean(),
  is_publicly_listed: z.boolean(),
  interview_mode: z.enum(['ai_interactive', 'predefined']),
  enable_resume_brain: z.boolean(),
})

type FormData = z.infer<typeof schema>

const STEPS = [
  { id: 'role',      label: 'Role',      icon: Briefcase,         hint: 'Tell us who you are hiring. The job description helps the AI ask sharper, more relevant questions.' },
  { id: 'format',    label: 'Format',    icon: SlidersHorizontal, hint: 'Set difficulty, length and how many questions. The AI ramps difficulty progressively.' },
  { id: 'topics',    label: 'Topics',    icon: Tags,              hint: 'Pick the skills to probe. Each topic becomes a cluster of generated questions, with optional live coding.' },
  { id: 'integrity', label: 'Integrity', icon: ShieldCheck,       hint: 'Proctoring rules. Tab switches, a missing face, or a mismatch deduct from the integrity score.' },
  { id: 'review',    label: 'Review',    icon: ListChecks,        hint: 'Add any must-ask questions verbatim, then review and launch.' },
] as const

const STEP_FIELDS: Record<number, (keyof FormData)[]> = {
  0: ['title'], 1: ['difficulty_level', 'duration_minutes', 'num_questions'],
  2: ['interview_topics'], 3: ['integrity_threshold', 'face_check_interval_sec'], 4: [],
}

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }
const inputStyle: React.CSSProperties = {
  width: '100%', border: 'none', borderBottom: '1px solid rgba(0,0,0,0.14)',
  padding: '9px 0', fontSize: '13.5px', fontWeight: 300, background: 'transparent',
  outline: 'none', color: '#000', fontFamily: "'Switzer', 'Inter', sans-serif",
}

export default function NewJobPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [step, setStep] = useState(0)
  const [topicInput, setTopicInput] = useState('')
  const [customQInput, setCustomQInput] = useState('')

  const { register, handleSubmit, watch, setValue, trigger, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      difficulty_level: 'medium', duration_minutes: 45, num_questions: 8,
      include_coding: true, use_resume_questions: true,
      coding_languages: ['python', 'javascript'], interview_topics: [],
      custom_questions: [], integrity_threshold: 50,
      enable_auto_terminate: true, face_check_interval_sec: 60,
      per_question_seconds: 300, idle_nudge_seconds: 90, idle_skip_seconds: 300,
      ai_avatar_style: 'orb', enable_phone_detection: false,
      is_publicly_listed: true,
      interview_mode: 'ai_interactive', enable_resume_brain: true,
    },
  })

  const title         = watch('title')
  const department    = watch('department')
  const difficulty    = watch('difficulty_level')
  const duration      = watch('duration_minutes')
  const numQuestions  = watch('num_questions')
  const topics        = watch('interview_topics')
  const customQs      = watch('custom_questions')
  const includeCoding = watch('include_coding')
  const codingLangs   = watch('coding_languages')
  const integrityTh   = watch('integrity_threshold')
  const autoTerminate = watch('enable_auto_terminate')
  const faceInterval  = watch('face_check_interval_sec')
  const perQSeconds   = watch('per_question_seconds')
  const idleNudgeSec  = watch('idle_nudge_seconds')
  const idleSkipSec   = watch('idle_skip_seconds')
  const avatarStyle   = watch('ai_avatar_style')
  const phoneDetect   = watch('enable_phone_detection')
  const publicListed  = watch('is_publicly_listed')
  const interviewMode = watch('interview_mode')
  const resumeBrain   = watch('enable_resume_brain')

  const addTopic = (t: string) => {
    if (t && !topics.includes(t)) setValue('interview_topics', [...topics, t], { shouldValidate: true })
    setTopicInput('')
  }
  const removeTopic = (t: string) => setValue('interview_topics', topics.filter(x => x !== t), { shouldValidate: true })
  const addCustomQ = () => {
    if (customQInput.trim()) { setValue('custom_questions', [...customQs, customQInput.trim()]); setCustomQInput('') }
  }
  const removeCustomQ = (i: number) => setValue('custom_questions', customQs.filter((_, idx) => idx !== i))
  const toggleLang = (lang: string) => codingLangs.includes(lang)
    ? setValue('coding_languages', codingLangs.filter(l => l !== lang))
    : setValue('coding_languages', [...codingLangs, lang])

  const goNext = async () => {
    const fields = STEP_FIELDS[step]
    const ok = !fields.length || await trigger(fields as any)
    if (!ok) { toast.error('Please complete the highlighted fields'); return }
    setStep(s => Math.min(s + 1, STEPS.length - 1))
  }
  const goBack = () => setStep(s => Math.max(s - 1, 0))

  const goToStep = async (target: number) => {
    if (target <= step) { setStep(target); return }
    for (let i = step; i < target; i++) {
      const fields = STEP_FIELDS[i]
      if (fields.length && !(await trigger(fields as any))) {
        setStep(i); toast.error('Please complete the highlighted fields'); return
      }
    }
    setStep(target)
  }

  const onSubmit = async (data: any) => {
    setLoading(true)
    try {
      const res = await jobsApi.create(data)
      toast.success('Job created')
      router.push(`/recruiter/jobs/${res.data.id}/interview`)
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to create job')
    } finally {
      setLoading(false)
    }
  }

  const progress = Math.round(((step + 1) / STEPS.length) * 100)

  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff', padding: '40px 48px' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
        <Link href="/recruiter/jobs"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', border: thinBorder, color: 'rgba(0,0,0,0.4)', textDecoration: 'none', transition: 'all 0.15s' }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = '#000'; e.currentTarget.style.color = '#000' }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.08)'; e.currentTarget.style.color = 'rgba(0,0,0,0.4)' }}>
          <ChevronLeft style={{ width: '15px', height: '15px' }} />
        </Link>
        <div>
          <p style={{ ...lbl, marginBottom: '6px' }}>Assessment wizard</p>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.6rem, 3vw, 2.4rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1 }}>
            Create job position
          </h1>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr 240px', gap: '32px', maxWidth: '1180px' }}>

        {/* Step nav */}
        <aside>
          <div style={{ position: 'sticky', top: '40px' }}>
            {STEPS.map((s, i) => {
              const done = i < step
              const active = i === step
              return (
                <button key={s.id} type="button" onClick={() => goToStep(i)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '12px',
                    padding: '12px 14px', width: '100%', border: 'none', borderBottom: thinBorder,
                    background: active ? '#000' : 'transparent', cursor: 'pointer', textAlign: 'left',
                    transition: 'background 0.15s', fontFamily: "'Switzer', 'Inter', sans-serif",
                  }}>
                  <span style={{
                    fontWeight: 300, fontSize: '1rem', letterSpacing: '-0.03em', lineHeight: 1,
                    color: active ? '#cae8a6' : done ? '#3d6b22' : 'rgba(0,0,0,0.2)',
                    width: '26px', flexShrink: 0,
                  }}>
                    {done ? '✓' : `0${i + 1}`}
                  </span>
                  <span style={{
                    fontWeight: active ? 400 : 300, fontSize: '13px',
                    color: active ? '#fff' : done ? '#000' : 'rgba(0,0,0,0.4)',
                  }}>{s.label}</span>
                </button>
              )
            })}
          </div>
        </aside>

        {/* Form panel */}
        <main>
          <form onSubmit={handleSubmit(onSubmit)} style={{ border: thinBorder }}>
            {/* Progress */}
            <div style={{ height: '2px', background: 'rgba(0,0,0,0.06)' }}>
              <div style={{ height: '100%', background: '#000', width: `${progress}%`, transition: 'width 0.3s ease' }} />
            </div>

            <div style={{ padding: '32px', minHeight: '420px' }}>

              {/* STEP 0 — Role */}
              {step === 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <StepHeader title="Job details" subtitle="The basics of the role you're hiring for" />
                  <Field label="Job title *" error={errors.title?.message}>
                    <input {...register('title')} style={inputStyle} placeholder="Senior Backend Engineer" />
                  </Field>
                  <Field label="Department">
                    <input {...register('department')} style={inputStyle} placeholder="Engineering" />
                  </Field>
                  <Field label="Job description">
                    <textarea {...register('description')}
                      style={{ ...inputStyle, height: '110px', resize: 'none', borderBottom: '1px solid rgba(0,0,0,0.14)' }}
                      placeholder="Describe the role, responsibilities, tech stack…" />
                  </Field>

                  {/* Public listing toggle */}
                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '10px' }}>Where candidates come from</p>
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.65, marginBottom: '14px' }}>
                      Smooth flow: list the job publicly at <code style={{ background: 'rgba(0,0,0,0.04)', padding: '1px 6px', fontSize: '11px' }}>/jobs</code> — anyone can find and apply directly.
                      Bulk flow: invite a fixed list of candidates from the interviews page.
                    </p>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input {...register('is_publicly_listed')} type="checkbox" style={{ width: '14px', height: '14px', accentColor: '#000' }} />
                      <span style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.7)' }}>
                        List on the public job board (anyone can apply)
                      </span>
                    </label>
                    <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.45)', marginTop: '8px', paddingLeft: '22px', lineHeight: 1.55 }}>
                      You can also bulk-import a private candidate list later — the two modes work together.
                    </p>
                  </div>
                </div>
              )}

              {/* STEP 1 — Format */}
              {step === 1 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <StepHeader title="Interview configuration" subtitle="How long, how hard, how structured" />

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                    <Field label="Difficulty">
                      <select {...register('difficulty_level')} style={{ ...inputStyle, cursor: 'pointer' }}>
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard</option>
                        <option value="expert">Expert</option>
                      </select>
                    </Field>
                    <Field label="Number of questions">
                      <input {...register('num_questions', { valueAsNumber: true })} type="number" style={inputStyle} min={3} max={20} />
                    </Field>
                  </div>

                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '10px' }}>Timing</p>
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.6, marginBottom: '16px' }}>
                      <strong style={{ fontWeight: 400, color: '#000' }}>Total time</strong> is the hard ceiling for the whole interview. <strong style={{ fontWeight: 400, color: '#000' }}>Per-question time</strong> caps each individual question — once it runs out the AI nudges the candidate to wrap up and moves to the next.
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                      <Field label={`Total time · ${duration} minutes`}>
                        <input {...register('duration_minutes', { valueAsNumber: true })} type="range" min={15} max={180} step={5}
                          style={{ width: '100%', accentColor: '#000' }} />
                        <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', marginTop: '6px' }}>
                          15 – 180 min · default 45
                        </p>
                      </Field>
                      <Field label={`Per question · ${Math.round(perQSeconds / 60 * 10) / 10} minutes`}>
                        <input {...register('per_question_seconds', { valueAsNumber: true })} type="range" min={30} max={900} step={30}
                          style={{ width: '100%', accentColor: '#000' }} />
                        <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', marginTop: '6px' }}>
                          30 sec – 15 min · default 3 min
                        </p>
                      </Field>
                    </div>
                  </div>

                  {/* ── Interview mode ─────────────────────────────────────── */}
                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '10px' }}>Interview mode</p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      {([
                        {
                          value: 'ai_interactive',
                          title: 'Interactive AI interview',
                          badge: 'Recommended',
                          desc: 'The AI holds a natural conversation — it asks the generated questions, probes answers with follow-ups, and (with the resume brain on) digs into the candidate\'s actual projects and impact claims.',
                        },
                        {
                          value: 'predefined',
                          title: 'Pre-defined questions only',
                          badge: null,
                          desc: 'The AI asks exactly your custom questions, in order, with the wording preserved. No generated questions, no improvised follow-ups. Add your questions in the Review step.',
                        },
                      ] as const).map(m => {
                        const active = interviewMode === m.value
                        return (
                          <button key={m.value} type="button" onClick={() => setValue('interview_mode', m.value)}
                            style={{
                              textAlign: 'left', padding: '16px', cursor: 'pointer',
                              background: active ? 'rgba(202,232,166,0.12)' : '#fff',
                              border: active ? '1px solid rgba(61,107,34,0.45)' : thinBorder,
                              fontFamily: "'Switzer', 'Inter', sans-serif",
                            }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                              <span style={{ width: '12px', height: '12px', borderRadius: '50%', border: active ? '4px solid #3d6b22' : '1px solid rgba(0,0,0,0.25)', flexShrink: 0 }} />
                              <span style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>{m.title}</span>
                              {m.badge && <span style={{ fontSize: '9px', fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 7px', background: '#cae8a6', color: '#1f3d0f' }}>{m.badge}</span>}
                            </div>
                            <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.6 }}>{m.desc}</p>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* ── Resume brain ───────────────────────────────────────── */}
                  <div style={{
                    borderTop: thinBorder, paddingTop: '20px',
                    opacity: interviewMode === 'predefined' ? 0.55 : 1,
                  }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', cursor: 'pointer' }}>
                      <input {...register('enable_resume_brain')} type="checkbox"
                        style={{ width: '15px', height: '15px', accentColor: '#3d6b22', marginTop: '2px' }} />
                      <span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 400, fontSize: '13.5px', color: '#000' }}>Resume brain</span>
                          <span style={{ fontSize: '9px', fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 7px', background: 'rgba(202,232,166,0.35)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.2)' }}>
                            Resume intelligence
                          </span>
                        </span>
                        <span style={{ display: 'block', fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.65, marginTop: '4px', maxWidth: '560px' }}>
                          Before the interview starts, the AI is loaded with the candidate's parsed resume — their roles,
                          projects, tech stack and claimed impact — in a temporary session-only memory. It then asks
                          questions grounded in their actual work ("At Razorpay you cut p99 latency 40% — how?").
                          {interviewMode === 'predefined' && ' In pre-defined mode this only informs acknowledgements; your questions stay untouched.'}
                        </span>
                      </span>
                    </label>
                  </div>

                  <div style={{ borderTop: thinBorder, paddingTop: '20px', display: 'flex', gap: '28px', flexWrap: 'wrap' }}>
                    {[
                      { field: 'include_coding',       label: 'Include coding challenges' },
                      { field: 'use_resume_questions', label: 'Resume-based questions' },
                    ].map(({ field, label }) => (
                      <label key={field} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                        <input {...register(field as any)} type="checkbox" style={{ width: '14px', height: '14px', accentColor: '#000' }} />
                        <span style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.7)' }}>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* STEP 2 — Topics */}
              {step === 2 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <StepHeader title="Interview topics" subtitle="AI will generate questions around these areas" />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {TOPIC_SUGGESTIONS.map(t => (
                      <button key={t} type="button" onClick={() => addTopic(t)} disabled={topics.includes(t)}
                        style={{
                          padding: '5px 11px', border: thinBorder, cursor: 'pointer',
                          fontSize: '11.5px', fontWeight: 300,
                          background: topics.includes(t) ? '#000' : '#fff',
                          color: topics.includes(t) ? '#cae8a6' : 'rgba(0,0,0,0.55)',
                          fontFamily: "'Switzer', 'Inter', sans-serif",
                        }}>
                        {topics.includes(t) ? `✓ ${t}` : `+ ${t}`}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input value={topicInput} onChange={e => setTopicInput(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addTopic(topicInput))}
                      style={{ ...inputStyle, flex: 1 }} placeholder="Add a custom topic…" />
                    <button type="button" onClick={() => addTopic(topicInput)}
                      style={{ padding: '7px 12px', border: thinBorder, background: '#fff', cursor: 'pointer', ...sw }}>
                      <Plus style={{ width: '13px', height: '13px' }} />
                    </button>
                  </div>
                  {topics.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {topics.map(t => (
                        <span key={t} style={{
                          display: 'inline-flex', alignItems: 'center', gap: '6px',
                          padding: '4px 10px', background: 'rgba(202,232,166,0.2)',
                          border: '1px solid rgba(61,107,34,0.2)',
                          fontSize: '11.5px', fontWeight: 300, color: '#3d6b22',
                        }}>
                          {t}
                          <button type="button" onClick={() => removeTopic(t)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#3d6b22', display: 'flex', padding: 0 }}>
                            <X style={{ width: '11px', height: '11px' }} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {errors.interview_topics && (
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: '#dc2626' }}>{errors.interview_topics.message as string}</p>
                  )}
                  {includeCoding && (
                    <div style={{ paddingTop: '16px', borderTop: thinBorder }}>
                      <p style={{ ...lbl, marginBottom: '10px' }}>Coding languages</p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                        {['python', 'javascript', 'typescript', 'java', 'go', 'cpp', 'sql'].map(lang => (
                          <button key={lang} type="button" onClick={() => toggleLang(lang)}
                            style={{
                              padding: '5px 12px', fontSize: '11.5px', fontWeight: 300, cursor: 'pointer',
                              border: codingLangs.includes(lang) ? '1px solid #000' : thinBorder,
                              background: codingLangs.includes(lang) ? '#000' : '#fff',
                              color: codingLangs.includes(lang) ? '#cae8a6' : 'rgba(0,0,0,0.55)',
                              fontFamily: "'Switzer', 'Inter', sans-serif",
                            }}>
                            {lang}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3 — Integrity */}
              {step === 3 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <StepHeader title="Integrity & attentiveness" subtitle="Face verification, integrity rules and idle behavior" />

                  {/* Integrity */}
                  <div>
                    <p style={{ ...lbl, marginBottom: '10px' }}>Integrity score</p>
                    <Field label={`Auto-end below · ${integrityTh}%`}>
                      <input {...register('integrity_threshold', { valueAsNumber: true })} type="range" min={0} max={100} step={5}
                        style={{ width: '100%', accentColor: '#000' }} />
                      <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginTop: '6px' }}>
                        Tab switches, missing face, multiple faces, and face mismatch all deduct from this score.
                      </p>
                    </Field>
                    <div style={{ marginTop: '14px' }}>
                      <Field label={`Face re-check every · ${faceInterval}s`}>
                        <input {...register('face_check_interval_sec', { valueAsNumber: true })} type="range" min={10} max={300} step={10}
                          style={{ width: '100%', accentColor: '#000' }} />
                        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginTop: '6px' }}>
                          Lower = stricter proctoring. 60s is the default — balances catch-rate vs server load.
                        </p>
                      </Field>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', marginTop: '14px' }}>
                      <input {...register('enable_auto_terminate')} type="checkbox" style={{ width: '14px', height: '14px', accentColor: '#000' }} />
                      <span style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.7)' }}>
                        Auto-end the interview when integrity drops below the threshold
                      </span>
                    </label>
                  </div>

                  {/* Phone / second-device detection */}
                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '10px' }}>Second-device detection</p>
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.65, marginBottom: '14px' }}>
                      Detects phones, laptops, tablets, or printed sheets held up in front of the camera. Runs entirely in the candidate's browser using on-device ML — no frames sent to a server.
                    </p>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input {...register('enable_phone_detection')} type="checkbox" style={{ width: '14px', height: '14px', accentColor: '#000' }} />
                      <span style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.7)' }}>
                        Detect phones &amp; second devices in the camera frame
                      </span>
                    </label>
                    {phoneDetect && (
                      <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(146,64,14,0.85)', marginTop: '8px', paddingLeft: '22px' }}>
                        Adds a one-time ~6 MB model download on the candidate's first interview. Not recommended on very low-end devices.
                      </p>
                    )}
                  </div>

                  {/* AI avatar style */}
                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '10px' }}>How the AI appears to the candidate</p>
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.65, marginBottom: '14px' }}>
                      Choose what the candidate sees while the AI is speaking and listening.
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                      {[
                        { v: 'orb',         label: 'Gradient orb', desc: 'ChatGPT-style sphere', available: true },
                        { v: 'none',        label: 'None',         desc: 'No avatar shown',      available: true },
                        { v: 'face_male',   label: 'Male face',    desc: 'Video avatar',         available: false },
                        { v: 'face_female', label: 'Female face',  desc: 'Video avatar',         available: false },
                      ].map(opt => {
                        const selected = avatarStyle === opt.v
                        return (
                          <button key={opt.v} type="button"
                            onClick={() => opt.available && setValue('ai_avatar_style', opt.v as any)}
                            disabled={!opt.available}
                            style={{
                              padding: '14px 10px', textAlign: 'left', cursor: opt.available ? 'pointer' : 'not-allowed',
                              border: selected ? '1px solid #000' : thinBorder,
                              background: selected ? '#000' : '#fff',
                              color: selected ? '#cae8a6' : opt.available ? '#000' : 'rgba(0,0,0,0.3)',
                              opacity: opt.available ? 1 : 0.5,
                              fontFamily: "'Switzer', 'Inter', sans-serif",
                            }}>
                            <p style={{ fontWeight: 400, fontSize: '12.5px', marginBottom: '2px' }}>{opt.label}</p>
                            <p style={{ fontWeight: 300, fontSize: '10.5px', opacity: 0.7 }}>
                              {opt.desc}{!opt.available ? ' · soon' : ''}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                    {!['orb', 'none'].includes(avatarStyle) && (
                      <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(146,64,14,0.85)', marginTop: '10px' }}>
                        Video avatars require an external avatar API (D-ID / HeyGen) and aren't enabled yet.
                      </p>
                    )}
                  </div>

                  {/* Idle / attentiveness */}
                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '10px' }}>Attentiveness · idle nudges</p>
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.65, marginBottom: '16px' }}>
                      If the candidate is silent for a while, the AI gently checks in ("Hey, are you there?"), then re-asks the question, then offers to skip. Each prompt costs a small integrity penalty.
                    </p>
                    <Field label={`Nudge after · ${idleNudgeSec}s of silence`}>
                      <input {...register('idle_nudge_seconds', { valueAsNumber: true })} type="range" min={20} max={300} step={10}
                        style={{ width: '100%', accentColor: '#000' }} />
                      <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginTop: '6px' }}>
                        First check-in: "Hey {`{name}`}, are you there? Want me to repeat the question?"
                      </p>
                    </Field>
                    <div style={{ marginTop: '14px' }}>
                      <Field label={`Offer to skip after · ${idleSkipSec}s of silence`}>
                        <input {...register('idle_skip_seconds', { valueAsNumber: true })} type="range" min={60} max={900} step={30}
                          style={{ width: '100%', accentColor: '#000' }} />
                        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginTop: '6px' }}>
                          If still silent: skip to next question automatically.
                        </p>
                      </Field>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4 — Review */}
              {step === 4 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <StepHeader title="Review & launch" subtitle="Add must-ask questions, then create the job" />

                  <Field label="Must-ask questions (optional)">
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input value={customQInput} onChange={e => setCustomQInput(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addCustomQ())}
                        style={{ ...inputStyle, flex: 1 }} placeholder="e.g. Walk me through your most complex production incident…" />
                      <button type="button" onClick={addCustomQ}
                        style={{ padding: '7px 12px', border: thinBorder, background: '#fff', cursor: 'pointer', ...sw }}>
                        <Plus style={{ width: '13px', height: '13px' }} />
                      </button>
                    </div>
                    {customQs.length > 0 && (
                      <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {customQs.map((q, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '8px 12px', background: 'rgba(0,0,0,0.02)', border: thinBorder }}>
                            <span style={{ fontWeight: 500, fontSize: '10px', color: 'rgba(0,0,0,0.4)', marginTop: '2px' }}>{i + 1}.</span>
                            <p style={{ flex: 1, fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.75)', lineHeight: 1.55 }}>{q}</p>
                            <button type="button" onClick={() => removeCustomQ(i)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.25)', display: 'flex' }}
                              onMouseEnter={e => (e.currentTarget.style.color = '#dc2626')}
                              onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.25)')}>
                              <X style={{ width: '12px', height: '12px' }} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </Field>

                  <div style={{ borderTop: thinBorder, paddingTop: '20px' }}>
                    <p style={{ ...lbl, marginBottom: '12px' }}>Summary</p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 24px' }}>
                      <SummaryRow label="Title" value={title || '—'} />
                      <SummaryRow label="Department" value={department || '—'} />
                      <SummaryRow label="Difficulty" value={difficulty} />
                      <SummaryRow label="Duration" value={`${duration} min`} />
                      <SummaryRow label="Questions" value={String(numQuestions)} />
                      <SummaryRow label="Topics" value={`${topics.length}`} />
                      <SummaryRow label="Coding" value={includeCoding ? codingLangs.join(', ') : 'No'} />
                      <SummaryRow label="Integrity ≥" value={`${integrityTh}%`} />
                      <SummaryRow label="Face check" value={`${faceInterval}s`} />
                      <SummaryRow label="Auto-terminate" value={autoTerminate ? 'Yes' : 'No'} />
                      <SummaryRow label="Phone detect" value={phoneDetect ? 'On' : 'Off'} />
                      <SummaryRow label="AI avatar" value={avatarStyle === 'orb' ? 'Gradient orb' : avatarStyle === 'none' ? 'None' : avatarStyle === 'face_male' ? 'Male face' : 'Female face'} />
                      <SummaryRow label="Public listing" value={publicListed ? 'On — visible at /jobs' : 'Off — invite only'} />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Nav buttons */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 32px', borderTop: thinBorder, background: 'rgba(0,0,0,0.015)' }}>
              <button type="button" onClick={goBack} disabled={step === 0}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  padding: '9px 14px', background: 'transparent', border: 'none', cursor: step === 0 ? 'not-allowed' : 'pointer',
                  ...sw, fontWeight: 300, fontSize: '12.5px', color: step === 0 ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.55)',
                }}>
                <ChevronLeft style={{ width: '13px', height: '13px' }} /> Back
              </button>

              {step < STEPS.length - 1 ? (
                <button type="button" onClick={goNext}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    padding: '9px 18px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer',
                    ...sw, fontWeight: 400, fontSize: '13px',
                  }}>
                  Next <ChevronRight style={{ width: '13px', height: '13px' }} />
                </button>
              ) : (
                <button type="submit" disabled={loading}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    padding: '9px 18px', background: '#000', color: '#fff', border: 'none', cursor: loading ? 'not-allowed' : 'pointer',
                    ...sw, fontWeight: 400, fontSize: '13px', opacity: loading ? 0.6 : 1,
                  }}>
                  {loading ? <Loader2 style={{ width: '13px', height: '13px', animation: 'spin 0.8s linear infinite' }} /> : <Check style={{ width: '13px', height: '13px' }} />}
                  Create job
                </button>
              )}
            </div>
          </form>
        </main>

        {/* Sidebar hint */}
        <aside>
          <div style={{ position: 'sticky', top: '40px', padding: '20px', background: 'rgba(202,232,166,0.1)', border: '1px solid rgba(61,107,34,0.15)' }}>
            <p style={{ ...lbl, color: '#3d6b22', marginBottom: '10px' }}>Step {step + 1} of {STEPS.length}</p>
            <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', letterSpacing: '-0.01em', marginBottom: '10px' }}>
              {STEPS[step].label}
            </p>
            <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.65)', lineHeight: 1.65 }}>
              {STEPS[step].hint}
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}

function StepHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h2 style={{ fontWeight: 400, fontSize: '18px', color: '#000', letterSpacing: '-0.015em', marginBottom: '4px' }}>{title}</h2>
      <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.45)' }}>{subtitle}</p>
    </div>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ ...lbl, display: 'block', marginBottom: '10px' }}>{label}</label>
      {children}
      {error && <p style={{ fontWeight: 300, fontSize: '11.5px', color: '#dc2626', marginTop: '4px' }}>{error}</p>}
    </div>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p style={{ fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.35)', marginBottom: '3px' }}>{label}</p>
      <p style={{ fontWeight: 400, fontSize: '13px', color: '#000', letterSpacing: '-0.005em' }}>{value}</p>
    </div>
  )
}
