'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/auth'
import { interviewsApi } from '@/lib/api'
import toast from 'react-hot-toast'
import {
  Calendar, CheckCircle2, Clock, LogOut, Loader2, FileText, Play, AlertCircle,
} from 'lucide-react'
import MobileNudge from '@/components/MobileNudge'

type Interview = {
  id: string
  status: string
  scheduled_at?: string | null
  started_at?: string | null
  ended_at?: string | null
  duration_seconds?: number | null
  overall_score?: number | null
  integrity_score?: number | null
  access_token?: string | null
  access_code?: string | null
  hire_decision?: string | null
  job?: { title?: string; company?: { name?: string } } | null
}

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

const decisionStyles: Record<string, { label: string; color: string; bg: string }> = {
  pending:    { label: 'Pending review',  color: 'rgba(0,0,0,0.5)', bg: 'rgba(0,0,0,0.04)' },
  in_review:  { label: 'In review',       color: '#1d4ed8',         bg: 'rgba(29,78,216,0.07)' },
  in_process: { label: 'In process',      color: '#92400e',         bg: 'rgba(146,64,14,0.07)' },
  accepted:   { label: 'Accepted',        color: '#3d6b22',         bg: 'rgba(202,232,166,0.2)' },
  rejected:   { label: 'Not selected',    color: '#dc2626',         bg: 'rgba(220,38,38,0.07)' },
}

const statusStyles: Record<string, { color: string; bg: string }> = {
  scheduled:            { color: '#1d4ed8',         bg: 'rgba(29,78,216,0.07)' },
  questions_generating: { color: '#92400e',         bg: 'rgba(146,64,14,0.07)' },
  questions_ready:      { color: '#3d6b22',         bg: 'rgba(202,232,166,0.2)' },
  questions_failed:     { color: '#dc2626',         bg: 'rgba(220,38,38,0.07)' },
  in_progress:          { color: '#4338ca',         bg: 'rgba(67,56,202,0.07)' },
  completed:            { color: 'rgba(0,0,0,0.5)', bg: 'rgba(0,0,0,0.04)' },
  cancelled:            { color: 'rgba(0,0,0,0.4)', bg: 'rgba(0,0,0,0.04)' },
  no_show:              { color: 'rgba(0,0,0,0.4)', bg: 'rgba(0,0,0,0.04)' },
}

const statusLabel = (s: string) =>
  s === 'questions_generating' ? 'Preparing'
  : s === 'questions_ready' ? 'Ready'
  : s === 'questions_failed' ? 'Ready'
  : s.replace(/_/g, ' ')

