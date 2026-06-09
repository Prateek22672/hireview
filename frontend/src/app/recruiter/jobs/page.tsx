'use client'
import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { jobsApi } from '@/lib/api'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { Plus, Briefcase, Edit, Trash2, Users, Search, X, Globe, Lock, Copy } from 'lucide-react'
import toast2 from 'react-hot-toast'
import { format } from 'date-fns'
import { GridSkeleton } from '@/components/Loading'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

export default function JobsPage() {
  const qc = useQueryClient()
  const [searchTerm, setSearchTerm] = useState('')
  const { data, isLoading } = useQuery({ queryKey: ['jobs'], queryFn: jobsApi.list })
  const deactivate = useMutation({
    mutationFn: (id: string) => jobsApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['jobs'] }); toast.success('Job deactivated') },
  })

  const rawJobs: any[] = data?.data || []
  const jobs = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) return rawJobs
    return rawJobs.filter(j => {
      const hay = [j.title, j.department, j.difficulty_level, ...(j.interview_topics || [])].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(term)
    })
  }, [rawJobs, searchTerm])

  return (
    <div style={{ ...sw, padding: '40px 48px', maxWidth: '1280px', background: '#fff' }}>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '40px', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '6px' }}>
            Positions
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>
            {jobs.length}{searchTerm ? ` of ${rawJobs.length}` : ''} active
          </p>
        </div>
        <Link href="/recruiter/jobs/new"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
          <Plus style={{ width: '13px', height: '13px' }} /> New position
        </Link>
      </div>

      {/* Search */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', border: thinBorder, marginBottom: '16px', background: '#fff' }}>
        <Search style={{ width: '14px', height: '14px', color: 'rgba(0,0,0,0.35)', flexShrink: 0 }} />
        <input
          value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
          placeholder="Search by title, department, or topic…"
          style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontFamily: "'Switzer', 'Inter', sans-serif", fontSize: '13px', fontWeight: 300, color: '#000' }}
        />
        {searchTerm && (
          <button onClick={() => setSearchTerm('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.35)', display: 'flex', padding: 0 }}>
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        )}
      </div>

      {isLoading ? (
        <GridSkeleton count={6} columns={3} />
      ) : jobs.length === 0 ? (
        <div style={{ border: '1px dashed rgba(0,0,0,0.12)', padding: '64px 24px', textAlign: 'center' }}>
          <Briefcase style={{ width: '32px', height: '32px', color: 'rgba(0,0,0,0.18)', margin: '0 auto 14px' }} />
          <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', marginBottom: '6px' }}>No job positions yet</p>
          <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.45)', marginBottom: '20px' }}>
            Create your first position to start interviewing candidates.
          </p>
          <Link href="/recruiter/jobs/new"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
            <Plus style={{ width: '13px', height: '13px' }} /> Create first job
          </Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }}>
          {jobs.map((job: any) => (
            <div key={job.id} style={{ border: thinBorder, padding: '20px', background: '#fff', transition: 'border-color 0.15s' }}
              onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(0,0,0,0.18)')}
              onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(0,0,0,0.08)')}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '32px', height: '32px', background: '#000', color: '#cae8a6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Briefcase style={{ width: '15px', height: '15px' }} />
                  </div>
                  {job.is_publicly_listed ? (
                    <span title="Listed publicly at /jobs"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 7px', background: 'rgba(202,232,166,0.22)', color: '#3d6b22', fontSize: '9.5px', fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase', border: '1px solid rgba(61,107,34,0.15)' }}>
                      <Globe style={{ width: '9px', height: '9px' }} /> Public
                    </span>
                  ) : (
                    <span title="Not publicly listed — invite only"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 7px', background: 'rgba(0,0,0,0.04)', color: 'rgba(0,0,0,0.55)', fontSize: '9.5px', fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                      <Lock style={{ width: '9px', height: '9px' }} /> Private
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {job.is_publicly_listed && (
                    <button onClick={() => {
                      const url = `${window.location.origin}/jobs/${job.id}`
                      navigator.clipboard.writeText(url)
                      toast2.success('Public link copied')
                    }} title="Copy public link"
                      style={{ padding: '4px', background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.3)', display: 'flex', transition: 'color 0.15s' }}
                      onMouseEnter={e => (e.currentTarget.style.color = '#000')}
                      onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.3)')}>
                      <Copy style={{ width: '13px', height: '13px' }} />
                    </button>
                  )}
                  <Link href={`/recruiter/jobs/${job.id}/edit`}
                    style={{ padding: '4px', color: 'rgba(0,0,0,0.3)', display: 'flex', transition: 'color 0.15s' }}
                    onMouseEnter={e => (e.currentTarget.style.color = '#000')}
                    onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.3)')}>
                    <Edit style={{ width: '13px', height: '13px' }} />
                  </Link>
                  <button onClick={() => deactivate.mutate(job.id)}
                    style={{ padding: '4px', background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.3)', display: 'flex', transition: 'color 0.15s' }}
                    onMouseEnter={e => (e.currentTarget.style.color = '#dc2626')}
                    onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.3)')}>
                    <Trash2 style={{ width: '13px', height: '13px' }} />
                  </button>
                </div>
              </div>
              <h3 style={{ fontWeight: 400, fontSize: '15px', color: '#000', letterSpacing: '-0.01em', marginBottom: '4px' }}>{job.title}</h3>
              <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginBottom: '14px' }}>
                {job.department || 'No department'}
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '14px' }}>
                {(job.interview_topics || []).slice(0, 3).map((t: string) => (
                  <span key={t} style={{ fontSize: '10px', fontWeight: 400, padding: '2px 8px', background: 'rgba(202,232,166,0.18)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.15)' }}>
                    {t}
                  </span>
                ))}
                {(job.interview_topics || []).length > 3 && (
                  <span style={{ fontSize: '10px', color: 'rgba(0,0,0,0.4)', padding: '2px 4px' }}>
                    +{job.interview_topics.length - 3}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', fontWeight: 300, color: 'rgba(0,0,0,0.4)' }}>
                <span>{job.difficulty_level} · {job.duration_minutes}m · {job.num_questions} Qs</span>
                <span>{format(new Date(job.created_at), 'MMM d')}</span>
              </div>

              <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: thinBorder }}>
                <Link href={`/recruiter/interviews?job_id=${job.id}`}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', width: '100%', fontSize: '11.5px', fontWeight: 400, color: '#000', textDecoration: 'none' }}>
                  <Users style={{ width: '12px', height: '12px' }} /> View interviews →
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
