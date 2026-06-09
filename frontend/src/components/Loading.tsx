'use client'
/**
 * Reusable loading primitives so EVERY page communicates "we're working" the same way.
 *
 * The user-perceived performance problem isn't usually that things are slow —
 * it's that things look frozen. A shimmering skeleton in the right shape feels
 * almost-instant. A spinner with the right copy feels intentional.
 *
 * Components:
 *   - PageLoader        — full-page minimal centered spinner with optional message
 *   - InlineSpinner     — small inline spinner (replace ad-hoc Loader2 usage)
 *   - Skeleton          — single shimmering block (height/width)
 *   - TextSkeleton      — N lines of text skeleton
 *   - CardSkeleton      — card-shaped skeleton
 *   - TableSkeleton     — table-shaped skeleton with configurable rows/cols
 *   - GridSkeleton      — grid of card skeletons
 */
import { Loader2 } from 'lucide-react'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'

// Shimmer keyframes — injected once at module level via a Style component.
function ShimmerStyles() {
  return (
    <style>{`
      @keyframes hv-shimmer {
        0%   { background-position: -800px 0; }
        100% { background-position: 800px 0; }
      }
      .hv-skel {
        background: linear-gradient(90deg, rgba(0,0,0,0.04) 0%, rgba(0,0,0,0.08) 50%, rgba(0,0,0,0.04) 100%);
        background-size: 800px 100%;
        animation: hv-shimmer 1.4s linear infinite;
      }
    `}</style>
  )
}

/** Full-page loader. Use as the entire page body while data is loading. */
export function PageLoader({ message }: { message?: string }) {
  return (
    <div style={{ ...sw, minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '16px' }}>
      <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      {message && (
        <p style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.5)', letterSpacing: '0.01em' }}>
          {message}
        </p>
      )}
    </div>
  )
}

/** Small inline spinner. Drop-in for ad-hoc Loader2 usage. */
export function InlineSpinner({ size = 14 }: { size?: number }) {
  return <Loader2 style={{ width: `${size}px`, height: `${size}px`, animation: 'spin 0.8s linear infinite' }} />
}

export function Skeleton({ height = '14px', width = '100%', radius = 0, style }: { height?: string; width?: string; radius?: number; style?: React.CSSProperties }) {
  return (
    <>
      <ShimmerStyles />
      <div className="hv-skel" style={{ height, width, borderRadius: radius, ...style }} />
    </>
  )
}

export function TextSkeleton({ lines = 3, width = '100%' }: { lines?: number; width?: string | string[] }) {
  return (
    <>
      <ShimmerStyles />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
        {Array.from({ length: lines }).map((_, i) => (
          <div key={i} className="hv-skel" style={{
            height: '12px',
            width: Array.isArray(width) ? width[i] || '100%' : width,
          }} />
        ))}
      </div>
    </>
  )
}

export function CardSkeleton({ height = '120px' }: { height?: string }) {
  return (
    <>
      <ShimmerStyles />
      <div style={{ border: thinBorder, padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="hv-skel" style={{ height: '14px', width: '60%' }} />
        <div className="hv-skel" style={{ height: '10px', width: '40%' }} />
        <div className="hv-skel" style={{ height, marginTop: '8px' }} />
      </div>
    </>
  )
}

export function GridSkeleton({ count = 3, columns = 3 }: { count?: number; columns?: number }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: '12px' }}>
      {Array.from({ length: count }).map((_, i) => <CardSkeleton key={i} height="60px" />)}
    </div>
  )
}

export function TableSkeleton({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <>
      <ShimmerStyles />
      <div style={{ ...sw }}>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: '16px', padding: '14px 16px', borderBottom: thinBorder }}>
            {Array.from({ length: cols }).map((_, c) => (
              <div key={c} className="hv-skel" style={{
                height: '12px',
                width: c === 0 ? '70%' : c === cols - 1 ? '40%' : '85%',
                opacity: 0.6 + Math.random() * 0.4,
              }} />
            ))}
          </div>
        ))}
      </div>
    </>
  )
}

/** Full-screen overlay loader — used for hard navigations that you know are slow. */
export function ScreenLoader({ message = 'Loading' }: { message?: string }) {
  return (
    <div style={{
      ...sw, position: 'fixed', inset: 0, zIndex: 100,
      background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '14px',
    }}>
      <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.55)', letterSpacing: '0.01em' }}>{message}</p>
    </div>
  )
}
