'use client'
/**
 * Top progress bar that shows the moment the user navigates and disappears once
 * the new route fully mounts. Mounted once at the root layout level.
 *
 * Why this exists: cold-start page navigations in Next.js can take 5-10s because
 * the chunk needs to download AND the data fetches kick off only after the page
 * mounts. During that gap nothing visible changes — the user feels the app froze.
 * This bar fires instantly on any internal link click and gives concrete feedback.
 */
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

export default function NavProgress() {
  const pathname = usePathname()
  const [progress, setProgress] = useState(0)
  const [visible, setVisible] = useState(false)
  const [prevPath, setPrevPath] = useState(pathname)

  // Listen for any anchor click to start the animation BEFORE the new page mounts.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('a')
      if (!target) return
      const href = target.getAttribute('href') || ''
      // Internal links only — skip external, mailto, anchor, target=_blank
      if (!href.startsWith('/') || target.target === '_blank') return
      // Same-page anchor / current path → don't bother
      if (href === pathname || href.startsWith('#')) return

      setVisible(true)
      setProgress(20)
      // Slowly ramp up to ~80% over 5s so user sees motion even on cold start
      let p = 20
      const id = setInterval(() => {
        p = Math.min(p + (80 - p) * 0.18, 80)
        setProgress(p)
      }, 200)
      // Cleanup runs when the next nav fires
      ;(window as any).__hv_nav_int && clearInterval((window as any).__hv_nav_int)
      ;(window as any).__hv_nav_int = id
    }
    document.addEventListener('click', handler, true)
    return () => document.removeEventListener('click', handler, true)
  }, [pathname])

  // Pathname changed → the new route mounted → finish the bar
  useEffect(() => {
    if (pathname === prevPath) return
    setProgress(100)
    ;(window as any).__hv_nav_int && clearInterval((window as any).__hv_nav_int)
    const t = setTimeout(() => {
      setVisible(false)
      setProgress(0)
      setPrevPath(pathname)
    }, 280)
    return () => clearTimeout(t)
  }, [pathname, prevPath])

  if (!visible) return null
  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, height: '2px', zIndex: 9999,
      pointerEvents: 'none',
    }}>
      <div style={{
        height: '100%',
        width: `${progress}%`,
        background: 'linear-gradient(90deg, #cae8a6, #3d6b22)',
        boxShadow: '0 0 8px rgba(202,232,166,0.5)',
        transition: 'width 0.25s ease-out, opacity 0.3s',
        opacity: progress >= 100 ? 0 : 1,
      }} />
    </div>
  )
}
