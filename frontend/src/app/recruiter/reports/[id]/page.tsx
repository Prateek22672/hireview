'use client'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { reportsApi } from '@/lib/api'
import { Download, ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { RadarChart, PolarGrid, PolarAngleAxis, Radar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts'

// ── Score ring ────────────────────────────────────────────────────────────
function ScoreRing({ score, size = 80 }: { score: number; size?: number }) {
  const r = (size - 8) / 2
  const circ = 2 * Math.PI * r
  const color = score >= 75 ? '#3d6b22' : score >= 50 ? '#92400e' : '#dc2626'
  return (
    <svg width={size} height={size}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth={6} />
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={6}
        strokeDasharray={`${(score / 100) * circ} ${circ}`}
        strokeLinecap="round" transform={`rotate(-90 ${size/2} ${size/2})`} />
      <text x={size/2} y={size/2 + 5} textAnchor="middle" fontSize={size === 80 ? 18 : 14} fontWeight="300" fill={color}>
        {Math.round(score)}
      </text>
    </svg>
  )
}

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

const REC_META: Record<string, { label: string; accent: string }> = {
  strong_hire: { label: 'Strong Hire', accent: '#3d6b22' },
  hire:        { label: 'Hire',        accent: '#4a8a2a' },
  maybe:       { label: 'Consider',    accent: '#92400e' },
  no_hire:     { label: 'No Hire',     accent: '#dc2626' },
}

function SectionCard({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div style={{ border: thinBorder, background: '#fff', marginBottom: '16px' }}>
      {label && (
        <div style={{ padding: '14px 24px', borderBottom: thinBorder }}>
          <p style={lbl}>{label}</p>
        </div>
      )}
      <div style={{ padding: '24px' }}>{children}</div>
    </div>
  )
}

export default function ReportPage() {
  const params = useParams()
  const interviewId = params.id as string

  const { data, isLoading } = useQuery({
    queryKey: ['report', interviewId],
    queryFn: () => reportsApi.get(interviewId),
    refetchInterval: (data: any) => data?.data?.status !== 'completed' ? 3000 : false,
  })

  if (isLoading) {
    return (
      <div style={{ ...sw, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '400px' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 12px' }} />
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>Loading report…</p>
        </div>
      </div>
    )
  }

  const report = data?.data
  if (!report) return <div style={{ ...sw, padding: '40px 48px', fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>Report not found</div>

  if (report.status !== 'completed') {
    return (
      <div style={{ ...sw, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '400px' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 12px' }} />
          <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', marginBottom: '6px' }}>Generating AI Report…</p>
          <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.4)' }}>This usually takes 30–60 seconds after interview completion</p>
        </div>
      </div>
    )
  }

  const topicData = Object.entries(report.topic_scores || {}).map(([topic, score]) => ({
    topic: topic.length > 12 ? topic.slice(0, 12) + '…' : topic,
    score: Math.round(score as number), fullMark: 100,
  }))
  const barData = [
    { name: 'Technical',     score: Math.round(report.technical_score     || 0) },
    { name: 'Communication', score: Math.round(report.communication_score || 0) },
    { name: 'Confidence',    score: Math.round(report.confidence_score    || 0) },
  ]
  const rec = REC_META[report.ai_recommendation] || { label: report.ai_recommendation, accent: 'rgba(0,0,0,0.45)' }
  const integrityColor = report.integrity_score >= 80 ? '#3d6b22' : '#dc2626'

  return (
    <div style={{ ...sw, padding: '40px 48px', maxWidth: '900px', background: '#fff' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <Link href="/recruiter/interviews"
            style={{ display: 'flex', color: 'rgba(0,0,0,0.35)', padding: '6px', transition: 'color 0.15s' }}
            onMouseEnter={e => (e.currentTarget.style.color = '#000')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(0,0,0,0.35)')}>
            <ChevronLeft style={{ width: '18px', height: '18px' }} />
          </Link>
          <div>
            <h1 style={{ fontWeight: 300, fontSize: '1.8rem', letterSpacing: '-0.025em', color: '#000', marginBottom: '4px' }}>Interview Report</h1>
            <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.35)' }}>ID: {interviewId.slice(0, 8)}…</p>
          </div>
        </div>
        {report.report_url && (
          <a href={reportsApi.pdfUrl(interviewId)} target="_blank" rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '9px 16px', background: '#000', color: '#fff', fontWeight: 400, fontSize: '13px', textDecoration: 'none' }}>
            <Download style={{ width: '13px', height: '13px' }} /> Download PDF
          </a>
        )}
      </div>

      {/* Recommendation banner */}
      <div style={{ border: thinBorder, borderLeft: `4px solid ${rec.accent}`, padding: '28px 32px', background: '#fff', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '20px' }}>
          <div>
            <p style={{ ...lbl, marginBottom: '10px' }}>AI Recommendation</p>
            <h2 style={{ fontWeight: 300, fontSize: '2rem', letterSpacing: '-0.03em', color: rec.accent, lineHeight: 1 }}>{rec.label}</h2>
          </div>
          <div style={{ display: 'flex', gap: '40px', alignItems: 'center' }}>
            <div style={{ textAlign: 'center' }}>
              <ScoreRing score={report.overall_score || 0} />
              <p style={{ ...lbl, marginTop: '8px' }}>Overall</p>
            </div>
            <div style={{ textAlign: 'center' }}>
              <p style={{ fontWeight: 300, fontSize: '2.2rem', letterSpacing: '-0.04em', color: integrityColor, lineHeight: 1 }}>
                {Math.round(report.integrity_score)}%
              </p>
              <p style={{ ...lbl, marginTop: '8px' }}>Integrity</p>
            </div>
          </div>
        </div>
      </div>

      {/* End-reason banner — explains WHY the interview ended. Critical for
          accountability so an early-ended interview isn't a silent mystery. */}
      {report.end_reason && (
        <div style={{
          border: thinBorder,
          borderLeft: `4px solid ${report.end_reason === 'completed_all_questions' ? '#3d6b22' : report.end_reason === 'integrity_threshold' ? '#dc2626' : '#92400e'}`,
          padding: '14px 18px', marginBottom: '16px', background: 'rgba(0,0,0,0.015)',
        }}>
          <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.4)', marginBottom: '6px' }}>
            How the interview ended
          </p>
          <p style={{ fontWeight: 400, fontSize: '13.5px', color: '#000', marginBottom: '4px' }}>
            {({
              completed_all_questions: 'Completed every scheduled question',
              total_time_expired:      'Total time cap reached',
              candidate_ended_early:   'Candidate ended early',
              integrity_threshold:     'Auto-terminated · integrity threshold',
              abandoned:               'Candidate abandoned the session',
              system_error:            'Ended due to a system error',
            } as Record<string, string>)[report.end_reason] || report.end_reason}
          </p>
          {report.end_reason_detail && (
            <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.55)', lineHeight: 1.55 }}>
              {report.end_reason_detail}
            </p>
          )}
        </div>
      )}

      {/* Scoring source banner — visible when the heuristic fallback fired */}
      {(report.ai_summary || '').startsWith('[Estimated from transcript signal') && (
        <div style={{
          border: '1px solid rgba(146,64,14,0.25)', background: 'rgba(146,64,14,0.04)',
          padding: '14px 18px', marginBottom: '16px', display: 'flex', gap: '12px',
        }}>
          <div style={{ width: '24px', height: '24px', background: '#92400e', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '12px', fontWeight: 600 }}>!</div>
          <div>
            <p style={{ fontWeight: 500, fontSize: '11px', letterSpacing: '0.06em', textTransform: 'uppercase', color: '#92400e', marginBottom: '4px' }}>
              Heuristic scoring · LLM unavailable
            </p>
            <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(146,64,14,0.9)', lineHeight: 1.6 }}>
              The AI scoring layer didn't return usable output (timeout, parse error, or
              provider down) — these scores were estimated from observable transcript signals
              (word count, filler ratio, technical-term density). Treat as a low-confidence
              first pass and re-run scoring when ready.
            </p>
          </div>
        </div>
      )}

      {/* AI Summary */}
      <SectionCard label="AI Summary">
        <p style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.7)', lineHeight: 1.75 }}>{report.ai_summary}</p>
      </SectionCard>

      {/* Score charts */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
        <SectionCard label="Core Scores">
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={barData} layout="vertical">
              <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fontFamily: "'Switzer', 'Inter', sans-serif", fill: 'rgba(0,0,0,0.45)' }} />
              <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fontFamily: "'Switzer', 'Inter', sans-serif", fill: 'rgba(0,0,0,0.55)' }} />
              <Tooltip formatter={(v) => [`${v}/100`]} contentStyle={{ fontFamily: "'Switzer', 'Inter', sans-serif", border: thinBorder, borderRadius: 0, fontSize: '12px' }} />
              <Bar dataKey="score" fill="#000" radius={0} />
            </BarChart>
          </ResponsiveContainer>
        </SectionCard>

        {topicData.length > 2 && (
          <SectionCard label="Topic Breakdown">
            <ResponsiveContainer width="100%" height={160}>
              <RadarChart data={topicData}>
                <PolarGrid stroke="rgba(0,0,0,0.08)" />
                <PolarAngleAxis dataKey="topic" tick={{ fontSize: 10, fontFamily: "'Switzer', 'Inter', sans-serif", fill: 'rgba(0,0,0,0.5)' }} />
                <Radar name="Score" dataKey="score" stroke="#000" fill="#000" fillOpacity={0.08} />
              </RadarChart>
            </ResponsiveContainer>
          </SectionCard>
        )}
      </div>

      {/* Strengths & Weaknesses */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
        <SectionCard label="Strengths">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {(report.strengths || []).map((s: string, i: number) => (
              <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                <div style={{ width: '4px', height: '4px', background: '#3d6b22', marginTop: '7px', flexShrink: 0 }} />
                <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.65)', lineHeight: 1.6 }}>{s}</p>
              </div>
            ))}
          </div>
        </SectionCard>
        <SectionCard label="Areas to Improve">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {(report.weaknesses || []).map((w: string, i: number) => (
              <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                <div style={{ width: '4px', height: '4px', background: '#92400e', marginTop: '7px', flexShrink: 0 }} />
                <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.65)', lineHeight: 1.6 }}>{w}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Detailed feedback */}
      {Object.keys(report.detailed_feedback || {}).length > 0 && (
        <SectionCard label="Detailed Feedback">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            {Object.entries(report.detailed_feedback).map(([dim, feedback]) => (
              <div key={dim} style={{ padding: '14px', background: 'rgba(0,0,0,0.02)', border: thinBorder }}>
                <p style={{ ...lbl, marginBottom: '8px' }}>{dim.replace(/_/g, ' ')}</p>
                <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.65)', lineHeight: 1.6 }}>{feedback as string}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Integrity flags */}
      {(report.cheat_flags || []).length > 0 && (
        <SectionCard label={`Integrity Flags (${report.cheat_flags.length})`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {report.cheat_flags.map((f: any, i: number) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px',
                background: f.severity === 'high' ? 'rgba(220,38,38,0.05)' : f.severity === 'medium' ? 'rgba(146,64,14,0.05)' : 'rgba(0,0,0,0.02)',
                borderLeft: `3px solid ${f.severity === 'high' ? '#dc2626' : f.severity === 'medium' ? '#92400e' : 'rgba(0,0,0,0.2)'}`,
              }}>
                <span style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.08em', textTransform: 'uppercase', color: f.severity === 'high' ? '#dc2626' : '#92400e' }}>
                  {f.severity}
                </span>
                <span style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>{f.flag_type?.replace(/_/g, ' ')}</span>
                <span style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.5)', flex: 1 }}>{f.details}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Transcript */}
      {(report.transcript || []).length > 0 && (
        <SectionCard label="Interview Transcript">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '380px', overflowY: 'auto' }}>
            {report.transcript.map((msg: any, i: number) => (
              <div key={i} style={{ display: 'flex', gap: '12px', flexDirection: msg.role === 'ai' ? 'row' : 'row-reverse' }}>
                <div style={{
                  width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '10px', fontWeight: 500, flexShrink: 0,
                  background: msg.role === 'ai' ? '#000' : 'rgba(0,0,0,0.06)',
                  color: msg.role === 'ai' ? '#fff' : 'rgba(0,0,0,0.6)',
                }}>
                  {msg.role === 'ai' ? 'AI' : 'C'}
                </div>
                <div style={{
                  maxWidth: '80%', padding: '10px 14px', fontSize: '13px', fontWeight: 300, lineHeight: 1.65,
                  background: msg.role === 'ai' ? 'rgba(0,0,0,0.03)' : 'rgba(202,232,166,0.15)',
                  color: 'rgba(0,0,0,0.75)', border: thinBorder,
                }}>
                  {msg.content}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  )
}
