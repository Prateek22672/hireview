'use client'
/**
 * Cost & API-usage insights. Shows recruiters exactly where their money goes:
 *   - Top stats: total calls, tokens, $$ for the window + all-time
 *   - Cost split by provider/model (where the $$ went)
 *   - Per-interview breakdown (which candidate cost the most)
 *   - Live call log (every API call with timing + cost)
 */
import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { insightsApi } from '@/lib/api'
import { TableSkeleton } from '@/components/Loading'
import VoiceStatusDot from '@/components/VoiceStatusDot'
import { VOICE_BASE } from '@/lib/voiceAgent'
import {
  TrendingUp, Zap, DollarSign, Clock, Activity,
  ArrowUpRight, ExternalLink, Radio, AlertCircle, PhoneCall, CheckCircle2,
} from 'lucide-react'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }

const RANGE_OPTIONS = [
  { days: 7,   label: 'Last 7 days' },
  { days: 30,  label: 'Last 30 days' },
  { days: 90,  label: 'Last 90 days' },
  { days: 365, label: 'Last year' },
]

const fmtUSD = (n: number) => `$${n.toFixed(n < 0.01 ? 5 : n < 1 ? 4 : 2)}`
const fmtNum = (n: number) => n >= 1000 ? `${(n/1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n)

export default function InsightsPage() {
  const [days, setDays] = useState(30)

  const { data: summary, isLoading: l1 } = useQuery({
    queryKey: ['insights:summary', days],
    queryFn: () => insightsApi.summary(days).then(r => r.data),
  })
  const { data: byProvider, isLoading: l2 } = useQuery({
    queryKey: ['insights:by-provider', days],
    queryFn: () => insightsApi.byProvider(days).then(r => r.data as any[]),
  })
  const { data: byInterview, isLoading: l3 } = useQuery({
    queryKey: ['insights:by-interview'],
    queryFn: () => insightsApi.byInterview(50).then(r => r.data as any[]),
  })
  const { data: recent, isLoading: l4 } = useQuery({
    queryKey: ['insights:recent'],
    queryFn: () => insightsApi.recent(50).then(r => r.data as any[]),
    refetchInterval: 15_000,  // live feed
  })

  const [eventFilter, setEventFilter] = useState<'all' | 'error' | 'warning' | 'ok'>('all')
  const { data: events, isLoading: l5 } = useQuery({
    queryKey: ['insights:events', eventFilter],
    queryFn: () => insightsApi.events(100, eventFilter === 'all' ? undefined : eventFilter).then(r => r.data as any[]),
    refetchInterval: 15_000,
  })
  const { data: eventSummary } = useQuery({
    queryKey: ['insights:event-summary'],
    queryFn: () => insightsApi.eventSummary(7).then(r => r.data as any[]),
    refetchInterval: 60_000,
  })

  // Voice-service events — the live agent runs in the candidate's browser, so the
  // frontend reports session_started / connected / session_ended / errors here.
  const { data: voiceEvents, isLoading: lv } = useQuery({
    queryKey: ['insights:voice-events'],
    queryFn: () => insightsApi.events(200, undefined, 'voice_agent').then(r => r.data as any[]),
    refetchInterval: 15_000,
  })

  const voice = useMemo(() => {
    const v = voiceEvents || []
    const byOp = (op: string) => v.filter(e => e.operation === op).length
    const sessions = byOp('session_started')
    const connected = byOp('connected')
    const completed = byOp('session_ended')
    const errors = v.filter(e => e.status === 'error').length
    const warnings = v.filter(e => e.status === 'warning').length
    const issues = v.filter(e => e.status !== 'ok').slice(0, 6)
    const connectRate = sessions ? Math.round((connected / sessions) * 100) : null
    return { sessions, connected, completed, errors, warnings, issues, connectRate, total: v.length }
  }, [voiceEvents])

  const isEmpty = useMemo(() => summary?.all_time?.calls === 0, [summary])

  return (
    <div style={{ ...sw, padding: 'clamp(20px, 4vw, 40px) clamp(16px, 4vw, 48px)', maxWidth: '1280px', background: '#fff' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '32px', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1, marginBottom: '6px' }}>
            Usage <span style={{ color: 'rgba(0,0,0,0.3)', fontSize: '0.7em' }}>&amp; cost</span>
          </h1>
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)' }}>
            Every API call your interviews make — tracked, priced, and broken down. So you know exactly what each interview costs.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {RANGE_OPTIONS.map(opt => (
            <button key={opt.days} onClick={() => setDays(opt.days)}
              style={{
                padding: '6px 14px', border: thinBorder, cursor: 'pointer', whiteSpace: 'nowrap',
                fontWeight: days === opt.days ? 400 : 300, fontSize: '12.5px',
                background: days === opt.days ? '#000' : '#fff',
                color: days === opt.days ? '#fff' : 'rgba(0,0,0,0.55)',
                fontFamily: "'Switzer', 'Inter', sans-serif",
              }}>
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Voice interviewer service ──────────────────────────────────────
          Live connection health + session/error counts for the voice.foliofyx.in
          agent that conducts interviews in the candidate's browser. */}
      <section style={{ border: thinBorder, background: '#fff', marginBottom: '32px' }}>
        <div style={{ padding: '16px 24px', borderBottom: thinBorder, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000', color: '#cae8a6' }}>
              <Radio style={{ width: '15px', height: '15px' }} />
            </div>
            <div>
              <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', lineHeight: 1.2 }}>Voice interviewer service</p>
              <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)' }}>{VOICE_BASE.replace(/^https?:\/\//, '')} · live agent (WebSocket)</p>
            </div>
          </div>
          {/* Live green/red connection dot — polls the service every 15s */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '6px 12px', border: thinBorder, background: 'rgba(0,0,0,0.02)' }}>
            <VoiceStatusDot tone="onLight" pollMs={15000} />
          </div>
        </div>

        {/* Metric tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4">
          <VoiceTile icon={<PhoneCall style={{ width: '13px', height: '13px' }} />}
            label="Sessions started" value={voice.sessions} loading={lv} border />
          <VoiceTile icon={<CheckCircle2 style={{ width: '13px', height: '13px' }} />}
            label="Connected" value={voice.connected}
            sub={voice.connectRate != null ? `${voice.connectRate}% connect rate` : undefined} loading={lv} border />
          <VoiceTile icon={<CheckCircle2 style={{ width: '13px', height: '13px' }} />}
            label="Completed" value={voice.completed} loading={lv} border />
          <VoiceTile icon={<AlertCircle style={{ width: '13px', height: '13px' }} />}
            label="Errors / failures" value={voice.errors}
            sub={voice.warnings ? `+${voice.warnings} warnings` : undefined}
            danger={voice.errors > 0} loading={lv} />
        </div>

        {/* Recent voice issues — only shown when there are failures to resolve */}
        {voice.issues.length > 0 && (
          <div style={{ borderTop: thinBorder }}>
            <div style={{ padding: '10px 24px', borderBottom: thinBorder }}>
              <p style={lbl}>Recent voice issues · resolve these</p>
            </div>
            <div style={{ padding: '4px 16px 8px' }}>
              {voice.issues.map((e: any) => {
                const t = e.created_at ? new Date(e.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
                const color = e.status === 'error' ? '#dc2626' : '#92400e'
                return (
                  <div key={e.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '9px 8px', borderBottom: '1px solid rgba(0,0,0,0.05)' }}>
                    <span style={{ fontSize: '9.5px', fontWeight: 500, padding: '2px 7px', color, background: `${color}15`, border: `1px solid ${color}40`, textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap', marginTop: '1px' }}>
                      {e.operation}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.7)', lineHeight: 1.5 }}>{e.message || '—'}</p>
                      <p style={{ fontWeight: 300, fontSize: '10.5px', color: 'rgba(0,0,0,0.4)', marginTop: '2px' }}>
                        {t}
                        {e.interview_id && <> · <Link href={`/recruiter/reports/${e.interview_id}`} style={{ color: '#000', textDecoration: 'underline' }}>open interview</Link></>}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {!lv && voice.total === 0 && (
          <div style={{ borderTop: thinBorder, padding: '16px 24px', fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.45)' }}>
            No voice sessions yet. Counts appear here the moment a candidate starts a live voice interview.
          </div>
        )}
      </section>

      {isEmpty && !l1 && (
        <div style={{ border: '1px dashed rgba(0,0,0,0.12)', padding: '40px', textAlign: 'center', marginBottom: '20px' }}>
          <Activity style={{ width: '32px', height: '32px', color: 'rgba(0,0,0,0.18)', margin: '0 auto 12px' }} />
          <p style={{ fontWeight: 400, fontSize: '14px', color: '#000', marginBottom: '6px' }}>No API activity yet</p>
          <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.45)' }}>
            Tracking starts the moment you create your first interview. Each LLM and TTS call lands here.
          </p>
        </div>
      )}

      {/* Top stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: '12px', marginBottom: '32px' }}>
        <StatCard
          icon={<DollarSign style={{ width: '15px', height: '15px' }} />}
          label={`Cost · last ${days}d`}
          value={fmtUSD(summary?.window?.cost_usd ?? 0)}
          sub={`All-time · ${fmtUSD(summary?.all_time?.cost_usd ?? 0)}`}
          loading={l1}
        />
        <StatCard
          icon={<Activity style={{ width: '15px', height: '15px' }} />}
          label={`Calls · last ${days}d`}
          value={fmtNum(summary?.window?.calls ?? 0)}
          sub={`All-time · ${fmtNum(summary?.all_time?.calls ?? 0)}`}
          loading={l1}
        />
        <StatCard
          icon={<Zap style={{ width: '15px', height: '15px' }} />}
          label="Tokens in / out"
          value={`${fmtNum(summary?.window?.input_tokens ?? 0)} / ${fmtNum(summary?.window?.output_tokens ?? 0)}`}
          sub={`Total ${fmtNum((summary?.window?.input_tokens ?? 0) + (summary?.window?.output_tokens ?? 0))}`}
          loading={l1}
        />
        <StatCard
          icon={<TrendingUp style={{ width: '15px', height: '15px' }} />}
          label="Avg / interview"
          value={fmtUSD(summary?.avg_cost_per_interview_usd ?? 0)}
          sub={`${summary?.interviews_in_window ?? 0} interviews this window`}
          loading={l1}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2" style={{ gap: '16px', marginBottom: '32px' }}>

        {/* By provider */}
        <section style={{ border: thinBorder, background: '#fff' }}>
          <div style={{ padding: '14px 24px', borderBottom: thinBorder }}>
            <p style={lbl}>Spend by provider · model</p>
          </div>
          <div style={{ padding: '8px 16px' }}>
            {l2 ? <TableSkeleton rows={4} cols={3} /> : (byProvider || []).length === 0 ? (
              <EmptyRow text="No calls in this window." />
            ) : (byProvider || []).map((p, i) => {
              const total = (byProvider || []).reduce((s, x) => s + x.cost_usd, 0) || 1
              const pct = (p.cost_usd / total) * 100
              return (
                <div key={i} style={{ padding: '12px 8px', borderBottom: i < (byProvider!.length - 1) ? thinBorder : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div>
                      <p style={{ fontWeight: 400, fontSize: '12.5px', color: '#000' }}>{p.provider}</p>
                      <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.45)' }}>{p.model}</p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <p style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>{fmtUSD(p.cost_usd)}</p>
                      <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.45)' }}>{p.calls} calls · {fmtNum(p.input_tokens + p.output_tokens)} tok</p>
                    </div>
                  </div>
                  <div style={{ height: '3px', background: 'rgba(0,0,0,0.05)' }}>
                    <div style={{ height: '100%', width: `${pct}%`, background: '#cae8a6' }} />
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* By interview */}
        <section style={{ border: thinBorder, background: '#fff' }}>
          <div style={{ padding: '14px 24px', borderBottom: thinBorder, display: 'flex', justifyContent: 'space-between' }}>
            <p style={lbl}>Recent interviews · cost</p>
            <Link href="/recruiter/interviews"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#000', fontSize: '11px', fontWeight: 300, textDecoration: 'none' }}>
              View all <ArrowUpRight style={{ width: '11px', height: '11px' }} />
            </Link>
          </div>
          <div style={{ padding: '8px 16px', maxHeight: '380px', overflowY: 'auto' }}>
            {l3 ? <TableSkeleton rows={4} cols={3} /> : (byInterview || []).length === 0 ? (
              <EmptyRow text="No interviews logged yet." />
            ) : (byInterview || []).map((iv, i) => (
              <Link key={iv.interview_id} href={`/recruiter/reports/${iv.interview_id}`}
                style={{ display: 'block', padding: '12px 8px', borderBottom: i < (byInterview!.length - 1) ? thinBorder : 'none', textDecoration: 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={{ fontWeight: 400, fontSize: '12.5px', color: '#000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {iv.candidate_name}
                    </p>
                    <p style={{ fontWeight: 300, fontSize: '10.5px', color: 'rgba(0,0,0,0.4)' }}>
                      {iv.calls} calls · {fmtNum(iv.input_tokens + iv.output_tokens)} tokens
                    </p>
                  </div>
                  <p style={{ fontWeight: 400, fontSize: '13px', color: '#000' }}>{fmtUSD(iv.cost_usd)}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* Live feed */}
      <section style={{ border: thinBorder, background: '#fff' }}>
        <div style={{ padding: '14px 24px', borderBottom: thinBorder, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#3d6b22', animation: 'pulse 1.5s ease-in-out infinite' }} />
            <p style={lbl}>Live · last 50 calls</p>
          </div>
          <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)' }}>Auto-refreshes every 15 s</p>
        </div>
        <div style={{ overflowX: 'auto' }}>
          {l4 ? <TableSkeleton rows={6} cols={7} /> : (recent || []).length === 0 ? (
            <EmptyRow text="No calls yet." />
          ) : (
            <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: thinBorder, background: 'rgba(0,0,0,0.02)' }}>
                  {['Time', 'Provider', 'Operation', 'In', 'Out', 'Duration', 'Cost', 'Status', ''].map(h => (
                    <th key={h} style={{ ...lbl, padding: '10px 14px', textAlign: 'left', fontWeight: 500 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(recent || []).map(r => {
                  const t = r.created_at ? new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''
                  const statusColor = r.status === 'ok' ? '#3d6b22' : r.status === 'fallback' ? '#92400e' : '#dc2626'
                  return (
                    <tr key={r.id} style={{ borderBottom: thinBorder }}
                      title={r.error_message || undefined}>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.55)', whiteSpace: 'nowrap' }}>{t}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontWeight: 400, color: '#000' }}>{r.provider}</span>
                        <span style={{ fontWeight: 300, color: 'rgba(0,0,0,0.4)', marginLeft: '6px' }}>{r.model}</span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.7)' }}>{r.operation}</td>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.55)' }}>{r.input_tokens}</td>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.55)' }}>{r.output_tokens}</td>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.55)', whiteSpace: 'nowrap' }}>
                        <Clock style={{ width: '10px', height: '10px', display: 'inline', marginRight: '4px', verticalAlign: 'middle' }} />
                        {r.duration_ms} ms
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 400, color: '#000', whiteSpace: 'nowrap' }}>
                        {r.cost_usd === 0 ? <span style={{ color: 'rgba(0,0,0,0.3)' }}>free</span> : fmtUSD(r.cost_usd)}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontSize: '10px', fontWeight: 500, padding: '2px 8px', color: statusColor, background: `${statusColor}15`, border: `1px solid ${statusColor}40`, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          {r.status}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {r.interview_id && (
                          <Link href={`/recruiter/reports/${r.interview_id}`} title="Open interview report"
                            style={{ color: 'rgba(0,0,0,0.4)', display: 'flex' }}>
                            <ExternalLink style={{ width: '12px', height: '12px' }} />
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* ── System events ──────────────────────────────────────────────────
          Operational logs — anything non-LLM (mic permission denied, camera
          errors, face-API failures). Tracks what's going wrong during real
          interviews so a recruiter can troubleshoot without leaving the app. */}
      <section style={{ border: thinBorder, background: '#fff', marginTop: '32px' }}>
        <div style={{ padding: '14px 24px', borderBottom: thinBorder, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#92400e', animation: 'pulse 1.5s ease-in-out infinite' }} />
            <p style={lbl}>System events · last 100</p>
          </div>
          {/* Event summary chips */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['all', 'error', 'warning', 'ok'] as const).map(s => {
              const active = eventFilter === s
              const color = s === 'error' ? '#dc2626' : s === 'warning' ? '#92400e' : s === 'ok' ? '#3d6b22' : '#000'
              return (
                <button key={s} onClick={() => setEventFilter(s)}
                  style={{
                    padding: '4px 12px', cursor: 'pointer', whiteSpace: 'nowrap',
                    fontFamily: "'Switzer', 'Inter', sans-serif",
                    fontWeight: active ? 400 : 300, fontSize: '11px', letterSpacing: '0.04em', textTransform: 'uppercase',
                    background: active ? color : '#fff', color: active ? '#fff' : color,
                    border: `1px solid ${color}30`,
                  }}>
                  {s === 'all' ? 'All' : s}
                </button>
              )
            })}
          </div>
        </div>

        {/* Quick roll-up: by source + status */}
        {(eventSummary || []).length > 0 && (
          <div style={{ padding: '12px 24px', borderBottom: thinBorder, display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {(eventSummary || []).slice(0, 12).map((s: any, i: number) => {
              const color = s.status === 'error' ? '#dc2626' : s.status === 'warning' ? '#92400e' : '#3d6b22'
              return (
                <span key={i} style={{
                  fontSize: '10.5px', fontWeight: 400, padding: '3px 9px',
                  background: `${color}10`, color, border: `1px solid ${color}30`,
                  letterSpacing: '0.02em',
                }}>
                  {s.source}·{s.status} <span style={{ fontWeight: 500 }}>{s.count}</span>
                </span>
              )
            })}
            <span style={{ fontSize: '10.5px', fontWeight: 300, color: 'rgba(0,0,0,0.4)', padding: '3px 6px' }}>
              · last 7 days
            </span>
          </div>
        )}

        <div style={{ overflowX: 'auto' }}>
          {l5 ? <TableSkeleton rows={4} cols={5} /> : (events || []).length === 0 ? (
            <div style={{ padding: '24px 16px', textAlign: 'center', fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.4)' }}>
              No system events yet. Operational issues (mic/camera/face errors) will show up here.
            </div>
          ) : (
            <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: thinBorder, background: 'rgba(0,0,0,0.02)' }}>
                  {['Time', 'Source', 'Event', 'Status', 'Detail', 'Interview'].map(h => (
                    <th key={h} style={{ ...lbl, padding: '10px 14px', textAlign: 'left', fontWeight: 500 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(events || []).map((e: any) => {
                  const t = e.created_at ? new Date(e.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''
                  const statusColor = e.status === 'ok' ? '#3d6b22' : e.status === 'warning' ? '#92400e' : '#dc2626'
                  return (
                    <tr key={e.id} style={{ borderBottom: thinBorder }}>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.55)', whiteSpace: 'nowrap' }}>{t}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{
                          fontSize: '10.5px', fontWeight: 500, letterSpacing: '0.05em', textTransform: 'uppercase',
                          padding: '2px 8px', background: 'rgba(0,0,0,0.04)', color: 'rgba(0,0,0,0.7)',
                        }}>{e.source}</span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.7)' }}>{e.operation}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{
                          fontSize: '10px', fontWeight: 500, padding: '2px 8px',
                          color: statusColor, background: `${statusColor}15`,
                          border: `1px solid ${statusColor}40`, textTransform: 'uppercase', letterSpacing: '0.04em',
                        }}>
                          {e.status}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 300, color: 'rgba(0,0,0,0.55)', maxWidth: '420px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          title={e.message}>
                        {e.message || '—'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {e.interview_id ? (
                          <Link href={`/recruiter/reports/${e.interview_id}`} title="Open interview report"
                            style={{ color: '#000', fontSize: '11px', fontWeight: 300, textDecoration: 'underline' }}>
                            open
                          </Link>
                        ) : <span style={{ color: 'rgba(0,0,0,0.3)' }}>—</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Footnote: pricing transparency */}
      <p style={{ marginTop: '24px', fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', lineHeight: 1.65 }}>
        Cost figures are computed from published per-provider rates (OpenAI, Anthropic, Groq, ElevenLabs).
        Local Ollama calls cost $0 — the only externality is your own electricity.
        Token counts on providers that don't return usage are estimated at ~4 characters per token.
        System events are operational logs — failures &amp; successes in the candidate's browser during interviews.
      </p>
    </div>
  )
}

function StatCard({ icon, label, value, sub, loading }: { icon: React.ReactNode; label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div style={{ border: thinBorder, padding: '20px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', minHeight: '102px' }}>
      <div>
        {loading ? (
          <div style={{ width: '80px', height: '24px', background: 'rgba(0,0,0,0.05)' }} />
        ) : (
          <p style={{ fontWeight: 400, fontSize: '20px', letterSpacing: '-0.02em', color: '#000', lineHeight: 1.1, marginBottom: '6px' }}>{value}</p>
        )}
        <p style={lbl}>{label}</p>
        {sub && <p style={{ fontWeight: 300, fontSize: '10.5px', color: 'rgba(0,0,0,0.4)', marginTop: '6px' }}>{sub}</p>}
      </div>
      <div style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000', color: '#cae8a6', flexShrink: 0 }}>
        {icon}
      </div>
    </div>
  )
}

function EmptyRow({ text }: { text: string }) {
  return <div style={{ padding: '24px 16px', textAlign: 'center', fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.4)' }}>{text}</div>
}

function VoiceTile({ icon, label, value, sub, loading, danger, border }: {
  icon: React.ReactNode; label: string; value: number; sub?: string; loading?: boolean; danger?: boolean; border?: boolean
}) {
  const color = danger ? '#dc2626' : '#000'
  return (
    <div style={{ padding: '18px 20px', borderRight: border ? thinBorder : undefined }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px', color: danger ? '#dc2626' : 'rgba(0,0,0,0.4)' }}>
        {icon}
        <p style={{ ...lbl, color: danger ? '#dc2626' : 'rgba(0,0,0,0.32)' }}>{label}</p>
      </div>
      {loading ? (
        <div style={{ width: '40px', height: '22px', background: 'rgba(0,0,0,0.05)' }} />
      ) : (
        <p style={{ fontWeight: 400, fontSize: '22px', letterSpacing: '-0.02em', color, lineHeight: 1 }}>{value}</p>
      )}
      {sub && <p style={{ fontWeight: 300, fontSize: '10.5px', color: danger ? 'rgba(220,38,38,0.7)' : 'rgba(0,0,0,0.4)', marginTop: '6px' }}>{sub}</p>}
    </div>
  )
}
