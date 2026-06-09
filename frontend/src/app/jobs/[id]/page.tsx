'use client'
/**
 * Public job detail + apply form. Anyone can land here, fill in name+email
 * (resume optional), and walk away with their interview link in 5 seconds.
 *
 * Smooth flow: fill form -> POST /public/jobs/{id}/apply -> redirect to
 * /interview/{interview_id}. The candidate sees the AI interviewer's
 * "preparing your questions" screen, then starts when ready.
 */
import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useQuery, useMutation } from '@tanstack/react-query'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { publicApi } from '@/lib/api'
import { PageLoader } from '@/components/Loading'
import {
  ArrowLeft, ArrowRight, Briefcase, Clock, Upload, CheckCircle2,
  Loader2, FileText, Mic, Shield, Sparkles,
} from 'lucide-react'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }
const inputStyle: React.CSSProperties = {
  width: '100%', border: 'none', borderBottom: '1px solid rgba(0,0,0,0.14)',
  padding: '10px 0', fontSize: '14px', fontWeight: 300, background: 'transparent',
  outline: 'none', color: '#000', fontFamily: "'Switzer', 'Inter', sans-serif",
}

export default function PublicJobDetailPage() {
  const params = useParams()
  const router = useRouter()
  const jobId = params.id as string

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [resume, setResume] = useState<File | null>(null)
  const [result, setResult] = useState<{ interview_id: string; link_path: string; message: string; status: string } | null>(null)

  const { data: job, isLoading, error } = useQuery({
    queryKey: ['public-job', jobId],
    queryFn: () => publicApi.job(jobId).then(r => r.data as any),
  })

  const apply = useMutation({
    mutationFn: () => publicApi.apply(jobId, {
      full_name: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim() || undefined,
      resume: resume || undefined,
    }),
    onSuccess: (res) => {
      setResult(res.data)
      toast.success(res.data.status === 'already_applied'
        ? "Welcome back — we already had your application."
        : 'Application received')
    },
    onError: (err: any) => {
      const msg = err.response?.data?.detail || 'Application failed. Please try again.'
      toast.error(msg)
    },
  })

  if (isLoading) return <PageLoader message="Loading position…" />

  if (error || !job) {
    return (
      <div style={{ ...sw, minHeight: '100vh', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <div style={{ textAlign: 'center', maxWidth: '380px' }}>
          <Briefcase style={{ width: '40px', height: '40px', color: 'rgba(0,0,0,0.18)', margin: '0 auto 16px' }} />
          <h1 style={{ fontWeight: 400, fontSize: '20px', color: '#000', marginBottom: '8px' }}>Position not found</h1>
          <p style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.6, marginBottom: '20px' }}>
            This position may have been filled, closed, or never existed at this URL.
          </p>
          <Link href="/jobs" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px', background: '#000', color: '#fff', textDecoration: 'none', fontSize: '13px' }}>
            <ArrowLeft style={{ width: '13px', height: '13px' }} /> Browse all open positions
          </Link>
        </div>
      </div>
    )
  }

  // ── Success screen — show the interview link ─────────────────────────────
  if (result) return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
      <div style={{ border: thinBorder, padding: '40px', maxWidth: '480px', width: '100%' }}>
        <div style={{ width: '44px', height: '44px', background: 'rgba(202,232,166,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '20px' }}>
          <CheckCircle2 style={{ width: '20px', height: '20px', color: '#3d6b22' }} />
        </div>
        <p style={{ ...lbl, marginBottom: '10px' }}>{result.status === 'already_applied' ? 'Welcome back' : 'You\'re in'}</p>
        <h1 style={{ fontWeight: 300, fontSize: '1.7rem', letterSpacing: '-0.025em', color: '#000', lineHeight: 1.15, marginBottom: '14px' }}>
          {result.status === 'already_applied' ? 'We had your application' : 'Application received'}<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.6)', lineHeight: 1.65, marginBottom: '24px' }}>
          {result.message}
        </p>

        <div style={{ border: thinBorder, background: 'rgba(0,0,0,0.02)', padding: '14px 16px', marginBottom: '20px' }}>
          <p style={{ ...lbl, marginBottom: '6px' }}>Your interview link</p>
          <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.7)', fontFamily: '"SF Mono", Menlo, monospace', wordBreak: 'break-all' }}>
            {typeof window !== 'undefined' ? window.location.origin : ''}{result.link_path}
          </p>
        </div>

        <button onClick={() => router.push(result.link_path)}
          style={{
            width: '100%', padding: '13px', background: '#000', color: '#fff', border: 'none',
            cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '14px',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
          }}>
          Start interview now <ArrowRight style={{ width: '14px', height: '14px' }} />
        </button>

        <button
          onClick={() => {
            const link = `${window.location.origin}${result.link_path}`
            navigator.clipboard.writeText(link)
            toast.success('Link copied')
          }}
          style={{
            width: '100%', padding: '10px', background: '#fff', color: 'rgba(0,0,0,0.6)', border: thinBorder,
            cursor: 'pointer', ...sw, fontWeight: 300, fontSize: '12.5px', marginTop: '8px',
          }}>
          Copy link · take it later
        </button>

        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.4)', marginTop: '16px', textAlign: 'center', lineHeight: 1.6 }}>
          Tip: bookmark the interview link. You can take it whenever you're in a quiet place with a working camera + microphone.
        </p>
      </div>
    </div>
  )

  // ── Detail + Apply form ──────────────────────────────────────────────────
  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff' }}>

      {/* Nav */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 50, background: 'rgba(255,255,255,0.92)',
        backdropFilter: 'blur(8px)', borderBottom: thinBorder,
      }}>
        <div style={{ maxWidth: '900px', margin: '0 auto', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none' }}>
            <span style={{ fontWeight: 500, fontSize: '17px', letterSpacing: '-0.02em', color: '#000' }}>HireView</span>
            <div style={{ width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%' }} />
          </Link>
          <Link href="/jobs" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '13px', fontWeight: 300, color: 'rgba(0,0,0,0.55)', textDecoration: 'none' }}>
            <ArrowLeft style={{ width: '12px', height: '12px' }} /> All positions
          </Link>
        </div>
      </nav>

      <main style={{ maxWidth: '900px', margin: '0 auto', padding: '40px 24px 60px', display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '40px' }}>

        {/* Left — Job details */}
        <article>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', background: 'rgba(202,232,166,0.22)', color: '#3d6b22', fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '16px' }}>
            <Sparkles style={{ width: '11px', height: '11px' }} /> Now hiring
          </div>

          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 4vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '10px' }}>
            {job.title}
          </h1>
          <p style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.55)', marginBottom: '24px' }}>
            {[job.company, job.department].filter(Boolean).join(' · ') || 'Open position'}
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '28px' }}>
            {(job.interview_topics || []).map((t: string) => (
              <span key={t} style={{ fontSize: '11px', fontWeight: 400, padding: '4px 10px', background: 'rgba(0,0,0,0.04)', color: 'rgba(0,0,0,0.7)' }}>
                {t}
              </span>
            ))}
          </div>

          {job.description && (
            <section style={{ marginBottom: '28px' }}>
              <p style={{ ...lbl, marginBottom: '12px' }}>About the role</p>
              <p style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.75)', lineHeight: 1.75, whiteSpace: 'pre-wrap' }}>
                {job.description}
              </p>
            </section>
          )}

          <section>
            <p style={{ ...lbl, marginBottom: '12px' }}>How the interview works</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <BulletRow icon={<Mic style={{ width: '13px', height: '13px' }} />}
                title="AI voice interview"
                body={`About ${job.duration_minutes} minutes · ${job.num_questions} questions tuned to your background.`} />
              <BulletRow icon={<Sparkles style={{ width: '13px', height: '13px' }} />}
                title="Resume-grounded"
                body="If you attach your resume below, the AI asks about projects you've actually worked on." />
              <BulletRow icon={<Shield style={{ width: '13px', height: '13px' }} />}
                title="Live face verification"
                body="Quick face-match before you start. Camera + microphone needed." />
              <BulletRow icon={<Clock style={{ width: '13px', height: '13px' }} />}
                title="Take it when you're ready"
                body="You'll get a link the moment you apply. Bookmark it; take it whenever you're set up." />
            </div>
          </section>
        </article>

        {/* Right — Apply form */}
        <aside style={{ position: 'sticky', top: '80px', alignSelf: 'start' }}>
          <form onSubmit={e => { e.preventDefault(); apply.mutate() }}
            style={{ border: thinBorder, padding: '24px', background: '#fff' }}>
            <p style={{ ...lbl, marginBottom: '6px' }}>Apply in 30 seconds</p>
            <h2 style={{ fontWeight: 400, fontSize: '17px', color: '#000', letterSpacing: '-0.015em', marginBottom: '20px' }}>
              No signup needed
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <Field label="Full name *">
                <input value={fullName} onChange={e => setFullName(e.target.value)} style={inputStyle} placeholder="Jane Smith" required />
              </Field>
              <Field label="Email *">
                <input value={email} onChange={e => setEmail(e.target.value)} type="email" style={inputStyle} placeholder="jane@acme.com" required />
              </Field>
              <Field label="Phone (optional)">
                <input value={phone} onChange={e => setPhone(e.target.value)} style={inputStyle} placeholder="+91 98765 43210" />
              </Field>

              <Field label="Resume (optional, but recommended)">
                <ResumeDrop file={resume} onChange={setResume} />
                <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.45)', marginTop: '6px', lineHeight: 1.55 }}>
                  PDF or DOCX. If attached, the AI personalizes questions to your background.
                </p>
              </Field>
            </div>

            <button type="submit" disabled={apply.isPending || !fullName.trim() || !email.trim()}
              style={{
                width: '100%', marginTop: '24px',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                padding: '13px', background: '#000', color: '#fff', border: 'none',
                cursor: (apply.isPending || !fullName.trim() || !email.trim()) ? 'not-allowed' : 'pointer',
                ...sw, fontWeight: 400, fontSize: '14px',
                opacity: (apply.isPending || !fullName.trim() || !email.trim()) ? 0.4 : 1,
              }}>
              {apply.isPending
                ? <><Loader2 style={{ width: '14px', height: '14px', animation: 'spin 0.8s linear infinite' }} /> Submitting…</>
                : <>Apply & get interview link <ArrowRight style={{ width: '14px', height: '14px' }} /></>}
            </button>

            <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', marginTop: '12px', textAlign: 'center', lineHeight: 1.6 }}>
              By applying you agree to be evaluated by an AI interview. Your interview is reviewed by a human before any decision.
            </p>
          </form>
        </aside>
      </main>

      {/* Mobile sticky-fix: form below details on narrow screens */}
      <style>{`
        @media (max-width: 768px) {
          main { grid-template-columns: 1fr !important; padding: 24px 20px 60px !important; gap: 28px !important; }
          aside { position: static !important; }
        }
      `}</style>
    </div>
  )
}

