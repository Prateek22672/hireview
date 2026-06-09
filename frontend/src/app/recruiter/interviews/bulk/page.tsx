'use client'
import { useState, useMemo } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { jobsApi, interviewsApi, candidatesApi } from '@/lib/api'
import toast from 'react-hot-toast'
import {
  ArrowLeft, Upload, FileText, Trash2, Loader2,
  CheckCircle2, AlertTriangle, Download, Plus, Sparkles,
} from 'lucide-react'

type Row = {
  name: string
  email: string
  phone?: string
  resume_text?: string
  skills?: string[]
  experience_years?: number
  _resumeFile?: File
  _parsing?: boolean
  _error?: string
}

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }
const inputStyle: React.CSSProperties = {
  width: '100%', border: 'none', borderBottom: '1px solid rgba(0,0,0,0.14)',
  padding: '9px 0', fontSize: '13.5px', fontWeight: 300, background: 'transparent',
  outline: 'none', color: '#000', fontFamily: "'Switzer', 'Inter', sans-serif",
}

export default function BulkImportPage() {
  const router = useRouter()
  const [jobId, setJobId] = useState('')
  const [csvText, setCsvText] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [results, setResults] = useState<any | null>(null)

  const { data: jobs } = useQuery({ queryKey: ['jobs'], queryFn: jobsApi.list })

  const bulk = useMutation({
    mutationFn: () => interviewsApi.bulkCreate(
      jobId,
      rows.map(r => ({
        email: r.email, name: r.name, phone: r.phone,
        resume_text: r.resume_text, skills: r.skills, experience_years: r.experience_years,
      })) as any,
    ),
    onSuccess: (res) => {
      setResults(res.data)
      toast.success(`Scheduled ${res.data.created} interviews`)
    },
    onError: (err: any) => toast.error(err.response?.data?.detail || 'Bulk import failed'),
  })

  const splitCsvLine = (line: string): string[] => {
    const result: string[] = []
    let cur = ''
    let q = false
    for (const ch of line) {
      if (ch === '"') q = !q
      else if (ch === ',' && !q) { result.push(cur); cur = '' }
      else cur += ch
    }
    result.push(cur)
    return result
  }

  const parseCsv = (text: string): Row[] => {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    if (!lines.length) return []
    const firstLower = lines[0].toLowerCase()
    const hasHeader = firstLower.includes('email')
    const headerCells = hasHeader ? splitCsvLine(lines[0]).map(c => c.toLowerCase()) : null
    const dataLines = hasHeader ? lines.slice(1) : lines
    const idx = (key: string, fallback: number) =>
      headerCells ? headerCells.findIndex(c => c.includes(key)) : fallback
    const emailIdx = idx('email', 1)
    const nameIdx  = idx('name', 0)
    const phoneIdx = idx('phone', 2)

    const out: Row[] = []
    const seen = new Set<string>()
    for (const line of dataLines) {
      const cells = splitCsvLine(line)
      const email = (cells[emailIdx] || '').trim().toLowerCase()
      const name  = (cells[nameIdx]  || '').trim()
      const phone = (cells[phoneIdx] || '').trim()
      const row: Row = { email, name, phone: phone || undefined }
      if (!email || !email.includes('@')) row._error = 'Invalid email'
      else if (!name || name.length < 2)  row._error = 'Missing name'
      else if (seen.has(email))           row._error = 'Duplicate email'
      else seen.add(email)
      out.push(row)
    }
    return out
  }

  const mergeRows = (existing: Row[], added: Row[]): Row[] => {
    const byEmail = new Map(existing.filter(r => r.email).map(r => [r.email, r]))
    const out = [...existing]
    for (const r of added) {
      if (r.email && byEmail.has(r.email)) continue
      out.push(r)
      if (r.email) byEmail.set(r.email, r)
    }
    return out
  }

  const onResumeDrop = async (files: FileList | File[]) => {
    const fileArr = Array.from(files).filter(f => /\.(pdf|docx?)$/i.test(f.name))
    if (!fileArr.length) { toast.error('No PDF/DOCX files found'); return }

    const placeholders: Row[] = fileArr.map(f => ({ name: '', email: '', _resumeFile: f, _parsing: true }))
    const startIdx = rows.length
    setRows(prev => [...prev, ...placeholders])
    toast.success(`Parsing ${fileArr.length} resume${fileArr.length > 1 ? 's' : ''}…`)

    await runConcurrent(fileArr, 4, async (f, i) => {
      try {
        const res = await candidatesApi.parseResume(f)
        const d = res.data || {}
        setRows(prev => {
          const next = [...prev]
          const target = startIdx + i
          if (!next[target]) return prev
          const newRow: Row = {
            name: d.name || '',
            email: d.email || '',
            phone: d.phone || undefined,
            resume_text: d.text_preview || undefined,
            skills: d.skills || [],
            experience_years: d.experience_years || 0,
            _resumeFile: f, _parsing: false,
          }
          if (!newRow.email || !newRow.email.includes('@')) newRow._error = 'No email found in resume'
          else if (!newRow.name) newRow._error = 'No name detected'
          else if (next.some((r, idx) => idx !== target && r.email === newRow.email)) newRow._error = 'Duplicate email'
          next[target] = newRow
          return next
        })
      } catch {
        setRows(prev => {
          const next = [...prev]
          const target = startIdx + i
          if (!next[target]) return prev
          next[target] = { ...next[target], _parsing: false, _error: 'Parse failed' }
          return next
        })
      }
    })
  }

  const applyCsv = () => {
    const parsed = parseCsv(csvText)
    if (!parsed.length) { toast.error('No rows detected'); return }
    setRows(prev => mergeRows(prev, parsed))
    toast.success(`Parsed ${parsed.length} rows`)
  }

  const valid   = useMemo(() => rows.filter(r => !r._error && !r._parsing), [rows])
  const invalid = rows.length - valid.length
  const parsing = useMemo(() => rows.some(r => r._parsing), [rows])

  const exportLinks = () => {
    if (!results) return
    const origin = window.location.origin
    const csv = 'Name,Email,Interview Link\n' +
      results.interviews.map((i: any) => `"${i.name}","${i.email}","${origin}${i.link_path}"`).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `interview-links-${new Date().toISOString().slice(0, 10)}.csv`
    a.click(); URL.revokeObjectURL(url)
  }

  const copyAll = () => {
    if (!results) return
    const origin = window.location.origin
    const text = results.interviews.map((i: any) => `${i.name} — ${origin}${i.link_path}`).join('\n')
    navigator.clipboard.writeText(text)
    toast.success('All links copied')
  }

  // ── Results screen ────────────────────────────────────────────────────────
  if (results) return (
    <div style={{ ...sw, padding: '40px 48px', maxWidth: '700px', background: '#fff' }}>
      <Link href="/recruiter/interviews"
        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 300, color: 'rgba(0,0,0,0.4)', textDecoration: 'none', marginBottom: '32px' }}>
        <ArrowLeft style={{ width: '13px', height: '13px' }} /> Back to interviews
      </Link>
      <div style={{ border: thinBorder, padding: '40px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '20px' }}>
          <div style={{ width: '36px', height: '36px', background: 'rgba(202,232,166,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CheckCircle2 style={{ width: '18px', height: '18px', color: '#3d6b22' }} />
          </div>
          <div>
            <h1 style={{ fontWeight: 300, fontSize: '1.6rem', letterSpacing: '-0.025em', color: '#000', lineHeight: 1.1 }}>
              {results.created} interviews scheduled
            </h1>
            <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.4)', marginTop: '4px' }}>
              {results.skipped > 0 && <span>{results.skipped} skipped</span>}
              {results.errors > 0 && <span> · {results.errors} errored</span>}
            </p>
          </div>
        </div>
        <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.7, marginBottom: '24px' }}>
          Each link is unique to the candidate. Download as a CSV or copy them all and send via your own outreach.
        </p>
        <div style={{ border: thinBorder, background: 'rgba(0,0,0,0.015)', maxHeight: '260px', overflowY: 'auto', marginBottom: '20px' }}>
          {results.interviews.map((i: any) => (
            <div key={i.id} style={{ padding: '10px 14px', borderBottom: thinBorder, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <span style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.7)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {i.name} <span style={{ color: 'rgba(0,0,0,0.3)' }}>·</span> {i.email}
              </span>
              <a href={`${typeof window !== 'undefined' ? window.location.origin : ''}${i.link_path}`} target="_blank" rel="noreferrer"
                style={{ fontSize: '11px', fontWeight: 400, color: '#000', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
                open ↗
              </a>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button onClick={exportLinks}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 16px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '13px' }}>
            <Download style={{ width: '13px', height: '13px' }} /> Download CSV
          </button>
          <button onClick={copyAll}
            style={{ padding: '9px 16px', background: '#fff', color: '#000', border: thinBorder, cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '13px' }}>
            Copy all links
          </button>
          <button onClick={() => { setResults(null); setRows([]); setCsvText('') }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 16px', background: '#fff', color: '#000', border: thinBorder, cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '13px' }}>
            <Plus style={{ width: '13px', height: '13px' }} /> Import another batch
          </button>
        </div>
      </div>
    </div>
  )

  // ── Main flow ─────────────────────────────────────────────────────────────
  return (
    <div style={{ ...sw, padding: '40px 48px', maxWidth: '900px', background: '#fff' }}>

      <Link href="/recruiter/interviews"
        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 300, color: 'rgba(0,0,0,0.4)', textDecoration: 'none', marginBottom: '20px' }}>
        <ArrowLeft style={{ width: '13px', height: '13px' }} /> Back to interviews
      </Link>

      <div style={{ marginBottom: '40px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', background: 'rgba(202,232,166,0.22)', color: '#3d6b22', fontWeight: 500, fontSize: '10px', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '14px' }}>
          <Sparkles style={{ width: '11px', height: '11px' }} /> Bulk import
        </div>
        <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.05, marginBottom: '10px' }}>
          Schedule 100 interviews<br />in 60 seconds<span style={{ color: '#cae8a6' }}>.</span>
        </h1>
        <p style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.45)' }}>
          Paste a CSV, upload one, or drop a folder of resumes — we parse each one and auto-fill name, email, phone, skills.
        </p>
      </div>

      <Step n={1} title="Choose the job position">
        <select value={jobId} onChange={e => setJobId(e.target.value)} style={inputStyle}>
          <option value="">Select a job…</option>
          {(jobs?.data || []).map((j: any) => (
            <option key={j.id} value={j.id}>{j.title}{j.department ? ` · ${j.department}` : ''}</option>
          ))}
        </select>
      </Step>

      <Step n={2} title="Add the candidates">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <DropZone onFiles={onResumeDrop} />
          <div style={{ border: thinBorder, padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <FileText style={{ width: '13px', height: '13px', color: 'rgba(0,0,0,0.5)' }} />
              <p style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>Paste a CSV</p>
            </div>
            <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', marginBottom: '10px' }}>
              Columns: name, email, phone (header optional)
            </p>
            <textarea value={csvText} onChange={e => setCsvText(e.target.value)}
              placeholder={`Jane Smith,jane@acme.com,+91 9876543210\nRavi Kumar,ravi@acme.com\n…`}
              style={{
                width: '100%', height: '80px', resize: 'none', fontFamily: '"SF Mono", Menlo, monospace',
                fontSize: '11.5px', padding: '8px', border: thinBorder, outline: 'none', color: '#000',
                background: 'rgba(0,0,0,0.02)',
              }} />
            <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
              <button onClick={applyCsv} disabled={!csvText.trim()}
                style={{ flex: 1, padding: '7px', background: '#000', color: '#fff', border: 'none', cursor: 'pointer', ...sw, fontWeight: 400, fontSize: '11.5px', opacity: csvText.trim() ? 1 : 0.3 }}>
                Parse CSV
              </button>
              <label style={{ padding: '7px 12px', background: '#fff', color: 'rgba(0,0,0,0.55)', border: thinBorder, cursor: 'pointer', ...sw, fontWeight: 300, fontSize: '11.5px' }}>
                Upload .csv
                <input type="file" accept=".csv" style={{ display: 'none' }}
                  onChange={async e => { const f = e.target.files?.[0]; if (f) setCsvText(await f.text()) }} />
              </label>
            </div>
          </div>
        </div>
      </Step>

      {rows.length > 0 && (
        <Step n={3} title={`Review (${valid.length} valid${invalid ? `, ${invalid} skipped` : ''})`}>
          <div style={{ border: thinBorder, background: '#fff' }}>
            <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
              <table style={{ width: '100%', fontSize: '12.5px', borderCollapse: 'collapse' }}>
                <thead style={{ position: 'sticky', top: 0, background: 'rgba(0,0,0,0.02)' }}>
                  <tr style={{ borderBottom: thinBorder }}>
                    <Th>Name</Th><Th>Email</Th><Th>Phone</Th><Th style={{ textAlign: 'right' }}>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} style={{ borderTop: thinBorder }}>
                      <td style={{ padding: '8px 12px' }}>
                        <input value={r.name} onChange={e => updateRow(setRows, i, { name: e.target.value })}
                          style={{ width: '100%', border: 'none', outline: 'none', background: 'transparent', fontSize: '12.5px', fontWeight: 400, color: '#000', ...sw }} />
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        <input value={r.email} onChange={e => updateRow(setRows, i, { email: e.target.value.toLowerCase() })}
                          style={{ width: '100%', border: 'none', outline: 'none', background: 'transparent', fontSize: '12.5px', fontWeight: 300, color: 'rgba(0,0,0,0.7)', ...sw }} />
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        <input value={r.phone || ''} onChange={e => updateRow(setRows, i, { phone: e.target.value })} placeholder="—"
                          style={{ width: '100%', border: 'none', outline: 'none', background: 'transparent', fontSize: '12.5px', fontWeight: 300, color: 'rgba(0,0,0,0.5)', ...sw }} />
                      </td>
                      <td style={{ padding: '8px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {r._parsing ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'rgba(0,0,0,0.5)' }}>
                            <Loader2 style={{ width: '11px', height: '11px', animation: 'spin 0.8s linear infinite' }} /> Parsing…
                          </span>
                        ) : r._error ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#dc2626' }}>
                            <AlertTriangle style={{ width: '11px', height: '11px' }} /> {r._error}
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            {r.skills && r.skills.length > 0 && (
                              <span style={{ fontSize: '10px', color: 'rgba(0,0,0,0.5)' }} title={r.skills.join(', ')}>
                                {r.skills.length} skill{r.skills.length === 1 ? '' : 's'}
                              </span>
                            )}
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#3d6b22' }}>
                              <CheckCircle2 style={{ width: '11px', height: '11px' }} /> Ready
                            </span>
                          </span>
                        )}
                        <button onClick={() => setRows(rows.filter((_, idx) => idx !== i))}
                          style={{ marginLeft: '8px', background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(0,0,0,0.25)', display: 'inline-flex' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#dc2626')}
                          onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.25)')}>
                          <Trash2 style={{ width: '12px', height: '12px' }} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Step>
      )}

      <div style={{ position: 'sticky', bottom: '16px', marginTop: '40px', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
        <button onClick={() => router.push('/recruiter/interviews')}
          style={{ padding: '10px 20px', background: '#fff', color: 'rgba(0,0,0,0.55)', border: thinBorder, cursor: 'pointer', ...sw, fontWeight: 300, fontSize: '13px' }}>
          Cancel
        </button>
        <button disabled={!jobId || valid.length === 0 || bulk.isPending || parsing} onClick={() => bulk.mutate()}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '10px 20px', background: '#000', color: '#fff', border: 'none',
            cursor: (!jobId || valid.length === 0 || bulk.isPending || parsing) ? 'not-allowed' : 'pointer',
            ...sw, fontWeight: 400, fontSize: '13px',
            opacity: (!jobId || valid.length === 0 || bulk.isPending || parsing) ? 0.3 : 1,
          }}>
          {bulk.isPending && <Loader2 style={{ width: '13px', height: '13px', animation: 'spin 0.8s linear infinite' }} />}
          Schedule {valid.length || ''} interview{valid.length === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  )
}

