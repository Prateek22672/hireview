'use client'
/**
 * Candidates — the recruiter's talent pool.
 *
 * Candidates are NOT added manually here. They arrive through the two real
 * pipelines, complete with resumes:
 *   1. Public job applications (/jobs → Apply, resume attached)
 *   2. Bulk resume import (drop a folder of PDFs)
 * Each resume is parsed locally (instant fields) then deep-processed by the
 * resume-intelligence pipeline (LLM structuring → chunking) in the background —
 * status shown per candidate below.
 */
import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { candidatesApi } from '@/lib/api'
import Link from 'next/link'
import { Users, Loader2, FileText, X, Search, Upload } from 'lucide-react'
import { format } from 'date-fns'
import { TableSkeleton } from '@/components/Loading'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

export default function CandidatesPage() {
  const [searchTerm, setSearchTerm] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['candidates'],
    queryFn: candidatesApi.list,
    // Poll briefly while any resume intelligence is still building
    refetchInterval: (q) => {
      const list = (q.state.data as any)?.data || []
      return list.some((c: any) => c.rag_status === 'building') ? 6000 : false
    },
  })
  const rawCandidates: any[] = data?.data || []
  const candidates = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) return rawCandidates
    return rawCandidates.filter(c => {
      const hay = [c.full_name, c.email, c.phone, ...(c.skills || [])].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(term)
    })
  }, [rawCandidates, searchTerm])

  return (
    <div style={{ ...sw, padding: 'clamp(20px, 4vw, 40px) clamp(16px, 4vw, 48px)', maxWidth: '1280px', background: '#fff' }}>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '32px', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '6px' }}>
            Candidates
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>
            {candidates.length}{searchTerm ? ` of ${rawCandidates.length}` : ''} total · auto-created from applications &amp; bulk imports
          </p>
        </div>
        <Link href="/recruiter/interviews/bulk"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
          <Upload style={{ width: '13px', height: '13px' }} /> Bulk import resumes
        </Link>
      </div>

      {/* Search */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', border: thinBorder, marginBottom: '16px', background: '#fff' }}>
        <Search style={{ width: '14px', height: '14px', color: 'rgba(0,0,0,0.35)', flexShrink: 0 }} />
        <input
          value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
          placeholder="Search by name, email, phone, or skill…"
          style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontFamily: "'Switzer', 'Inter', sans-serif", fontSize: '13px', fontWeight: 300, color: '#000' }}
        />
        {searchTerm && (
          <button onClick={() => setSearchTerm('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.35)', display: 'flex', padding: 0 }}>
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        )}
      </div>

      {isLoading ? (
        <div style={{ border: thinBorder }}><TableSkeleton rows={5} cols={6} /></div>
      ) : candidates.length === 0 ? (
        <div style={{ border: '1px dashed rgba(0,0,0,0.12)', padding: '64px 24px', textAlign: 'center' }}>
          <Users style={{ width: '32px', height: '32px', color: 'rgba(0,0,0,0.18)', margin: '0 auto 14px' }} />
          <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', marginBottom: '6px' }}>No candidates yet</p>
          <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.45)', marginBottom: '16px' }}>
            Candidates appear here automatically when they apply to your public jobs, or when you bulk-import resumes.
          </p>
          <Link href="/recruiter/interviews/bulk"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#000', fontSize: '12.5px', fontWeight: 400, textDecoration: 'underline', textUnderlineOffset: '3px' }}>
            Bulk-import resumes now
          </Link>
        </div>
      ) : (
        <div style={{ border: thinBorder, background: '#fff', overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: thinBorder, background: 'rgba(0,0,0,0.02)' }}>
                {['Name', 'Email', 'Skills', 'Experience', 'Resume', 'Added'].map(h => (
                  <th key={h} style={{ ...lbl, padding: '12px 16px', textAlign: 'left', fontWeight: 500 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {candidates.map((c: any) => (
                <tr key={c.id} style={{ borderBottom: thinBorder }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'rgba(0,0,0,0.015)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{
                        width: '28px', height: '28px', background: 'rgba(0,0,0,0.04)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: '#000', fontWeight: 400, fontSize: '11px', flexShrink: 0,
                      }}>
                        {c.full_name[0]?.toUpperCase()}
                      </div>
                      <span style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>{c.full_name}</span>
                    </div>
                  </td>
                  <td style={{ padding: '12px 16px', fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.55)' }}>{c.email}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {(c.skills || []).slice(0, 3).map((s: string) => (
                        <span key={s} style={{ fontSize: '10px', fontWeight: 400, padding: '2px 7px', background: 'rgba(202,232,166,0.18)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.15)' }}>
                          {s}
                        </span>
                      ))}
                      {(c.skills || []).length > 3 && (
                        <span style={{ fontSize: '10.5px', color: 'rgba(0,0,0,0.35)' }}>+{c.skills.length - 3}</span>
                      )}
                    </div>
                  </td>
                  <td style={{ padding: '12px 16px', fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.55)' }}>
                    {c.experience_years ? `${c.experience_years} yrs` : '—'}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {c.resume_url || c.rag_status === 'ready' || c.rag_status === 'building' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '10.5px', fontWeight: 400, padding: '3px 8px', background: 'rgba(202,232,166,0.18)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.15)' }}>
                          <FileText style={{ width: '10px', height: '10px' }} /> Uploaded
                        </span>
                        {/* Resume intelligence status — the deep-parsed brain the interviewer uses */}
                        {c.rag_status === 'ready' && (
                          <span title="Resume parsed, chunked and ready — the AI interviewer and JD matcher can use it."
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '9.5px', fontWeight: 500, letterSpacing: '0.05em', textTransform: 'uppercase', padding: '2px 7px', background: 'rgba(61,107,34,0.08)', color: '#3d6b22' }}>
                            <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#3d6b22' }} /> Intelligence ready
                          </span>
                        )}
                        {c.rag_status === 'building' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '9.5px', fontWeight: 500, letterSpacing: '0.05em', textTransform: 'uppercase', padding: '2px 7px', background: 'rgba(146,64,14,0.07)', color: '#92400e' }}>
                            <Loader2 style={{ width: '9px', height: '9px', animation: 'spin 0.8s linear infinite' }} /> Analysing
                          </span>
                        )}
                      </div>
                    ) : (
                      <span style={{ fontSize: '11px', color: 'rgba(0,0,0,0.3)' }}>No resume</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px', fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.4)' }}>
                    {format(new Date(c.created_at), 'MMM d, yyyy')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
