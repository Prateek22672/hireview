'use client'
/**
 * Public job board. Anyone (logged-in or not) can browse open positions.
 * No auth required — that's the whole point. The recruiter creates a job
 * with `is_publicly_listed = true` and it shows up here in real time.
 */
import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { publicApi } from '@/lib/api'
import { Search, Briefcase, Clock, ArrowRight, X, Sparkles } from 'lucide-react'
import { CardSkeleton } from '@/components/Loading'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

export default function PublicJobsPage() {
  const [searchTerm, setSearchTerm] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['public-jobs'],
    queryFn: () => publicApi.jobs().then(r => r.data as any[]),
  })
  const allJobs: any[] = data || []

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) return allJobs
    return allJobs.filter(j => {
      const hay = [j.title, j.department, j.company, j.description, ...(j.interview_topics || [])]
        .filter(Boolean).join(' ').toLowerCase()
      return hay.includes(term)
    })
  }, [allJobs, searchTerm])

  return (
    <div style={{ ...sw, minHeight: '100vh', background: '#fff' }}>

      {/* Sticky nav */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 50, background: 'rgba(255,255,255,0.92)',
        backdropFilter: 'blur(8px)', borderBottom: thinBorder,
      }}>
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none' }}>
            <span style={{ fontWeight: 500, fontSize: '17px', letterSpacing: '-0.02em', color: '#000' }}>HireView</span>
            <div style={{ width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%' }} />
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <Link href="/auth/login" style={{ fontSize: '13px', fontWeight: 300, color: 'rgba(0,0,0,0.55)', textDecoration: 'none' }}>
              Sign in
            </Link>
            <Link href="/auth/register"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '6px',
                padding: '8px 16px', background: '#000', color: '#fff',
                fontSize: '13px', fontWeight: 400, textDecoration: 'none',
              }}>
              Hire on HireView <ArrowRight style={{ width: '13px', height: '13px' }} />
            </Link>
          </div>
        </div>
      </nav>

      {/* Header */}
      <header style={{ maxWidth: '1100px', margin: '0 auto', padding: '64px 24px 40px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', background: 'rgba(202,232,166,0.22)', color: '#3d6b22', fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '20px' }}>
          <Sparkles style={{ width: '11px', height: '11px' }} /> Open positions
        </div>
        <h1 style={{ fontWeight: 300, fontSize: 'clamp(2.2rem, 5vw, 4rem)', letterSpacing: '-0.04em', color: '#000', lineHeight: 1.05, marginBottom: '14px' }}>
          Find a role.<br />
          Interview today<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: 'clamp(13px, 1.5vw, 16px)', color: 'rgba(0,0,0,0.55)', maxWidth: '600px', lineHeight: 1.6 }}>
          Every position here uses an AI interview that adapts to your resume.
          Apply with your email, take the interview when you're ready, hear back fast.
        </p>
      </header>

      {/* Search */}
      <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '0 24px 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 18px', border: thinBorder, background: '#fff' }}>
          <Search style={{ width: '15px', height: '15px', color: 'rgba(0,0,0,0.4)', flexShrink: 0 }} />
          <input
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search by title, company, skill or topic…"
            style={{
              flex: 1, border: 'none', outline: 'none', background: 'transparent',
              fontFamily: "'Switzer', 'Inter', sans-serif",
              fontSize: '14px', fontWeight: 300, color: '#000',
            }}
          />
          {searchTerm && (
            <button onClick={() => setSearchTerm('')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.35)', display: 'flex', padding: 0 }}>
              <X style={{ width: '14px', height: '14px' }} />
            </button>
          )}
        </div>
        <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.4)', marginTop: '8px' }}>
          {filtered.length}{searchTerm ? ` of ${allJobs.length}` : ''} positions open
        </p>
      </div>

      {/* List */}
      <main style={{ maxWidth: '1100px', margin: '0 auto', padding: '0 24px 80px' }}>
        {isLoading ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }}>
            {[1, 2, 3, 4, 5, 6].map(i => <CardSkeleton key={i} height="80px" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ border: '1px dashed rgba(0,0,0,0.12)', padding: '64px 24px', textAlign: 'center' }}>
            <Briefcase style={{ width: '32px', height: '32px', color: 'rgba(0,0,0,0.18)', margin: '0 auto 14px' }} />
            <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', marginBottom: '6px' }}>
              {searchTerm ? 'No positions match your search' : 'No open positions right now'}
            </p>
            <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.45)' }}>
              {searchTerm ? 'Try a different keyword, or clear the search.' : 'Check back soon — new roles are added frequently.'}
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '12px' }}>
            {filtered.map(job => <JobCard key={job.id} job={job} />)}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer style={{ borderTop: thinBorder, padding: '32px 24px', textAlign: 'center' }}>
        <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.4)' }}>
          Hiring? <Link href="/auth/register" style={{ color: '#000', fontWeight: 400, textDecoration: 'underline' }}>Post a position on HireView</Link> — your first interview is free.
        </p>
      </footer>
    </div>
  )
}

function JobCard({ job }: { job: any }) {
  return (
    <Link href={`/jobs/${job.id}`}
      style={{
        display: 'block', textDecoration: 'none',
        border: thinBorder, padding: '20px', background: '#fff',
        transition: 'border-color 0.15s, transform 0.15s',
      }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#000'; e.currentTarget.style.transform = 'translateY(-2px)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.08)'; e.currentTarget.style.transform = 'translateY(0)' }}>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '14px' }}>
        <div style={{ width: '32px', height: '32px', background: '#000', color: '#cae8a6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Briefcase style={{ width: '15px', height: '15px' }} />
        </div>
        <span style={{ fontSize: '10px', fontWeight: 400, padding: '3px 8px', background: 'rgba(202,232,166,0.2)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.15)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Hiring
        </span>
      </div>

      <h3 style={{ fontWeight: 400, fontSize: '17px', color: '#000', letterSpacing: '-0.015em', lineHeight: 1.3, marginBottom: '4px' }}>
        {job.title}
      </h3>
      <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.55)', marginBottom: '14px' }}>
        {[job.company, job.department].filter(Boolean).join(' · ') || 'Open position'}
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '14px' }}>
        {(job.interview_topics || []).slice(0, 3).map((t: string) => (
          <span key={t} style={{ fontSize: '10px', fontWeight: 400, padding: '2px 8px', background: 'rgba(0,0,0,0.04)', color: 'rgba(0,0,0,0.7)' }}>
            {t}
          </span>
        ))}
        {(job.interview_topics || []).length > 3 && (
          <span style={{ fontSize: '10.5px', color: 'rgba(0,0,0,0.35)' }}>+{job.interview_topics.length - 3}</span>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 300, color: 'rgba(0,0,0,0.5)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <Clock style={{ width: '11px', height: '11px' }} /> {job.duration_minutes} min · {job.num_questions} questions
        </span>
        <span style={{ color: '#000', fontWeight: 400, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          Apply <ArrowRight style={{ width: '11px', height: '11px' }} />
        </span>
      </div>
    </Link>
  )
}
