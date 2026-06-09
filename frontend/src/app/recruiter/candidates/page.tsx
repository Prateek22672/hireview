'use client'
import { useState, useCallback, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { candidatesApi } from '@/lib/api'
import { useDropzone } from 'react-dropzone'
import toast from 'react-hot-toast'
import { Users, Upload, Loader2, FileText, X, Plus, Search } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
import { TableSkeleton } from '@/components/Loading'

const schema = z.object({
  full_name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional(),
  linkedin_url: z.string().optional(),
})

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }
const inputStyle: React.CSSProperties = {
  width: '100%', border: 'none', borderBottom: '1px solid rgba(0,0,0,0.15)',
  padding: '8px 0', fontSize: '13.5px', fontWeight: 300, background: 'transparent',
  outline: 'none', color: '#000', fontFamily: "'Switzer', 'Inter', sans-serif",
}

export default function CandidatesPage() {
  const qc = useQueryClient()
  const [showModal, setShowModal] = useState(false)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [uploadingResume, setUploadingResume] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')

  const { data, isLoading } = useQuery({ queryKey: ['candidates'], queryFn: candidatesApi.list })
  const rawCandidates: any[] = data?.data || []
  const candidates = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) return rawCandidates
    return rawCandidates.filter(c => {
      const hay = [c.full_name, c.email, c.phone, ...(c.skills || [])].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(term)
    })
  }, [rawCandidates, searchTerm])

  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  })

  const create = useMutation({
    mutationFn: (d: any) => candidatesApi.create(d),
    onSuccess: (res) => {
      setCreatedId(res.data.id)
      qc.invalidateQueries({ queryKey: ['candidates'] })
      toast.success('Candidate added — upload their resume next.')
    },
    onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to add candidate'),
  })

  const onDrop = useCallback(async (files: File[]) => {
    if (!createdId || !files[0]) return
    setUploadingResume(true)
    try {
      const res = await candidatesApi.uploadResume(createdId, files[0])
      qc.invalidateQueries({ queryKey: ['candidates'] })
      toast.success(`Resume parsed — ${res.data.skills?.slice(0, 3).join(', ') || 'no skills detected'}`)
      setShowModal(false); reset(); setCreatedId(null)
    } catch {
      toast.error('Resume upload failed')
    } finally {
      setUploadingResume(false)
    }
  }, [createdId, qc, reset])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop, accept: { 'application/pdf': ['.pdf'] }, maxFiles: 1, disabled: !createdId,
  })

  return (
    <div style={{ ...sw, padding: '40px 48px', maxWidth: '1280px', background: '#fff' }}>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '40px', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '6px' }}>
            Candidates
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>
            {candidates.length}{searchTerm ? ` of ${rawCandidates.length}` : ''} total
          </p>
        </div>
        <button onClick={() => setShowModal(true)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', border: 'none', cursor: 'pointer', ...sw }}>
          <Plus style={{ width: '13px', height: '13px' }} /> Add candidate
        </button>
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
          <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.45)' }}>
            Candidates are auto-created when you schedule interviews, or add them manually.
          </p>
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
                    {c.resume_url ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '10.5px', fontWeight: 400, padding: '3px 8px', background: 'rgba(202,232,166,0.18)', color: '#3d6b22', border: '1px solid rgba(61,107,34,0.15)' }}>
                        <FileText style={{ width: '10px', height: '10px' }} /> Uploaded
                      </span>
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

      {/* Add modal */}
      {showModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '16px' }}>
          <div style={{ ...sw, background: '#fff', width: '100%', maxWidth: '440px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px', borderBottom: thinBorder }}>
              <p style={{ fontWeight: 400, fontSize: '15px', color: '#000', letterSpacing: '-0.01em' }}>Add Candidate</p>
              <button onClick={() => { setShowModal(false); reset(); setCreatedId(null) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.4)', display: 'flex' }}>
                <X style={{ width: '16px', height: '16px' }} />
              </button>
            </div>
            <div style={{ padding: '24px' }}>
              {!createdId ? (
                <form onSubmit={handleSubmit(d => create.mutate(d))} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <ModalField label="Full Name *" error={errors.full_name?.message as string}>
                    <input {...register('full_name')} style={inputStyle} placeholder="Jane Smith" />
                  </ModalField>
                  <ModalField label="Email *" error={errors.email?.message as string}>
                    <input {...register('email')} type="email" style={inputStyle} placeholder="jane@example.com" />
                  </ModalField>
                  <ModalField label="Phone">
                    <input {...register('phone')} style={inputStyle} placeholder="+91 98765 43210" />
                  </ModalField>
                  <ModalField label="LinkedIn URL">
                    <input {...register('linkedin_url')} style={inputStyle} placeholder="https://linkedin.com/in/…" />
                  </ModalField>
                  <button type="submit" disabled={create.isPending}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '10px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '13.5px', opacity: create.isPending ? 0.6 : 1 }}>
                    {create.isPending && <Loader2 style={{ width: '13px', height: '13px', animation: 'spin 0.8s linear infinite' }} />}
                    Add Candidate
                  </button>
                </form>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ padding: '10px 12px', background: 'rgba(202,232,166,0.18)', color: '#3d6b22', fontSize: '12px', fontWeight: 400 }}>
                    ✓ Candidate created. Upload their resume for personalized questions.
                  </div>
                  <div {...getRootProps()}
                    style={{
                      border: isDragActive ? '1px dashed #000' : '1px dashed rgba(0,0,0,0.16)',
                      background: isDragActive ? 'rgba(202,232,166,0.08)' : '#fff',
                      padding: '32px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.15s',
                    }}>
                    <input {...getInputProps()} />
                    {uploadingResume ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', color: '#000' }}>
                        <Loader2 style={{ width: '20px', height: '20px', animation: 'spin 0.8s linear infinite' }} />
                        <p style={{ fontSize: '12.5px', fontWeight: 300 }}>Parsing resume…</p>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', color: 'rgba(0,0,0,0.5)' }}>
                        <Upload style={{ width: '24px', height: '24px' }} />
                        <p style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>Drop PDF resume here</p>
                        <p style={{ fontWeight: 300, fontSize: '11.5px' }}>or click to browse</p>
                      </div>
                    )}
                  </div>
                  <button onClick={() => { setShowModal(false); reset(); setCreatedId(null) }}
                    style={{ padding: '10px', background: '#fff', color: 'rgba(0,0,0,0.55)', border: thinBorder, cursor: 'pointer', ...sw, fontWeight: 300, fontSize: '13px' }}>
                    Skip for now
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ModalField({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ ...lbl, display: 'block', marginBottom: '8px' }}>{label}</label>
      {children}
      {error && <p style={{ fontWeight: 300, fontSize: '11.5px', color: '#dc2626', marginTop: '4px' }}>{error}</p>}
    </div>
  )
}
