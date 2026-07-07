'use client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { interviewsApi, jobsApi, candidatesApi } from '@/lib/api'
import { useAuthStore } from '@/store/auth'
import Link from 'next/link'
import { useMemo } from 'react'
import {
  Briefcase, Users, FileText, Clock, CheckCircle2, Plus,
  Upload, TrendingUp, ArrowUpRight, Calendar, AlertTriangle,
} from 'lucide-react'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

export default function RecruiterDashboard() {
  const { user } = useAuthStore()
  const qc = useQueryClient()
  const { data: jobs }       = useQuery({ queryKey: ['jobs'],       queryFn: () => jobsApi.list() })
  const { data: interviews } = useQuery({ queryKey: ['interviews'], queryFn: () => interviewsApi.list() })
  const { data: candidates } = useQuery({ queryKey: ['candidates'], queryFn: () => candidatesApi.list() })

  // Warm sibling query caches in the background so the user clicking into Interviews
  // or Candidates sees data instantly instead of a 5s spinner. All three queries are
  // already requested above for the dashboard itself, so this is essentially free.
  useEffect(() => {
    qc.prefetchQuery({ queryKey: ['interviews'], queryFn: () => interviewsApi.list(), staleTime: 60_000 })
    qc.prefetchQuery({ queryKey: ['jobs'],       queryFn: () => jobsApi.list(),       staleTime: 60_000 })
    qc.prefetchQuery({ queryKey: ['candidates'], queryFn: () => candidatesApi.list(), staleTime: 60_000 })
  }, [qc])

  const allInterviews = interviews?.data || []
  const completed  = allInterviews.filter((i: any) => i.status === 'completed')
  const inProgress = allInterviews.filter((i: any) => i.status === 'in_progress')
  const scheduled  = allInterviews.filter((i: any) => i.status === 'scheduled')
  const preparing  = allInterviews.filter((i: any) => i.status === 'questions_generating' || i.status === 'questions_ready')

  const insights = useMemo(() => {
    const c = completed
    const withScore = c.filter((i: any) => i.overall_score != null)
    const avgScore = withScore.length ? Math.round(withScore.reduce((s: number, i: any) => s + i.overall_score, 0) / withScore.length) : 0
    return {
      avgScore,
      strongHires: c.filter((i: any) => i.ai_recommendation === 'strong_hire').length,
      hires: c.filter((i: any) => i.ai_recommendation === 'hire').length,
      considers: c.filter((i: any) => i.ai_recommendation === 'maybe').length,
      noHires: c.filter((i: any) => i.ai_recommendation === 'no_hire').length,
      integrityFlagged: c.filter((i: any) => i.integrity_score != null && i.integrity_score < 60).length,
      pendingDecisions: allInterviews.filter((i: any) => i.status === 'completed' && (!i.hire_decision || i.hire_decision === 'pending')).length,
    }
  }, [allInterviews, completed])

  const recentInterviews = [...allInterviews]
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 6)

  // AI's strongest resume↔JD fits — the "who should I look at first" panel.
  const topFits = useMemo(() =>
    allInterviews
      .filter((i: any) => i.jd_match_score != null)
      .sort((a: any, b: any) => b.jd_match_score - a.jd_match_score)
      .slice(0, 5),
    [allInterviews])

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div style={{ ...sw, padding: 'clamp(20px, 4vw, 40px) clamp(16px, 4vw, 48px)', maxWidth: '1280px', background: '#fff' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '40px', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <p style={{ ...lbl, marginBottom: '8px' }}>{greeting}</p>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 3.5vw, 3rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.05 }}>
            {user?.full_name?.split(' ')[0] || 'there'}<span style={{ color: '#cae8a6' }}>.</span>
          </h1>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Link href="/recruiter/interviews/bulk"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', border: thinBorder, color: '#000', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
            <Upload style={{ width: '13px', height: '13px' }} /> Bulk import
          </Link>
          <Link href="/recruiter/jobs/new"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
            <Plus style={{ width: '13px', height: '13px' }} /> New job
          </Link>
        </div>
      </div>

      {/* Top stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: '12px', marginBottom: '16px' }}>
        <StatCard label="Active jobs"  value={jobs?.data?.length || 0}        icon={<Briefcase style={{ width: '15px', height: '15px' }} />} href="/recruiter/jobs" />
        <StatCard label="Candidates"   value={candidates?.data?.length || 0}  icon={<Users style={{ width: '15px', height: '15px' }} />}      href="/recruiter/candidates" />
        <StatCard label="Completed"    value={completed.length}                icon={<CheckCircle2 style={{ width: '15px', height: '15px' }} />} />
        <StatCard label="In progress"  value={inProgress.length + preparing.length} icon={<Clock style={{ width: '15px', height: '15px' }} />}
          sub={preparing.length ? `${preparing.length} preparing` : undefined} />
      </div>

      {/* Insights */}
      {completed.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: '12px', marginBottom: '32px' }}>
          <InsightTile icon={<TrendingUp style={{ width: '13px', height: '13px' }} />} label="Avg score" value={`${insights.avgScore}%`} color={insights.avgScore >= 65 ? '#3d6b22' : '#92400e'} />
          <InsightTile icon={<CheckCircle2 style={{ width: '13px', height: '13px' }} />} label="Strong hires" value={String(insights.strongHires)} color="#3d6b22" />
          <InsightTile icon={<AlertTriangle style={{ width: '13px', height: '13px' }} />} label="Integrity flags" value={String(insights.integrityFlagged)} color={insights.integrityFlagged > 0 ? '#dc2626' : 'rgba(0,0,0,0.4)'} />
          <InsightTile icon={<Calendar style={{ width: '13px', height: '13px' }} />} label="Awaiting decision" value={String(insights.pendingDecisions)} color={insights.pendingDecisions > 0 ? '#92400e' : 'rgba(0,0,0,0.4)'} href="/recruiter/interviews" />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr]" style={{ gap: '16px' }}>

        {/* Recent interviews */}
        <section style={{ border: thinBorder, background: '#fff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', borderBottom: thinBorder }}>
            <p style={lbl}>Recent interviews</p>
            <Link href="/recruiter/interviews"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#000', fontSize: '12px', fontWeight: 300, textDecoration: 'none' }}>
              View all <ArrowUpRight style={{ width: '11px', height: '11px' }} />
            </Link>
          </div>
          <div style={{ padding: '8px 16px' }}>
            {recentInterviews.length === 0 ? (
              <EmptyState />
            ) : recentInterviews.map((iv: any) => (
              <Link key={iv.id}
                href={iv.status === 'completed' ? `/recruiter/reports/${iv.id}` : `/interview/${iv.id}`}
                target={iv.status === 'completed' ? undefined : '_blank'}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 8px', borderBottom: thinBorder, textDecoration: 'none', transition: 'background 0.15s' }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(0,0,0,0.015)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                <div style={{
                  width: '32px', height: '32px', background: 'rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#000', fontWeight: 400, fontSize: '12px', flexShrink: 0,
                }}>
                  {iv.candidate_profile?.full_name?.[0]?.toUpperCase() || '?'}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontWeight: 400, fontSize: '13px', color: '#000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{iv.candidate_profile?.full_name || 'Unknown'}</p>
                  <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{iv.job?.title || 'Position'}</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                  {iv.ai_recommendation && <RecPill rec={iv.ai_recommendation} />}
                  {iv.overall_score != null && (
                    <span style={{ fontWeight: 400, fontSize: '13px', color: iv.overall_score >= 75 ? '#3d6b22' : iv.overall_score >= 50 ? '#92400e' : '#dc2626' }}>
                      {Math.round(iv.overall_score)}%
                    </span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Sidebar */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <section style={{ border: thinBorder }}>
            <div style={{ padding: '14px 20px', borderBottom: thinBorder }}><p style={lbl}>Quick actions</p></div>
            <div style={{ padding: '8px' }}>
              <QuickAction href="/recruiter/interviews/bulk" icon={<Upload style={{ width: '13px', height: '13px' }} />} label="Bulk import resumes" accent />
              <QuickAction href="/recruiter/jobs/new"        icon={<Plus style={{ width: '13px', height: '13px' }} />}   label="Create job position" />
              <QuickAction href="/recruiter/interviews"      icon={<FileText style={{ width: '13px', height: '13px' }} />} label="Single interview" />
              <QuickAction href="/recruiter/candidates"      icon={<Users style={{ width: '13px', height: '13px' }} />}    label="Browse candidates" />
            </div>
          </section>

          {/* Best JD fits — the AI's shortlist suggestion. Decision stays manual. */}
          {topFits.length > 0 && (
            <section style={{ border: thinBorder }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: thinBorder }}>
                <p style={lbl}>Best JD fits · AI suggested</p>
                <Link href="/recruiter/interviews" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#000', fontSize: '11px', fontWeight: 300, textDecoration: 'none' }}>
                  All <ArrowUpRight style={{ width: '10px', height: '10px' }} />
                </Link>
              </div>
              <div style={{ padding: '8px' }}>
                {topFits.map((iv: any) => {
                  const score = Math.round(iv.jd_match_score)
                  const color = score >= 75 ? '#3d6b22' : score >= 50 ? '#92400e' : '#dc2626'
                  return (
                    <Link key={iv.id} href={iv.status === 'completed' ? `/recruiter/reports/${iv.id}` : '/recruiter/interviews'}
                      title={iv.jd_match?.one_liner || ''}
                      style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 12px', textDecoration: 'none', transition: 'background 0.15s' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(0,0,0,0.02)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ fontWeight: 400, fontSize: '12.5px', color: '#000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {iv.candidate_profile?.full_name || 'Unknown'}
                        </p>
                        <div style={{ height: '3px', background: 'rgba(0,0,0,0.05)', marginTop: '5px' }}>
                          <div style={{ height: '100%', width: `${Math.min(100, score)}%`, background: color }} />
                        </div>
                      </div>
                      <span style={{ fontWeight: 400, fontSize: '13px', color, flexShrink: 0 }}>{score}</span>
                    </Link>
                  )
                })}
              </div>
            </section>
          )}

          <section style={{ border: thinBorder }}>
            <div style={{ padding: '14px 20px', borderBottom: thinBorder }}><p style={lbl}>Pipeline</p></div>
            <div style={{ padding: '20px' }}>
              <PipelineBar items={[
                { label: 'Scheduled',  count: scheduled.length,  color: '#1d4ed8' },
                { label: 'Preparing',  count: preparing.length,  color: '#92400e' },
                { label: 'In progress', count: inProgress.length, color: '#4338ca' },
                { label: 'Completed',  count: completed.length,  color: '#3d6b22' },
              ]} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}

function StatCard({ label, value, icon, sub, href }: { label: string; value: number | string; icon: React.ReactNode; sub?: string; href?: string }) {
  const inner = (
    <div style={{
      border: thinBorder, padding: '20px', background: '#fff',
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px',
      transition: 'border-color 0.15s', minHeight: '92px',
    }}>
      <div style={{ minWidth: 0 }}>
        <p style={{ fontWeight: 300, fontSize: '2rem', letterSpacing: '-0.035em', color: '#000', lineHeight: 1, marginBottom: '4px' }}>{value}</p>
        <p style={{ ...lbl, marginTop: '8px' }}>{label}</p>
        {sub && <p style={{ fontWeight: 300, fontSize: '10.5px', color: '#92400e', marginTop: '6px' }}>{sub}</p>}
      </div>
      <div style={{
        width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#000', color: '#cae8a6', flexShrink: 0,
      }}>
        {icon}
      </div>
    </div>
  )
  return href ? <Link href={href} style={{ textDecoration: 'none' }}>{inner}</Link> : inner
}

function InsightTile({ icon, label, value, color, href }: { icon: React.ReactNode; label: string; value: string; color: string; href?: string }) {
  const inner = (
    <div style={{ border: thinBorder, padding: '14px 18px', background: '#fff', display: 'flex', alignItems: 'center', gap: '12px' }}>
      <div style={{ color, display: 'flex', flexShrink: 0 }}>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <p style={{ fontWeight: 400, fontSize: '15px', color: '#000', letterSpacing: '-0.01em', lineHeight: 1.1 }}>{value}</p>
        <p style={{ fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.4)', marginTop: '3px' }}>{label}</p>
      </div>
    </div>
  )
  return href ? <Link href={href} style={{ textDecoration: 'none' }}>{inner}</Link> : inner
}

function QuickAction({ href, icon, label, accent }: { href: string; icon: React.ReactNode; label: string; accent?: boolean }) {
  return (
    <Link href={href}
      style={{
        display: 'flex', alignItems: 'center', gap: '10px',
        padding: '10px 14px', textDecoration: 'none',
        fontWeight: accent ? 400 : 300, fontSize: '12.5px',
        color: accent ? '#3d6b22' : 'rgba(0,0,0,0.7)',
        background: accent ? 'rgba(202,232,166,0.18)' : 'transparent',
        transition: 'background 0.15s',
      }}
      onMouseEnter={e => { if (!accent) e.currentTarget.style.background = 'rgba(0,0,0,0.025)' }}
      onMouseLeave={e => { if (!accent) e.currentTarget.style.background = 'transparent' }}>
      {icon} {label}
    </Link>
  )
}

function PipelineBar({ items }: { items: { label: string; count: number; color: string }[] }) {
  const total = items.reduce((s, i) => s + i.count, 0) || 1
  return (
    <>
      <div style={{ display: 'flex', height: '4px', background: 'rgba(0,0,0,0.05)', marginBottom: '16px', overflow: 'hidden' }}>
        {items.map(i => (
          <div key={i.label} style={{ background: i.color, width: `${(i.count / total) * 100}%` }} />
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {items.map(i => (
          <div key={i.label} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px', fontWeight: 300 }}>
            <div style={{ width: '6px', height: '6px', background: i.color, flexShrink: 0 }} />
            <span style={{ color: 'rgba(0,0,0,0.55)', flex: 1 }}>{i.label}</span>
            <span style={{ color: '#000', fontWeight: 400 }}>{i.count}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function RecPill({ rec }: { rec: string }) {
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

function EmptyState() {
  return (
    <div style={{ textAlign: 'center', padding: '40px 20px', color: 'rgba(0,0,0,0.4)' }}>
      <FileText style={{ width: '32px', height: '32px', margin: '0 auto 12px', opacity: 0.3 }} />
      <p style={{ fontWeight: 300, fontSize: '13px', marginBottom: '12px' }}>No interviews yet.</p>
      <Link href="/recruiter/interviews/bulk" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#000', fontSize: '12px', fontWeight: 400, textDecoration: 'none' }}>
        Bulk-import resumes <ArrowUpRight style={{ width: '11px', height: '11px' }} />
      </Link>
    </div>
  )
}
