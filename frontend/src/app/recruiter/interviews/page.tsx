'use client'
import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { interviewsApi, jobsApi } from '@/lib/api'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import toast from 'react-hot-toast'
import Link from 'next/link'
import { Plus, FileText, ExternalLink, Copy, X, Loader2, Search, RefreshCw, KeyRound, Target, ArrowDownWideNarrow, RotateCcw } from 'lucide-react'
import { format } from 'date-fns'
import { TableSkeleton } from '@/components/Loading'

const schema = z.object({
  job_id: z.string().min(1, 'Select a job'),
  candidate_email: z.string().email(),
  candidate_name: z.string().min(2),
  candidate_phone: z.string().optional(),
})

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

export default function InterviewsPage() {
  const qc = useQueryClient()
  const [showModal, setShowModal] = useState(false)
  const [filter, setFilter] = useState('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [sortByFit, setSortByFit] = useState(false)
  // While a JD-match run is in flight, poll faster so scores stream in live.
  const [matchPollUntil, setMatchPollUntil] = useState(0)

  // Fetch the full list ONCE. Filter + search client-side. This eliminates the
  // round-trip-on-every-filter-click delay AND fixes any backend enum mismatch bugs.
  const { data: interviews, isLoading } = useQuery({
    queryKey: ['interviews'],
    queryFn: () => interviewsApi.list(),
    placeholderData: (prev) => prev,
    refetchInterval: (q) => {
      if (Date.now() < matchPollUntil) return 5000
      const list = (q.state.data as any)?.data || []
      return list.some((i: any) => i.status === 'in_progress' || (i.status === 'completed' && i.overall_score == null)) ? 8000 : false
    },
  })
  const { data: jobs } = useQuery({ queryKey: ['jobs'], queryFn: jobsApi.list })
  const { register, handleSubmit, reset, formState: { errors } } = useForm({ resolver: zodResolver(schema) })

  const create = useMutation({
    mutationFn: (data: any) => interviewsApi.create(data),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['interviews'] })
      const link = `${window.location.origin}/interview/${res.data.id}`
      navigator.clipboard.writeText(link).catch(() => {})
      toast.success('Interview scheduled — link copied!', { duration: 5000 })
      setShowModal(false)
      reset()
    },
    onError: (err: any) => toast.error(err.response?.data?.detail || 'Failed to create'),
  })

  const setDecision = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: string }) => interviewsApi.updateDecision(id, decision),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['interviews'] }); toast.success('Decision updated') },
    onError: (err: any) => toast.error(err.response?.data?.detail || 'Failed to update decision'),
  })

  const rawInterviews: any[] = interviews?.data || []

  // JD match run — scores every applicant against their job's description.
  // Runs per job on the backend; we fan out over all of the recruiter's jobs.
  const runJdMatch = useMutation({
    mutationFn: async () => {
      const jobList: any[] = jobs?.data || []
      if (!jobList.length) throw new Error('No jobs found')
      let queued = 0, skipped = 0
      for (const j of jobList) {
        try {
          const r = await jobsApi.matchCandidates(j.id)
          queued += r.data?.queued || 0
          skipped += r.data?.skipped_no_resume_intelligence || 0
        } catch { /* keep going for other jobs */ }
      }
      return { queued, skipped }
    },
    onSuccess: ({ queued, skipped }) => {
      if (queued) {
        toast.success(`Scoring ${queued} candidate(s) against their JD — results stream in below.`, { duration: 5000 })
        setMatchPollUntil(Date.now() + 120_000)
        setSortByFit(true)
      } else {
        toast(`Nothing new to score.${skipped ? ` ${skipped} candidate(s) have no parsed resume yet.` : ''}`, { icon: 'ℹ️' })
      }
    },
    onError: () => toast.error('Could not start JD matching'),
  })

  // Combined filter + search, derived on every render. Memoized so we don't re-walk
  // the list on unrelated re-renders.
  const allInterviews = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    const filtered = rawInterviews.filter(i => {
      if (filter !== 'all' && i.status !== filter) return false
      if (!term) return true
      const hay = [
        i.candidate_profile?.full_name,
        i.candidate_profile?.email,
        i.job?.title,
        i.status,
        i.ai_recommendation,
      ].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(term)
    })
    if (sortByFit) {
      return [...filtered].sort((a, b) => (b.jd_match_score ?? -1) - (a.jd_match_score ?? -1))
    }
    return filtered
  }, [rawInterviews, filter, searchTerm, sortByFit])

  const STATUS_FILTERS = ['all', 'scheduled', 'in_progress', 'completed', 'no_show']
  const copyLink = (id: string) => { navigator.clipboard.writeText(`${window.location.origin}/interview/${id}`); toast.success('Link copied') }
  const copyCode = (code: string) => { navigator.clipboard.writeText(code); toast.success(`Code ${code} copied`) }
  const regenCode = useMutation({
    mutationFn: (id: string) => interviewsApi.regenerateCode(id),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['interviews'] })
      toast.success(`New code: ${res.data.access_code}`, { duration: 6000 })
    },
    onError: () => toast.error('Could not regenerate code'),
  })

  // Re-arm a completed interview's one-time link for a fresh attempt.
  const reschedule = useMutation({
    mutationFn: (id: string) => interviewsApi.reschedule(id),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['interviews'] })
      toast.success(`Rescheduled — same link + code ${res.data.access_code} work again.`, { duration: 6000 })
    },
    onError: (err: any) => toast.error(err.response?.data?.detail || 'Could not reschedule'),
  })

  return (
    <div style={{ ...sw, padding: 'clamp(20px, 4vw, 40px) clamp(16px, 4vw, 48px)', maxWidth: '1280px', background: '#fff' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '24px', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '6px' }}>
            Interviews
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>
            {allInterviews.length}{(filter !== 'all' || searchTerm) ? ` of ${rawInterviews.length}` : ''} total
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button onClick={() => runJdMatch.mutate()} disabled={runJdMatch.isPending}
            title="Score every applicant's parsed resume against their job's description. AI suggests who to fast-track."
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', border: '1px solid rgba(61,107,34,0.35)', background: 'rgba(202,232,166,0.15)', color: '#3d6b22', fontWeight: 400, fontSize: '13px', cursor: 'pointer', ...sw, opacity: runJdMatch.isPending ? 0.6 : 1 }}>
            {runJdMatch.isPending
              ? <Loader2 style={{ width: '13px', height: '13px', animation: 'spin 0.8s linear infinite' }} />
              : <Target style={{ width: '13px', height: '13px' }} />}
            Match to JD
          </button>
          <Link href="/recruiter/interviews/bulk"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', border: thinBorder, color: '#000', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
            <FileText style={{ width: '13px', height: '13px' }} /> Bulk import
          </Link>
          <button onClick={() => setShowModal(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', border: 'none', cursor: 'pointer', ...sw }}>
            <Plus style={{ width: '13px', height: '13px' }} /> Schedule
          </button>
        </div>
      </div>

      {/* Search */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', border: thinBorder, marginBottom: '12px', background: '#fff' }}>
        <Search style={{ width: '14px', height: '14px', color: 'rgba(0,0,0,0.35)', flexShrink: 0 }} />
        <input
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          placeholder="Search candidate, email, position, recommendation…"
          style={{
            flex: 1, border: 'none', outline: 'none', background: 'transparent',
            fontFamily: "'Switzer', 'Inter', sans-serif",
            fontSize: '13px', fontWeight: 300, color: '#000',
          }}
        />
        {searchTerm && (
          <button onClick={() => setSearchTerm('')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.35)', display: 'flex', padding: 0 }}>
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        )}
      </div>

      {/* Filter pills */}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '24px', overflowX: 'auto', paddingBottom: '4px' }}>
        {STATUS_FILTERS.map(s => (
          <button key={s} onClick={() => setFilter(s)}
            style={{
              padding: '6px 14px', border: thinBorder, cursor: 'pointer', whiteSpace: 'nowrap',
              fontWeight: filter === s ? 400 : 300, fontSize: '12.5px', letterSpacing: '0.01em',
              background: filter === s ? '#000' : '#fff', color: filter === s ? '#fff' : 'rgba(0,0,0,0.55)',
              transition: 'all 0.15s', ...sw,
            }}>
            {s.replace('_', ' ')}
          </button>
        ))}
      </div>

      {/* Table */}
      <div style={{ border: thinBorder, background: '#fff', overflowX: 'auto' }}>
        <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: thinBorder, background: 'rgba(0,0,0,0.02)' }}>
              {['Candidate', 'Position', 'JD fit', 'Status', 'Score', 'Recommendation', 'Decision', 'Date', 'Code', ''].map(h => (
                h === 'JD fit' ? (
                  <th key={h} onClick={() => setSortByFit(v => !v)} title="Resume ↔ JD fit. Click to sort by best fit."
                    style={{ ...lbl, padding: '12px 16px', textAlign: 'center', fontWeight: 500, cursor: 'pointer', color: sortByFit ? '#3d6b22' : lbl.color as string, whiteSpace: 'nowrap' }}>
                    JD fit {sortByFit && <ArrowDownWideNarrow style={{ width: '10px', height: '10px', display: 'inline', verticalAlign: 'middle' }} />}
                  </th>
                ) : (
                  <th key={h} style={{ ...lbl, padding: '12px 16px', textAlign: h === 'Score' ? 'center' : h === '' ? 'right' : 'left', fontWeight: 500 }}>{h}</th>
                )
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && rawInterviews.length === 0 ? (
              <tr><td colSpan={10} style={{ padding: 0 }}>
                <TableSkeleton rows={5} cols={8} />
              </td></tr>
            ) : allInterviews.length === 0 ? (
              <tr><td colSpan={10} style={{ padding: '48px', textAlign: 'center', fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>
                {searchTerm || filter !== 'all'
                  ? `No interviews matching "${searchTerm || filter}". Try a different filter.`
                  : 'No interviews found. Schedule one to get started.'}
              </td></tr>
            ) : allInterviews.map((i: any) => (
              <tr key={i.id} style={{ borderBottom: thinBorder }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(0,0,0,0.015)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                <td style={{ padding: '12px 16px', maxWidth: '180px' }}>
                  <Link
                    href={i.status === 'completed' ? `/recruiter/reports/${i.id}` : `/interview/${i.id}`}
                    target={i.status === 'completed' ? undefined : '_blank'}
                    title={i.status === 'completed' ? 'Open report' : 'Open interview'}
                    style={{ display: 'block', textDecoration: 'none' }}>
                    <p style={{ fontWeight: 400, fontSize: '13px', color: '#000', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                      {i.candidate_profile?.full_name || '—'}
                    </p>
                    <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {i.candidate_profile?.email || ''}
                    </p>
                  </Link>
                </td>
                <td style={{ padding: '12px 16px', fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.55)', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {i.job?.title || '—'}
                </td>
                <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                  <JdFitCell score={i.jd_match_score} match={i.jd_match} ragStatus={i.candidate_profile?.rag_status} />
                </td>
                <td style={{ padding: '12px 16px' }}><StatusBadge status={i.status} /></td>
                <td style={{ padding: '12px 16px', textAlign: 'center' }}><ScoreCell score={i.overall_score} status={i.status} /></td>
                <td style={{ padding: '12px 16px' }}>
                  {i.ai_recommendation ? <RecBadge rec={i.ai_recommendation} />
                    : i.status === 'completed' ? <span style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.3)' }}>Scoring…</span>
                    : <span style={{ color: 'rgba(0,0,0,0.2)' }}>—</span>}
                </td>
                <td style={{ padding: '12px 16px' }}>
                  <DecisionSelect value={i.hire_decision || 'pending'} disabled={setDecision.isPending}
                    onChange={(v) => setDecision.mutate({ id: i.id, decision: v })} />
                </td>
                <td style={{ padding: '12px 16px', fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.4)', whiteSpace: 'nowrap' }}>
                  {format(new Date(i.created_at), 'MMM d')}
                </td>
                <td style={{ padding: '12px 16px' }}>
                  {i.access_code ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button onClick={() => copyCode(i.access_code)} title="Copy code"
                        style={{
                          fontFamily: '"SF Mono", Menlo, monospace', fontSize: '12.5px', fontWeight: 500,
                          letterSpacing: '0.18em', padding: '3px 10px',
                          background: 'rgba(202,232,166,0.18)', color: '#3d6b22',
                          border: '1px solid rgba(61,107,34,0.2)', cursor: 'pointer',
                        }}>
                        {i.access_code}
                      </button>
                      <button onClick={() => { if (confirm('Regenerate code? The old one will stop working.')) regenCode.mutate(i.id) }}
                        title="Regenerate (invalidates old code)"
                        style={{ padding: '4px', background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.35)', display: 'flex' }}
                        onMouseEnter={e => (e.currentTarget.style.color = '#000')}
                        onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.35)')}>
                        <RefreshCw style={{ width: '12px', height: '12px' }} />
                      </button>
                    </div>
                  ) : <span style={{ color: 'rgba(0,0,0,0.25)', fontSize: '11px' }}>—</span>}
                </td>
                <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'flex-end' }}>
                    <IconBtn onClick={() => copyLink(i.id)} title="Copy link"><Copy style={{ width: '13px', height: '13px' }} /></IconBtn>
                    {i.status === 'completed' && (
                      <IconBtn title="Reschedule — re-arm this link for a fresh attempt (wipes the previous attempt's transcript & scores)"
                        onClick={() => {
                          if (confirm('Reschedule this interview?\n\nThe previous attempt (transcript, scores, integrity) will be wiped and the SAME link + access code will work again for a fresh attempt.')) {
                            reschedule.mutate(i.id)
                          }
                        }}>
                        <RotateCcw style={{ width: '13px', height: '13px' }} />
                      </IconBtn>
                    )}
                    {i.status === 'completed' && (
                      <Link href={`/recruiter/reports/${i.id}`} title="View report"
                        style={{ padding: '6px', color: 'rgba(0,0,0,0.3)', display: 'flex', transition: 'color 0.15s' }}
                        onMouseEnter={e => (e.currentTarget.style.color = '#000')}
                        onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.3)')}>
                        <FileText style={{ width: '13px', height: '13px' }} />
                      </Link>
                    )}
                    <Link href={`/interview/${i.id}`} target="_blank" title="Open interview"
                      style={{ padding: '6px', color: 'rgba(0,0,0,0.3)', display: 'flex', transition: 'color 0.15s' }}
                      onMouseEnter={e => (e.currentTarget.style.color = '#000')}
                      onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.3)')}>
                      <ExternalLink style={{ width: '13px', height: '13px' }} />
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create modal */}
      {showModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '16px' }}>
          <div style={{ ...sw, background: '#fff', width: '100%', maxWidth: '420px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px', borderBottom: thinBorder }}>
              <p style={{ fontWeight: 400, fontSize: '15px', color: '#000', letterSpacing: '-0.01em' }}>Schedule Interview</p>
              <button onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.4)', display: 'flex' }}>
                <X style={{ width: '16px', height: '16px' }} />
              </button>
            </div>
            <form onSubmit={handleSubmit((d) => create.mutate(d))} style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <ModalField label="Job Position *" error={errors.job_id?.message as string}>
                <select {...register('job_id')} style={inputStyle}>
                  <option value="">Select a job…</option>
                  {(jobs?.data || []).map((j: any) => <option key={j.id} value={j.id}>{j.title}</option>)}
                </select>
              </ModalField>
              <ModalField label="Candidate Name *" error={errors.candidate_name?.message as string}>
                <input {...register('candidate_name')} style={inputStyle} placeholder="Jane Smith" />
              </ModalField>
              <ModalField label="Candidate Email *" error={errors.candidate_email?.message as string}>
                <input {...register('candidate_email')} type="email" style={inputStyle} placeholder="jane@example.com" />
              </ModalField>
              <ModalField label="Phone (optional)">
                <input {...register('candidate_phone')} style={inputStyle} placeholder="+91 98765 43210" />
              </ModalField>
              <div style={{ display: 'flex', gap: '8px', paddingTop: '4px' }}>
                <button type="button" onClick={() => setShowModal(false)}
                  style={{ flex: 1, padding: '10px', border: thinBorder, background: '#fff', color: 'rgba(0,0,0,0.55)', cursor: 'pointer', fontWeight: 300, fontSize: '13.5px', ...sw }}>
                  Cancel
                </button>
                <button type="submit" disabled={create.isPending}
                  style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '10px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 400, fontSize: '13.5px', ...sw, opacity: create.isPending ? 0.6 : 1 }}>
                  {create.isPending && <Loader2 style={{ width: '13px', height: '13px', animation: 'spin 0.8s linear infinite' }} />}
                  Schedule & Copy Link
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', border: 'none', borderBottom: '1px solid rgba(0,0,0,0.15)',
  padding: '8px 0', fontSize: '13.5px', fontWeight: 300, background: 'transparent', outline: 'none', color: '#000',
  fontFamily: "'Switzer', 'Inter', sans-serif",
}

function ModalField({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)', display: 'block', marginBottom: '8px' }}>{label}</label>
      {children}
      {error && <p style={{ fontWeight: 300, fontSize: '11.5px', color: '#dc2626', marginTop: '4px' }}>{error}</p>}
    </div>
  )
}

function IconBtn({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title: string }) {
  return (
    <button onClick={onClick} title={title}
      style={{ padding: '6px', color: 'rgba(0,0,0,0.3)', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', transition: 'color 0.15s' }}
      onMouseEnter={e => (e.currentTarget.style.color = '#000')}
      onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.3)')}>
      {children}
    </button>
  )
}

function ScoreCell({ score, status }: { score: number | null | undefined; status: string }) {
  if (score != null) {
    const color = score >= 75 ? '#3d6b22' : score >= 50 ? '#92400e' : '#dc2626'
    return <span style={{ fontWeight: 400, fontSize: '13.5px', color, letterSpacing: '-0.01em' }}>{Math.round(score)}%</span>
  }
  if (status === 'completed') return <span style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.3)' }}>Scoring…</span>
  return <span style={{ color: 'rgba(0,0,0,0.2)', fontSize: '13px' }}>—</span>
}

function StatusBadge({ status }: { status: string }) {
  const m: Record<string, { color: string; bg: string }> = {
    scheduled:            { color: '#1d4ed8', bg: 'rgba(29,78,216,0.07)' },
    questions_generating: { color: '#92400e', bg: 'rgba(146,64,14,0.07)' },
    questions_ready:      { color: '#3d6b22', bg: 'rgba(61,107,34,0.07)' },
    in_progress:          { color: '#4338ca', bg: 'rgba(67,56,202,0.07)' },
    completed:            { color: 'rgba(0,0,0,0.5)', bg: 'rgba(0,0,0,0.04)' },
    cancelled:            { color: 'rgba(0,0,0,0.35)', bg: 'rgba(0,0,0,0.04)' },
    no_show:              { color: '#dc2626', bg: 'rgba(220,38,38,0.07)' },
  }
  const s = m[status] || { color: 'rgba(0,0,0,0.45)', bg: 'rgba(0,0,0,0.04)' }
  const label = status === 'questions_generating' ? 'Preparing' : status === 'questions_ready' ? 'Ready' : status.replace(/_/g, ' ')
  return (
    <span style={{ fontWeight: 400, fontSize: '10px', letterSpacing: '0.04em', textTransform: 'uppercase', color: s.color, background: s.bg, padding: '3px 8px', border: `1px solid ${s.color}20` }}>
      {label}
    </span>
  )
}

const DECISION_OPTIONS = [
  { value: 'pending',    label: 'Pending',    color: 'rgba(0,0,0,0.45)', bg: 'rgba(0,0,0,0.03)' },
  { value: 'in_review',  label: 'In review',  color: '#1d4ed8', bg: 'rgba(29,78,216,0.06)' },
  { value: 'in_process', label: 'In process', color: '#92400e', bg: 'rgba(146,64,14,0.06)' },
  { value: 'accepted',   label: 'Accepted',   color: '#3d6b22', bg: 'rgba(61,107,34,0.06)' },
  { value: 'rejected',   label: 'Rejected',   color: '#dc2626', bg: 'rgba(220,38,38,0.06)' },
]

function DecisionSelect({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (v: string) => void }) {
  const cur = DECISION_OPTIONS.find(o => o.value === value) || DECISION_OPTIONS[0]
  return (
    <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}
      style={{
        fontSize: '11px', fontWeight: 400, padding: '4px 10px',
        color: cur.color, background: cur.bg,
        border: `1px solid ${cur.color}30`, cursor: 'pointer', outline: 'none',
        fontFamily: "'Switzer', 'Inter', sans-serif", opacity: disabled ? 0.5 : 1,
      }}>
      {DECISION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

/**
 * JD ↔ resume fit cell. Score + mini bar + verdict; hover shows the AI's
 * one-liner, matched skills and gaps. "AI pick" flag on strong fits so the
 * recruiter's eye lands on who to fast-track — the decision stays manual.
 */
function JdFitCell({ score, match, ragStatus }: { score?: number | null; match?: any; ragStatus?: string }) {
  if (score == null) {
    if (ragStatus === 'building') return <span style={{ fontWeight: 300, fontSize: '11px', color: '#92400e' }}>Parsing…</span>
    if (ragStatus === 'ready') return <span style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.35)' }}>Not scored</span>
    return <span title="No resume uploaded — JD matching needs a parsed resume" style={{ color: 'rgba(0,0,0,0.2)', fontSize: '12px' }}>—</span>
  }
  const color = score >= 75 ? '#3d6b22' : score >= 50 ? '#92400e' : '#dc2626'
  const strong = (match?.verdict === 'strong_fit') || score >= 80
  const tip = [
    match?.one_liner,
    match?.matched_skills?.length ? `Matches: ${match.matched_skills.slice(0, 8).join(', ')}` : '',
    match?.gaps?.length ? `Gaps: ${match.gaps.slice(0, 4).join(', ')}` : '',
  ].filter(Boolean).join('\n')
  return (
    <div title={tip} style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '3px', cursor: 'help' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
        <span style={{ fontWeight: 400, fontSize: '13px', color, letterSpacing: '-0.01em' }}>{Math.round(score)}</span>
        {strong && (
          <span style={{ fontSize: '8.5px', fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '1px 5px', background: '#cae8a6', color: '#1f3d0f' }}>
            AI pick
          </span>
        )}
      </span>
      <span style={{ width: '44px', height: '3px', background: 'rgba(0,0,0,0.06)', display: 'block' }}>
        <span style={{ width: `${Math.min(100, score)}%`, height: '100%', background: color, display: 'block' }} />
      </span>
    </div>
  )
}

function RecBadge({ rec }: { rec: string }) {
  const m: Record<string, { label: string; color: string; bg: string }> = {
    strong_hire: { label: 'Strong hire', color: '#3d6b22', bg: 'rgba(202,232,166,0.2)' },
    hire:        { label: 'Hire',        color: '#3d6b22', bg: 'rgba(202,232,166,0.12)' },
    maybe:       { label: 'Consider',    color: '#92400e', bg: 'rgba(251,191,36,0.1)' },
    no_hire:     { label: 'No hire',     color: '#dc2626', bg: 'rgba(220,38,38,0.07)' },
  }
  const r = m[rec] || { label: rec, color: 'rgba(0,0,0,0.5)', bg: 'rgba(0,0,0,0.04)' }
  return (
    <span style={{ fontWeight: 400, fontSize: '10px', letterSpacing: '0.03em', color: r.color, background: r.bg, padding: '3px 8px', border: `1px solid ${r.color}20` }}>
      {r.label}
    </span>
  )
}
