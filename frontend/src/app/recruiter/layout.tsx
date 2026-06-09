'use client'
import { useEffect } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/store/auth'
import { LayoutDashboard, Briefcase, Users, FileText, Settings, LogOut, Activity } from 'lucide-react'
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

export default function RecruiterLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { user, clearAuth, hasHydrated } = useAuthStore()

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

  return (
    <div style={{ ...sw, minHeight: '100vh', display: 'flex', background: '#fff' }}>
      <aside style={{
        width: '240px', background: '#000', display: 'flex', flexDirection: 'column',
        position: 'fixed', height: '100%', zIndex: 10,
      }}>
        <div style={{ padding: '24px 20px', borderBottom: thinBorderLight }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ color: '#fff', fontWeight: 500, fontSize: '17px', letterSpacing: '-0.02em' }}>HireView</span>
            <div style={{ width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%' }} />
          </div>
        </div>

        <nav style={{ flex: 1, padding: '16px 10px' }}>
          {navItems.map(item => {
            const active = isActive(item.href, item.exact)
            return (
              <Link key={item.href} href={item.href} prefetch={true}
                style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '10px 14px', marginBottom: '2px',
                  textDecoration: 'none',
                  fontSize: '13px', fontWeight: active ? 400 : 300,
                  background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
                  color: active ? '#fff' : 'rgba(255,255,255,0.42)',
                  transition: 'background 0.15s, color 0.15s',
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.color = 'rgba(255,255,255,0.85)' }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.color = 'rgba(255,255,255,0.42)' }}>
                <item.icon style={{ width: '15px', height: '15px', flexShrink: 0 }} />
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div style={{ padding: '14px 10px', borderTop: thinBorderLight }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 14px', marginBottom: '4px' }}>
            <div style={{
              width: '28px', height: '28px', borderRadius: '50%',
              background: 'rgba(202,232,166,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#cae8a6', fontSize: '11px', fontWeight: 500, flexShrink: 0,
            }}>
              {user.full_name[0].toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ color: '#fff', fontSize: '12px', fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.full_name}</p>
              <p style={{ color: 'rgba(255,255,255,0.32)', fontSize: '10.5px', fontWeight: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</p>
            </div>
          </div>
          <button onClick={() => { clearAuth(); router.push('/auth/login') }}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              padding: '7px 14px', width: '100%',
              background: 'none', border: 'none', cursor: 'pointer',
              fontFamily: "'Switzer', 'Inter', sans-serif",
              fontSize: '11.5px', fontWeight: 300, color: 'rgba(255,255,255,0.32)',
              transition: 'color 0.15s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = '#f87171')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.32)')}>
            <LogOut style={{ width: '13px', height: '13px' }} />
            Sign out
          </button>
        </div>
      </aside>

      <main style={{ flex: 1, marginLeft: '240px', minHeight: '100vh', background: '#fff' }}>
        {children}
      </main>
      <MobileNudge />
    </div>
  )
}
