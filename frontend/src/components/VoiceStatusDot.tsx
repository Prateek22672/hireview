'use client'
import { useEffect, useState } from 'react'
import { checkVoiceStatus } from '@/lib/voiceAgent'

/**
 * Live green/red dot showing whether the voice.foliofyx.in service is reachable.
 * Polls GET /v1/status. Passing an API key (optional) also validates the key.
 *
 * Usage: <VoiceStatusDot /> — drop it in the interview top bar.
 */
export function VoiceStatusDot({ pollMs = 15000, showLabel = true, tone = 'onDark' }: { pollMs?: number; showLabel?: boolean; tone?: 'onDark' | 'onLight' }) {
  const [state, setState] = useState<'up' | 'down' | 'checking'>('checking')
  const apiKey = process.env.NEXT_PUBLIC_VOICE_API_KEY || ''

  useEffect(() => {
    let alive = true
    const check = async () => {
      const s = await checkVoiceStatus(apiKey || undefined)
      if (alive) setState(s)
    }
    check()
    const id = setInterval(check, pollMs)
    return () => { alive = false; clearInterval(id) }
  }, [pollMs, apiKey])

  const color = state === 'up' ? '#22c55e' : state === 'down' ? '#ef4444' : '#9ca3af'
  const label =
    state === 'up' ? 'Voice online' :
    state === 'down' ? 'Voice offline' : 'Checking…'

  return (
    <span
      title={
        state === 'up' ? 'Voice service connected' :
        state === 'down' ? 'Voice service offline' : 'Checking voice service…'
      }
      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 400, color: tone === 'onLight' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)' }}
    >
      <span
        style={{
          width: '8px', height: '8px', borderRadius: '50%', background: color,
          boxShadow: state === 'up' ? '0 0 8px #22c55e' : 'none',
          transition: 'background 0.3s, box-shadow 0.3s',
          animation: state === 'checking' ? 'pulse 1s ease-in-out infinite' : undefined,
        }}
      />
      {showLabel && label}
    </span>
  )
}

export default VoiceStatusDot