export default function CandidateDashboard() {
  const router = useRouter()
  const { user, hasHydrated, clearAuth } = useAuthStore()
  const [interviews, setInterviews] = useState<Interview[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!hasHydrated) return
    if (!user) { router.push('/auth/login'); return }
    if (user.role === 'recruiter' || user.role === 'admin') { router.push('/recruiter'); return }

    let cancelled = false
    const load = () =>
      interviewsApi.mine()
        .then(res => { if (!cancelled) setInterviews(res.data || []) })
        .catch(() => { if (!cancelled) toast.error('Could not load your interviews') })
        .finally(() => { if (!cancelled) setLoading(false) })

    load()
    const interval = setInterval(load, 15000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [user, hasHydrated, router])

  if (!hasHydrated || !user) {
    return (
      <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff' }}>
        <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    )
  }

  const isPast = (s: string) => ['completed', 'cancelled', 'no_show'].includes(s)
  const upcoming = interviews.filter(i => !isPast(i.status))
  const past = interviews.filter(i => isPast(i.status))

  const openInterview = (iv: Interview) => window.open(`/interview/${iv.id}`, '_blank')

  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff' }}>
      <MobileNudge />
      <header style={{ borderBottom: thinBorder, position: 'sticky', top: 0, background: '#fff', zIndex: 10 }}>
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '20px 48px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontWeight: 500, fontSize: '17px', letterSpacing: '-0.02em', color: '#000' }}>HireView</span>
            <div style={{ width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%' }} />
            <span style={{ ...lbl, marginLeft: '12px' }}>Candidate</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            <div style={{ textAlign: 'right' }}>
              <p style={{ fontSize: '12.5px', fontWeight: 400, color: '#000' }}>{user.full_name}</p>
              <p style={{ fontSize: '11px', fontWeight: 300, color: 'rgba(0,0,0,0.4)' }}>{user.email}</p>
            </div>
            <button onClick={() => { clearAuth(); router.push('/auth/login') }}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '8px 14px', background: 'none', border: thinBorder,
                cursor: 'pointer', ...sw,
                fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.55)',
                transition: 'color 0.15s, border-color 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.color = '#dc2626'; e.currentTarget.style.borderColor = '#dc2626' }}
              onMouseLeave={e => { e.currentTarget.style.color = 'rgba(0,0,0,0.55)'; e.currentTarget.style.borderColor = 'rgba(0,0,0,0.08)' }}>
              <LogOut style={{ width: '13px', height: '13px' }} /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: '1100px', margin: '0 auto', padding: '40px 48px' }}>
        <div style={{ marginBottom: '40px' }}>
          <p style={{ ...lbl, marginBottom: '8px' }}>Welcome back</p>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 3.5vw, 3rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.05 }}>
            {user.full_name.split(' ')[0]}<span style={{ color: '#cae8a6' }}>.</span>
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)', marginTop: '12px' }}>
            Manage your upcoming interviews and review past ones.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '40px' }}>
          <StatCard icon={<Calendar style={{ width: '15px', height: '15px' }} />} label="Upcoming" value={upcoming.length} />
          <StatCard icon={<CheckCircle2 style={{ width: '15px', height: '15px' }} />} label="Completed" value={past.filter(p => p.status === 'completed').length} />
          <StatCard icon={<FileText style={{ width: '15px', height: '15px' }} />} label="Total" value={interviews.length} />
        </div>

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px' }}>
            <Loader2 style={{ width: '24px', height: '24px', color: 'rgba(0,0,0,0.3)', animation: 'spin 0.8s linear infinite' }} />
          </div>
        ) : (
          <>
            <Section title="Upcoming interviews" count={upcoming.length}>
              {upcoming.length === 0 ? (
                <EmptyState text="No upcoming interviews. Your recruiter will share a link when one is scheduled." />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {upcoming.map(iv => {
                    const launchable = ['scheduled', 'questions_ready', 'questions_failed', 'in_progress'].includes(iv.status)
                    const preparing = iv.status === 'questions_generating'
                    return (
                      <InterviewRow key={iv.id} iv={iv}
                        action={
                          <button onClick={() => openInterview(iv)} disabled={!launchable}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '6px',
                              padding: '8px 16px', background: launchable ? '#000' : 'rgba(0,0,0,0.1)',
                              color: launchable ? '#fff' : 'rgba(0,0,0,0.4)',
                              border: 'none', cursor: launchable ? 'pointer' : 'not-allowed',
                              ...sw, fontWeight: 400, fontSize: '12.5px', whiteSpace: 'nowrap',
                            }}>
                            {preparing ? <Loader2 style={{ width: '12px', height: '12px', animation: 'spin 0.8s linear infinite' }} /> : <Play style={{ width: '12px', height: '12px' }} />}
                            {preparing ? 'Preparing' : iv.status === 'in_progress' ? 'Resume' : 'Start'}
                          </button>
                        }
                      />
                    )
                  })}
                </div>
              )}
            </Section>

            <Section title="Past interviews" count={past.length}>
              {past.length === 0 ? (
                <EmptyState text="You haven't completed any interviews yet." />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {past.map(iv => (
                    <InterviewRow key={iv.id} iv={iv}
                      action={
                        iv.overall_score != null ? (
                          <div style={{ textAlign: 'right' }}>
                            <p style={{ fontWeight: 300, fontSize: '10px', color: 'rgba(0,0,0,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Score</p>
                            <p style={{ fontWeight: 400, fontSize: '18px', color: '#000', letterSpacing: '-0.02em' }}>{Math.round(iv.overall_score)}</p>
                          </div>
                        ) : <div style={{ width: '30px' }} />
                      }
                    />
                  ))}
                </div>
              )}
            </Section>
          </>
        )}
      </main>
    </div>
  )
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div style={{ border: thinBorder, padding: '20px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', minHeight: '92px' }}>
      <div>
        <p style={{ fontWeight: 300, fontSize: '2rem', letterSpacing: '-0.035em', color: '#000', lineHeight: 1, marginBottom: '8px' }}>{value}</p>
        <p style={lbl}>{label}</p>
      </div>
      <div style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000', color: '#cae8a6', flexShrink: 0 }}>{icon}</div>
    </div>
  )
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: '32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <p style={lbl}>{title}</p>
        <span style={{ fontWeight: 400, fontSize: '11px', color: 'rgba(0,0,0,0.4)', padding: '2px 8px', background: 'rgba(0,0,0,0.04)' }}>{count}</span>
      </div>
      {children}
    </section>
  )
}