function BulletRow({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
      <div style={{ width: '26px', height: '26px', background: 'rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: '#000' }}>
        {icon}
      </div>
      <div>
        <p style={{ fontWeight: 400, fontSize: '13px', color: '#000', marginBottom: '2px' }}>{title}</p>
        <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.55 }}>{body}</p>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ ...lbl, display: 'block', marginBottom: '8px' }}>{label}</label>
      {children}
    </div>
  )
}

function ResumeDrop({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  const [dragging, setDragging] = useState(false)
  return (
    <label
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => {
        e.preventDefault(); setDragging(false)
        const f = Array.from(e.dataTransfer.files).find(x => /\.(pdf|docx?)$/i.test(x.name))
        if (f) onChange(f)
      }}
      style={{
        border: file ? '1px solid #3d6b22' : dragging ? '1px dashed #000' : '1px dashed rgba(0,0,0,0.16)',
        background: file ? 'rgba(202,232,166,0.1)' : dragging ? 'rgba(202,232,166,0.06)' : '#fff',
        padding: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px',
        transition: 'all 0.15s',
      }}>
      <div style={{ width: '28px', height: '28px', background: file ? '#3d6b22' : 'rgba(0,0,0,0.05)', color: file ? '#cae8a6' : 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {file ? <CheckCircle2 style={{ width: '14px', height: '14px' }} /> : <Upload style={{ width: '13px', height: '13px' }} />}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        {file ? (
          <>
            <p style={{ fontWeight: 400, fontSize: '12.5px', color: '#000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</p>
            <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.5)' }}>{(file.size / 1024).toFixed(0)} KB · click to change</p>
          </>
        ) : (
          <>
            <p style={{ fontWeight: 400, fontSize: '12.5px', color: '#000' }}>Drop resume or click to upload</p>
            <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.5)' }}>PDF / DOCX</p>
          </>
        )}
      </div>
      <input
        type="file" accept=".pdf,.docx,.doc" style={{ display: 'none' }}
        onChange={e => onChange(e.target.files?.[0] || null)}
      />
      {file && (
        <button type="button"
          onClick={e => { e.preventDefault(); e.stopPropagation(); onChange(null) }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.4)', padding: 0, display: 'flex' }}>
          <FileText style={{ width: '13px', height: '13px' }} />
        </button>
      )}
    </label>
  )
}