async function runConcurrent<T>(items: T[], max: number, task: (item: T, idx: number) => Promise<void>) {
  let i = 0
  const workers = Array.from({ length: Math.min(max, items.length) }, async () => {
    while (i < items.length) {
      const my = i++
      await task(items[my], my)
    }
  })
  await Promise.all(workers)
}

function updateRow(setRows: React.Dispatch<React.SetStateAction<Row[]>>, idx: number, patch: Partial<Row>) {
  setRows(prev => {
    const next = [...prev]
    const merged = { ...next[idx], ...patch }
    delete merged._error
    if (!merged.email || !merged.email.includes('@')) merged._error = 'Invalid email'
    else if (!merged.name || merged.name.length < 2)  merged._error = 'Missing name'
    next[idx] = merged
    return next
  })
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: '32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
        <span style={{
          width: '22px', height: '22px', background: '#000', color: '#cae8a6',
          fontSize: '11px', fontWeight: 500, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>{n}</span>
        <p style={lbl}>{title}</p>
      </div>
      <div style={{ marginLeft: '32px' }}>{children}</div>
    </section>
  )
}

function Th({ children, style: extra = {} }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.4)', ...extra }}>{children}</th>
}

function DropZone({ onFiles }: { onFiles: (files: FileList | File[]) => void }) {
  const [dragging, setDragging] = useState(false)
  return (
    <label
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files) }}
      style={{
        border: dragging ? '1px dashed #000' : '1px dashed rgba(0,0,0,0.16)',
        background: dragging ? 'rgba(202,232,166,0.08)' : '#fff',
        padding: '16px', cursor: 'pointer', transition: 'all 0.15s', display: 'block',
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
        <Upload style={{ width: '13px', height: '13px', color: 'rgba(0,0,0,0.5)' }} />
        <p style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>Drop resumes</p>
      </div>
      <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.45)', lineHeight: 1.5 }}>
        PDF / DOCX. We parse each resume to auto-fill <span style={{ color: '#000', fontWeight: 400 }}>name, email, phone, skills</span>.
        No LLM cost — local extraction in ~100 ms per file.
      </p>
      <input type="file" accept=".pdf,.docx,.doc" multiple style={{ display: 'none' }}
        onChange={e => e.target.files && onFiles(e.target.files)} />
      <p style={{ fontSize: '10px', fontWeight: 300, color: 'rgba(0,0,0,0.3)', marginTop: '8px' }}>Click to browse, or drop here</p>
    </label>
  )
}