function EmptyState({ text }: { text: string }) {
  return (
    <div style={{ border: '1px dashed rgba(0,0,0,0.12)', padding: '40px 24px', textAlign: 'center' }}>
      <Calendar style={{ width: '32px', height: '32px', margin: '0 auto 12px', color: 'rgba(0,0,0,0.18)' }} />
      <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.45)' }}>{text}</p>
    </div>
  )
}

function InterviewRow({ iv, action }: { iv: Interview; action: React.ReactNode }) {
  const when =
    iv.ended_at ? new Date(iv.ended_at).toLocaleString()
    : iv.started_at ? new Date(iv.started_at).toLocaleString()
    : iv.scheduled_at ? new Date(iv.scheduled_at).toLocaleString()
    : '—'
  const decision = iv.hire_decision && iv.hire_decision !== 'pending' ? decisionStyles[iv.hire_decision] : null
  const stat = statusStyles[iv.status] || { color: 'rgba(0,0,0,0.5)', bg: 'rgba(0,0,0,0.04)' }
  return (
    <div style={{ border: thinBorder, padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
          <h3 style={{ fontWeight: 400, fontSize: '13.5px', color: '#000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {iv.job?.title || 'Interview'}
          </h3>
          <span style={{ fontWeight: 400, fontSize: '10px', letterSpacing: '0.04em', textTransform: 'uppercase', color: stat.color, background: stat.bg, padding: '2px 8px', border: `1px solid ${stat.color}20` }}>
            {statusLabel(iv.status)}
          </span>
          {decision && (
            <span style={{ fontWeight: 400, fontSize: '10px', color: decision.color, background: decision.bg, padding: '2px 8px', border: `1px solid ${decision.color}20` }}>
              {decision.label}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '11.5px', fontWeight: 300, color: 'rgba(0,0,0,0.45)', flexWrap: 'wrap' }}>
          {iv.job?.company?.name && <span>{iv.job.company.name}</span>}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Clock style={{ width: '11px', height: '11px' }} />{when}</span>
          {iv.integrity_score != null && iv.status === 'completed' && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: iv.integrity_score < 50 ? '#dc2626' : 'rgba(0,0,0,0.45)' }}>
              <AlertCircle style={{ width: '11px', height: '11px' }} /> Integrity {Math.round(iv.integrity_score)}%
            </span>
          )}
        </div>
        {/* Access code for upcoming interviews. Lets the candidate take the
            interview from any device without being logged in. */}
        {iv.access_code && !['completed', 'cancelled', 'no_show'].includes(iv.status) && (
          <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ ...lbl, color: 'rgba(0,0,0,0.4)' }}>Access code</span>
            <button onClick={() => { navigator.clipboard.writeText(iv.access_code as string); toast.success('Code copied') }}
              style={{
                fontFamily: '"SF Mono", Menlo, monospace', fontSize: '13px', fontWeight: 500, letterSpacing: '0.2em',
                padding: '3px 10px',
                background: 'rgba(202,232,166,0.18)', color: '#3d6b22',
                border: '1px solid rgba(61,107,34,0.2)', cursor: 'pointer',
              }}>
              {iv.access_code}
            </button>
            <span style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)' }}>
              · use this to open the interview from any device
            </span>
          </div>
        )}
      </div>
      {action}
    </div>
  )
}
