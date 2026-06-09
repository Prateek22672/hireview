'use client'
/**
 * Intro splash that:
 *   1. Renders into the initial HTML so there's no "page appears then splash appears" flash.
 *   2. Uses 100% CSS animations — no React state machinery to race with Strict Mode.
 *   3. Self-destructs on the wipe animation's `animationend`.
 *
 * Total: ~1500 ms (700 ms enter + 800 ms hold + 600 ms wipe out).
 *
 * Shows ONCE per session. Re-test via devtools:
 *   sessionStorage.removeItem('hv_splash_seen'); location.reload()
 */
import { useEffect, useRef } from 'react'

const SESSION_KEY = 'hv_splash_seen'

export default function Splash() {
  const rootRef = useRef<HTMLDivElement | null>(null)

  // Skip the splash on subsequent visits. We do this with a class on the root so
  // there's no React-state race — the element is in the DOM from initial render,
  // and we either let the CSS run or yank it out within the first effect tick.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const root = rootRef.current
    if (!root) return
    if (sessionStorage.getItem(SESSION_KEY) === '1') {
      // Already seen — remove instantly, no animation, no flash.
      root.remove()
      return
    }
    sessionStorage.setItem(SESSION_KEY, '1')

    // Bind the cleanup to the wipe animation's own end event. Belt-and-suspenders:
    // also schedule a hard timeout in case `animationend` is missed (browser quirks).
    const onEnd = () => root.remove()
    const wipe = root.querySelector<HTMLElement>('.hv-splash-panel')
    wipe?.addEventListener('animationend', onEnd, { once: true })
    // 1900ms hold + 900ms wipe + 250ms slack = 3050ms
    const hardKill = setTimeout(() => { try { root.remove() } catch {} }, 3050)
    return () => {
      clearTimeout(hardKill)
      wipe?.removeEventListener('animationend', onEnd)
    }
  }, [])

  // CSS as a string. We render via dangerouslySetInnerHTML so Next.js's SSR
  // doesn't HTML-entity-escape the single quotes ("'Switzer'" -> "&#x27;Switzer&#x27;"),
  // which used to cause a server/client hydration mismatch.
  const css = `
.hv-splash-root {
  position: fixed; inset: 0; z-index: 9999; pointer-events: none;
  font-family: "Switzer", "Inter", sans-serif; overflow: hidden;
}
.hv-splash-panel {
  position: absolute; inset: 0; background: #fff;
  display: flex; align-items: center; justify-content: center;
  will-change: transform;
  /* Hold 1900ms after page paint, then a long, smooth 900ms wipe. */
  animation: hv-panel-out 900ms cubic-bezier(0.65, 0, 0.35, 1) 1900ms forwards;
}
.hv-splash-edge {
  position: absolute; left: 0; right: 0; bottom: 0; height: 4px;
  background: linear-gradient(90deg, transparent, #cae8a6 40%, #cae8a6 60%, transparent);
  box-shadow: 0 0 30px rgba(202,232,166,0.9), 0 0 80px rgba(202,232,166,0.45);
  opacity: 0; transform: translateY(0);
  animation: hv-edge-out 900ms cubic-bezier(0.65, 0, 0.35, 1) 1900ms forwards;
}
.hv-splash-content { text-align: center; max-width: 94vw; }
.hv-splash-word {
  display: inline-flex; align-items: baseline; gap: 6px;
}
.hv-splash-word > span:first-child {
  font-weight: 300;
  font-size: clamp(5rem, 14vw, 12rem);
  color: #000; letter-spacing: -0.045em; line-height: 1; display: inline-block;
  opacity: 0; transform: translateY(18px);
  /* Slower fade-up so it feels like the wordmark is taking a breath. */
  animation: hv-word 1000ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
.hv-splash-dot {
  width: clamp(20px, 2.2vw, 32px); height: clamp(20px, 2.2vw, 32px);
  background: #cae8a6; border-radius: 50%; display: inline-block;
  transform-origin: center bottom; transform: scale(0); opacity: 0;
  /* Softer overshoot — gentler bounce, no snap. */
  animation: hv-dot 1100ms cubic-bezier(0.34, 1.4, 0.64, 1) 350ms forwards;
}
.hv-splash-line {
  margin: 28px auto 0; max-width: 280px; height: 1px;
  background: rgba(0,0,0,0.18); width: 0;
  animation: hv-line 1000ms cubic-bezier(0.16, 1, 0.3, 1) 800ms forwards;
}
.hv-splash-tag {
  margin-top: 18px;
  font-weight: 500; font-size: 12px; letter-spacing: 0.24em;
  text-transform: uppercase; color: rgba(0,0,0,0.45);
  opacity: 0; transform: translateY(6px);
  animation: hv-tag 700ms cubic-bezier(0.16, 1, 0.3, 1) 1100ms forwards;
}
@keyframes hv-word {
  to { opacity: 1; transform: translateY(0); letter-spacing: -0.045em; }
}
@keyframes hv-dot {
  0%   { opacity: 0; transform: scale(5); }
  35%  { opacity: 1; }
  70%  { transform: scale(0.92); }
  88%  { transform: scale(1.06); }
  100% { opacity: 1; transform: scale(1); }
}
@keyframes hv-line { to { width: 100%; } }
@keyframes hv-tag  { to { opacity: 1; transform: translateY(0); } }
@keyframes hv-panel-out {
  0%   { transform: translateY(0); }
  100% { transform: translateY(-100%); }
}
@keyframes hv-edge-out {
  0%   { transform: translateY(0); opacity: 1; }
  100% { transform: translateY(-100vh); opacity: 0.4; }
}
`

  return (
    <div ref={rootRef} className="hv-splash-root" aria-hidden="true">
      <style dangerouslySetInnerHTML={{ __html: css }} />

      <div className="hv-splash-panel">
        <div className="hv-splash-content">
          <div className="hv-splash-word">
            <span>HireView</span>
            <span className="hv-splash-dot" />
          </div>
          <div className="hv-splash-line" />
          <p className="hv-splash-tag">AI interviews · honestly scored</p>
        </div>
      </div>
      <div className="hv-splash-edge" />
    </div>
  )
}
