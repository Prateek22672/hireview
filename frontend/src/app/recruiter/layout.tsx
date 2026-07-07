'use client'
import { useEffect, useState, useCallback } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/store/auth'
import {
  LayoutDashboard, Briefcase, Users, FileText, Settings, LogOut, Activity,
  PanelLeftClose, PanelLeftOpen, Menu, X,
} from 'lucide-react'
import MobileNudge from '@/components/MobileNudge'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorderLight = '1px solid rgba(255,255,255,0.08)'

const navItems = [
  { href: '/recruiter',            label: 'Dashboard',  icon: LayoutDashboard, exact: true },
  { href: '/recruiter/jobs',       label: 'Positions',  icon: Briefcase },
  { href: '/recruiter/candidates', label: 'Candidates', icon: Users },
  { href: '/recruiter/interviews', label: 'Interviews', icon: FileText },
  { href: '/recruiter/insights',   label: 'Usage',      icon: Activity },
  { href: '/recruiter/settings',   label: 'Settings',   icon: Settings },
]

const SIDEBAR_W = 240
const RAIL_W = 64

export default function RecruiterLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { user, clearAuth, hasHydrated } = useAuthStore()

  // ── Sidebar state ──────────────────────────────────────────────────────────
  // Desktop: expanded (240px) ↔ collapsed icon rail (64px), persisted.
  // Mobile (<768px): hidden entirely; a hamburger opens it as an overlay drawer.
  const [collapsed, setCollapsed] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    try { setCollapsed(localStorage.getItem('hv_sidebar_collapsed') === '1') } catch {}
    const mq = window.matchMedia('(max-width: 767px)')
    const apply = () => { setIsMobile(mq.matches); if (!mq.matches) setDrawerOpen(false) }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [])

  const toggleCollapsed = useCallback(() => {
    setCollapsed(c => {
      try { localStorage.setItem('hv_sidebar_collapsed', c ? '0' : '1') } catch {}
      return !c
    })
  }, [])

  // Close the mobile drawer on navigation
  useEffect(() => { setDrawerOpen(false) }, [pathname])

  useEffect(() => {
    if (!hasHydrated) return
    if (!user) router.push('/auth/login')
    else if (user.role === 'candidate') router.push('/dashboard')
  }, [user, hasHydrated, router])

  if (!hasHydrated) {
    return (
      <div style={{ ...sw, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff' }}>
        <div style={{ width: '28px', height: '28px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    )
  }
  if (!user) return null

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname.startsWith(href)

  const rail = !isMobile && collapsed
  const sidebarWidth = rail ? RAIL_W : SIDEBAR_W
  const sidebarVisible = !isMobile || drawerOpen

  return (
    <div style={{ ...sw, minHeight: '100vh', display: 'flex', background: '#fff' }}>

      {/* Mobile: hamburger + scrim */}
      {isMobile && (
        <button onClick={() => setDrawerOpen(true)} aria-label="Open menu"
          style={{
            position: 'fixed', top: '14px', left: '14px', zIndex: 30,
            width: '38px', height: '38px', display: drawerOpen ? 'none' : 'flex',
            alignItems: 'center', justifyContent: 'center',
            background: '#000', color: '#cae8a6', border: 'none', cursor: 'pointer',
            boxShadow: '0 2px 12px rgba(0,0,0,0.25)',
          }}>
          <Menu style={{ width: '17px', height: '17px' }} />
        </button>
      )}
      {isMobile && drawerOpen && (
        <div onClick={() => setDrawerOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 19 }} />
      )}

      <aside style={{
        width: `${sidebarWidth}px`, background: '#000', display: 'flex', flexDirection: 'column',
        position: 'fixed', height: '100%', zIndex: 20,
        transform: sidebarVisible ? 'translateX(0)' : 'translateX(-100%)',
        transition: 'width 0.22s cubic-bezier(0.4,0,0.2,1), transform 0.25s cubic-bezier(0.4,0,0.2,1)',
        overflow: 'hidden',
      }}>
        {/* Brand + collapse control */}
        <div style={{ padding: rail ? '24px 0' : '24px 20px', borderBottom: thinBorderLight, display: 'flex', alignItems: 'center', justifyContent: rail ? 'center' : 'space-between' }}>
          {!rail && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ color: '#fff', fontWeight: 500, fontSize: '17px', letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>HireView</span>
              <div style={{ width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%' }} />
            </div>
          )}
          {isMobile ? (
            <button onClick={() => setDrawerOpen(false)} aria-label="Close menu"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)', display: 'flex', padding: '4px' }}>
              <X style={{ width: '16px', height: '16px' }} />
            </button>
          ) : (
            <button onClick={toggleCollapsed} title={rail ? 'Expand sidebar' : 'Collapse sidebar'}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)', display: 'flex', padding: '4px', transition: 'color 0.15s' }}
              onMouseEnter={e => (e.currentTarget.style.color = '#cae8a6')}
              onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.4)')}>
              {rail ? <PanelLeftOpen style={{ width: '16px', height: '16px' }} /> : <PanelLeftClose style={{ width: '16px', height: '16px' }} />}
            </button>
          )}
        </div>

        <nav style={{ flex: 1, padding: rail ? '16px 8px' : '16px 10px' }}>
          {navItems.map(item => {
            const active = isActive(item.href, item.exact)
            return (
              <Link key={item.href} href={item.href} prefetch={true} title={rail ? item.label : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  justifyContent: rail ? 'center' : 'flex-start',
                  padding: rail ? '11px 0' : '10px 14px', marginBottom: '2px',
                  textDecoration: 'none',
                  fontSize: '13px', fontWeight: active ? 400 : 300,
                  background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
                  color: active ? '#fff' : 'rgba(255,255,255,0.42)',
                  transition: 'background 0.15s, color 0.15s',
                  whiteSpace: 'nowrap',
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.color = 'rgba(255,255,255,0.85)' }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.color = 'rgba(255,255,255,0.42)' }}>
                <item.icon style={{ width: '15px', height: '15px', flexShrink: 0 }} />
                {!rail && item.label}
              </Link>
            )
          })}
        </nav>

        <div style={{ padding: rail ? '14px 8px' : '14px 10px', borderTop: thinBorderLight }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: rail ? '8px 0' : '8px 14px', marginBottom: '4px', justifyContent: rail ? 'center' : 'flex-start' }}
            title={rail ? `${user.full_name} · ${user.email}` : undefined}>
            <div style={{
              width: '28px', height: '28px', borderRadius: '50%',
              background: 'rgba(202,232,166,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#cae8a6', fontSize: '11px', fontWeight: 500, flexShrink: 0,
            }}>
              {user.full_name[0].toUpperCase()}
            </div>
            {!rail && (
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ color: '#fff', fontSize: '12px', fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.full_name}</p>
                <p style={{ color: 'rgba(255,255,255,0.32)', fontSize: '10.5px', fontWeight: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</p>
              </div>
            )}
          </div>
          <button onClick={() => { clearAuth(); router.push('/auth/login') }} title={rail ? 'Sign out' : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              justifyContent: rail ? 'center' : 'flex-start',
              padding: rail ? '7px 0' : '7px 14px', width: '100%',
              background: 'none', border: 'none', cursor: 'pointer',
              fontFamily: "'Switzer', 'Inter', sans-serif",
              fontSize: '11.5px', fontWeight: 300, color: 'rgba(255,255,255,0.32)',
              transition: 'color 0.15s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = '#f87171')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.32)')}>
            <LogOut style={{ width: '13px', height: '13px', flexShrink: 0 }} />
            {!rail && 'Sign out'}
          </button>
        </div>
      </aside>

      <main style={{
        flex: 1,
        marginLeft: isMobile ? 0 : `${sidebarWidth}px`,
        minHeight: '100vh', background: '#fff',
        transition: 'margin-left 0.22s cubic-bezier(0.4,0,0.2,1)',
        paddingTop: isMobile ? '56px' : 0,   // clears the fixed hamburger on phones
        minWidth: 0,                          // lets tables shrink instead of overflowing the page
      }}>
        {children}
      </main>
      <MobileNudge />
    </div>
  )
}
