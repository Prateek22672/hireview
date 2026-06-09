'use client'
/**
 * Soft mobile-experience nudge. Shows ONCE per session (sessionStorage), only on
 * authenticated routes (recruiter dashboard + candidate dashboard + interview).
 * Home / login / signup remain fully responsive — no nudge there.
 *
 * Hard mobile detection (screen width < 768) — narrower than tablet so iPads still
 * get the desktop UI. The blur is a visual cue; users can always dismiss and continue.
 */
import { useEffect, useState } from 'react'
import { Monitor, X } from 'lucide-react'

const SESSION_KEY = 'hv_mobile_nudge_dismissed'

export default function MobileNudge() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (sessionStorage.getItem(SESSION_KEY) === '1') return
    const check = () => {
      const isMobile = window.innerWidth < 768 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
      // Don't nudge on iPad-class tablets — they handle desktop UI fine
      const isTabletPlus = window.innerWidth >= 1024
      setShow(isMobile && !isTabletPlus)
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  const dismiss = () => {
    sessionStorage.setItem(SESSION_KEY, '1')
    setShow(false)
  }

  if (!show) return null

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(12px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '20px',
      fontFamily: "'Switzer', 'Inter', sans-serif",
      animation: 'mn-fade 0.4s ease-out',
    }}>
      <style>{`
        @keyframes mn-fade { from { opacity: 0; backdrop-filter: blur(0); } to { opacity: 1; backdrop-filter: blur(12px); } }
        @keyframes mn-rise { from { opacity: 0; transform: translateY(20px) scale(0.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
      `}</style>

      <div style={{
        background: '#fff', maxWidth: '380px', width: '100%',
        padding: '32px 24px', textAlign: 'center', position: 'relative',
        animation: 'mn-rise 0.5s cubic-bezier(0.16,1,0.3,1)',
      }}>
        <button onClick={dismiss}
          style={{
            position: 'absolute', top: '12px', right: '12px',
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'rgba(0,0,0,0.35)', display: 'flex', padding: '4px',
          }}>
          <X style={{ width: '16px', height: '16px' }} />
        </button>

        <div style={{
          width: '52px', height: '52px', background: '#000', color: '#cae8a6',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 20px',
        }}>
          <Monitor style={{ width: '24px', height: '24px' }} />
        </div>

        <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.15em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.4)', marginBottom: '8px' }}>
          For the best experience
        </p>

        <h2 style={{ fontWeight: 300, fontSize: '1.6rem', letterSpacing: '-0.025em', color: '#000', lineHeight: 1.15, marginBottom: '14px' }}>
          Try this on a desktop<span style={{ color: '#cae8a6' }}>.</span>
        </h2>

        <p style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.6)', lineHeight: 1.6, marginBottom: '24px' }}>
          HireView's interview flow uses camera, microphone and live face verification —
          all of which work much better on a desktop or laptop. You can keep browsing on
          mobile, but expect some screens to feel cramped.
        </p>

        <button onClick={dismiss}
          style={{
            width: '100%', padding: '12px', background: '#000', color: '#fff',
            border: 'none', cursor: 'pointer',
            fontFamily: "'Switzer', 'Inter', sans-serif",
            fontWeight: 400, fontSize: '13.5px', letterSpacing: '0.01em',
          }}>
          Continue on mobile
        </button>

        <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.4)', marginTop: '12px' }}>
          We'll only show this once.
        </p>
      </div>
    </div>
  )
}
