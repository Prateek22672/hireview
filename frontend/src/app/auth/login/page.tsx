'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import toast from 'react-hot-toast'
import { authApi } from '@/lib/api'
import { useAuthStore } from '@/store/auth'
import { Loader2 } from 'lucide-react'

const schema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Required'),
})

// ── Botanical palm SVG ────────────────────────────────────────────────────
function PalmFronds() {
  return (
    <svg
      className="absolute inset-0 w-full h-full"
      viewBox="0 0 900 320"
      preserveAspectRatio="xMidYMid slice"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g stroke="#3a6b1e" fill="none">
        {/* ── Frond A — main sweeping diagonal ── */}
        <path d="M900 310 C780 265 650 235 500 220 C420 213 350 212 290 218" strokeWidth="2.5" opacity="0.3" />
        {/* upper leaflets */}
        <path d="M840 292 C858 250 862 200 855 148" strokeWidth="1.4" opacity="0.22" />
        <path d="M790 273 C806 231 809 180 800 128" strokeWidth="1.4" opacity="0.22" />
        <path d="M740 257 C754 215 755 163 744 112" strokeWidth="1.4" opacity="0.2" />
        <path d="M690 244 C702 202 701 150 688 99" strokeWidth="1.3" opacity="0.2" />
        <path d="M640 234 C650 191 647 139 633 89" strokeWidth="1.3" opacity="0.18" />
        <path d="M590 225 C598 182 594 131 578 81" strokeWidth="1.2" opacity="0.17" />
        <path d="M540 219 C546 176 540 124 524 76" strokeWidth="1.2" opacity="0.16" />
        <path d="M490 215 C494 172 487 120 470 73" strokeWidth="1.1" opacity="0.15" />
        <path d="M440 212 C442 169 434 117 416 71" strokeWidth="1.1" opacity="0.14" />
        <path d="M390 211 C390 168 381 116 362 71" strokeWidth="1.0" opacity="0.13" />
        <path d="M340 211 C338 168 328 116 308 72" strokeWidth="1.0" opacity="0.12" />
        <path d="M290 213 C286 170 276 119 255 75" strokeWidth="1.0" opacity="0.11" />
        {/* lower leaflets */}
        <path d="M840 292 C846 300 845 310 840 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M790 273 C794 288 792 305 786 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M740 257 C742 272 740 290 734 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M690 244 C690 260 688 278 684 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M640 234 C638 250 636 268 634 320" strokeWidth="1.2" opacity="0.14" />
        <path d="M590 225 C586 242 584 262 584 320" strokeWidth="1.1" opacity="0.13" />
        <path d="M540 219 C534 236 532 258 534 320" strokeWidth="1.1" opacity="0.13" />
        <path d="M490 215 C482 233 480 256 484 320" strokeWidth="1.0" opacity="0.12" />

        {/* ── Frond B — higher arc, different angle ── */}
        <path d="M900 240 C780 205 650 190 510 198 C460 201 410 208 370 220" strokeWidth="2" opacity="0.2" />
        <path d="M840 225 C856 185 858 138 848 90" strokeWidth="1.2" opacity="0.16" />
        <path d="M790 210 C804 170 804 122 792 75" strokeWidth="1.2" opacity="0.15" />
        <path d="M740 198 C752 158 750 110 736 64" strokeWidth="1.1" opacity="0.14" />
        <path d="M690 190 C700 150 696 102 680 57" strokeWidth="1.1" opacity="0.13" />
        <path d="M640 184 C648 144 642 96 626 52" strokeWidth="1.0" opacity="0.12" />
        <path d="M590 180 C596 140 589 92 572 49" strokeWidth="1.0" opacity="0.11" />

        {/* ── Frond C — low sweeping, wide fan at right ── */}
        <path d="M900 280 C820 268 740 268 670 280 C620 288 580 300 550 316" strokeWidth="1.8" opacity="0.18" />
        <path d="M830 270 C842 242 844 208 836 172" strokeWidth="1.1" opacity="0.14" />
        <path d="M780 268 C790 240 790 206 780 170" strokeWidth="1.1" opacity="0.13" />
        <path d="M730 270 C738 242 736 208 724 172" strokeWidth="1.0" opacity="0.13" />
        <path d="M680 274 C686 246 682 212 668 177" strokeWidth="1.0" opacity="0.12" />
        <path d="M630 280 C634 252 628 219 612 185" strokeWidth="1.0" opacity="0.11" />
        <path d="M830 270 C840 290 840 308 832 320" strokeWidth="1.0" opacity="0.12" />
        <path d="M780 268 C788 288 788 308 782 320" strokeWidth="1.0" opacity="0.12" />

        {/* ── Frond D — distant background frond ── */}
        <path d="M900 195 C800 170 680 162 560 172 C500 177 450 188 410 205" strokeWidth="1.5" opacity="0.12" />
        <path d="M820 180 C830 148 828 110 816 72" strokeWidth="0.9" opacity="0.09" />
        <path d="M760 168 C768 136 764 98 750 61" strokeWidth="0.9" opacity="0.09" />
        <path d="M700 162 C706 130 700 92 684 56" strokeWidth="0.8" opacity="0.08" />

        {/* ── Filled silhouette shapes for depth ── */}
      </g>

      {/* Semi-transparent filled leaf shapes for depth */}
      <g fill="#2d5a18" fillOpacity="0.07">
        <path d="M900 310 C820 270 720 248 620 248 C680 230 740 205 800 168 C840 148 876 125 900 98 Z" />
        <path d="M900 240 C830 212 740 200 650 208 C700 190 756 168 810 140 C850 120 880 98 900 75 Z" />
        <path d="M900 280 C840 272 770 276 710 292 C760 270 808 244 848 210 L900 200 Z" />
      </g>
    </svg>
  )
}

// ── Login page ────────────────────────────────────────────────────────────
export default function LoginPage() {
  const router = useRouter()
  const { setAuth } = useAuthStore()
  const [loading, setLoading] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema) })

  const [redirecting, setRedirecting] = useState(false)

  const onSubmit = async (data: any) => {
    setLoading(true)
    try {
      const res = await authApi.login(data.email, data.password)
      const { user, access_token, refresh_token } = res.data
      setAuth(user, access_token, refresh_token)
      toast.success(`Welcome back, ${user.full_name.split(' ')[0]}`)
      // Show a brief loading overlay BEFORE navigating. Eliminates the "freeze
      // then suddenly the dashboard" jolt — the user sees a smooth transition.
      setRedirecting(true)
      // Give the toast a beat to land + the overlay to fade in
      await new Promise(r => setTimeout(r, 350))
      router.push(
        user.role === 'recruiter' || user.role === 'admin' ? '/recruiter' : '/dashboard'
      )
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Invalid email or password')
      setLoading(false)
    }
  }

  return (
    <div
      className="min-h-screen flex bg-white"
      style={{ fontFamily: "'Switzer', 'Inter', sans-serif", position: 'relative' }}
    >
      {/* Sticky top nav: Back to home + Browse jobs. Important for users who
          landed here from somewhere they want to go back to. */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20,
        padding: '20px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <Link href="/"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.5)' }}>
          ← Back to home
        </Link>
        <Link href="/jobs"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.5)' }}>
          Browse open jobs →
        </Link>
      </div>

      {/* Redirect overlay — smooth bridge from login to dashboard, no freeze */}
      {redirecting && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(255,255,255,0.95)',
          backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexDirection: 'column', gap: '14px', animation: 'fadeIn 0.2s ease-out',
        }}>
          <style>{`@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }`}</style>
          <div style={{ width: '34px', height: '34px', border: '2px solid rgba(0,0,0,0.08)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.55)' }}>Loading your workspace…</p>
        </div>
      )}

      {/* ══════════════════════════════════════════════
          Left editorial panel
      ══════════════════════════════════════════════ */}
      <div className="hidden lg:flex lg:w-[54%] flex-col" style={{ minHeight: '100vh' }}>

        {/* ── Top white section ── */}
        <div
          className="bg-white flex flex-col"
          style={{ flex: '0 0 54%', padding: '44px 52px 40px 52px' }}
        >
          {/* Brand */}
          <div className="flex items-center gap-2 mb-auto">
            <span
              className="text-black"
              style={{ fontWeight: 300, fontSize: '18px', letterSpacing: '-0.02em' }}
            >
              HireView
            </span>
            <div className="w-1.5 h-1.5 rounded-full bg-black" />
          </div>

          {/* Heading + divider + tagline row */}
          <div className="flex items-end gap-0 mt-12">
            {/* Large thin heading */}
            <div style={{ flex: 1 }}>
              <h1
                className="text-black"
                style={{
                  fontWeight: 300,
                  fontSize: '3.4rem',
                  lineHeight: 1.07,
                  letterSpacing: '-0.035em',
                }}
              >
                Interviews<br />
                that<br />
                actually<br />
                work.
              </h1>
            </div>

            {/* Vertical divider + tagline (mirrors reference exactly) */}
            <div className="flex items-start gap-5 pb-1" style={{ width: '190px', flexShrink: 0 }}>
              <div
                className="bg-black/20 shrink-0"
                style={{ width: '1px', height: '90px', marginTop: '6px' }}
              />
              <div>
                <p
                  className="text-black leading-relaxed mb-5"
                  style={{ fontWeight: 300, fontSize: '13px', color: '#00000088', maxWidth: '145px' }}
                >
                  AI-powered hiring for structured technical interviews at scale.
                </p>
                <p
                  className="text-black uppercase tracking-widest"
                  style={{ fontSize: '9px', fontWeight: 500, color: '#00000040', letterSpacing: '0.12em' }}
                >
                  AI-Powered Hiring
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ── Bottom sage green botanical section ── */}
        <div
          className="relative overflow-hidden"
          style={{
            flex: '1 1 46%',
            background: 'linear-gradient(160deg, #d8f0bf 0%, #c8e8aa 40%, #bde0a0 100%)',
          }}
        >
          <PalmFronds />

          {/* Feature chips — bottom left */}
          <div className="absolute bottom-8 left-13 flex flex-wrap gap-2" style={{ left: '52px' }}>
            {['AI Voice Interview', 'Code Sandbox', 'Proctoring', 'Smart Reports'].map((f) => (
              <span
                key={f}
                className="px-3 py-1.5 rounded-full border border-black/15 text-black/55 backdrop-blur-sm"
                style={{
                  fontWeight: 300,
                  fontSize: '11px',
                  background: 'rgba(255,255,255,0.35)',
                  letterSpacing: '0.01em',
                }}
              >
                {f}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════
          Right form panel
      ══════════════════════════════════════════════ */}
      <div className="flex-1 flex items-center justify-center bg-white" style={{ padding: 'clamp(24px, 6vw, 48px) clamp(20px, 5vw, 40px)' }}>
        <style>{`
          @keyframes hv-auth-rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
          .hv-auth-stagger > * { opacity: 0; animation: hv-auth-rise 0.7s cubic-bezier(0.16,1,0.3,1) forwards; }
          .hv-auth-stagger > *:nth-child(1) { animation-delay: 0.04s; }
          .hv-auth-stagger > *:nth-child(2) { animation-delay: 0.12s; }
          .hv-auth-stagger > *:nth-child(3) { animation-delay: 0.2s; }
          .hv-auth-stagger > *:nth-child(4) { animation-delay: 0.28s; }
          .hv-auth-stagger > *:nth-child(5) { animation-delay: 0.36s; }
          .hv-auth-stagger > *:nth-child(6) { animation-delay: 0.44s; }
        `}</style>
        <div className="hv-auth-stagger" style={{ width: '100%', maxWidth: '340px', display: 'flex', flexDirection: 'column' }}>

          {/* Mobile brand */}
          <div className="lg:hidden mb-12">
            <span
              className="text-black"
              style={{ fontWeight: 300, fontSize: '20px', letterSpacing: '-0.02em' }}
            >
              HireView
            </span>
          </div>

          {/* Heading */}
          <div style={{ marginBottom: '40px' }}>
            <h2
              className="text-black"
              style={{
                fontWeight: 300,
                fontSize: '2rem',
                letterSpacing: '-0.03em',
                lineHeight: 1.1,
                marginBottom: '8px',
              }}
            >
              Sign in
            </h2>
            <p
              style={{ fontWeight: 300, fontSize: '13.5px', color: '#00000050' }}
            >
              Enter your credentials to continue
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit(onSubmit)} style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>

            {/* Email */}
            <div>
              <label
                className="block uppercase text-black/40"
                style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', marginBottom: '10px' }}
              >
                Email address
              </label>
              <input
                {...register('email')}
                type="email"
                placeholder="you@company.com"
                autoComplete="email"
                className="w-full bg-transparent text-black focus:outline-none transition-colors duration-150"
                style={{
                  fontFamily: "'Switzer', 'Inter', sans-serif",
                  fontWeight: 300,
                  fontSize: '14px',
                  border: 'none',
                  borderBottom: '1px solid rgba(0,0,0,0.15)',
                  paddingBottom: '10px',
                  paddingTop: '2px',
                  color: '#000',
                }}
                onFocus={(e) => (e.currentTarget.style.borderBottomColor = 'rgba(0,0,0,0.8)')}
                onBlur={(e) => (e.currentTarget.style.borderBottomColor = 'rgba(0,0,0,0.15)')}
              />
              {errors.email && (
                <p style={{ fontWeight: 300, fontSize: '11.5px', color: '#dc2626', marginTop: '5px' }}>
                  {errors.email.message as string}
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label
                className="block uppercase text-black/40"
                style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', marginBottom: '10px' }}
              >
                Password
              </label>
              <input
                {...register('password')}
                type="password"
                placeholder="••••••••"
                autoComplete="current-password"
                className="w-full bg-transparent text-black focus:outline-none transition-colors duration-150"
                style={{
                  fontFamily: "'Switzer', 'Inter', sans-serif",
                  fontWeight: 300,
                  fontSize: '14px',
                  border: 'none',
                  borderBottom: '1px solid rgba(0,0,0,0.15)',
                  paddingBottom: '10px',
                  paddingTop: '2px',
                  color: '#000',
                }}
                onFocus={(e) => (e.currentTarget.style.borderBottomColor = 'rgba(0,0,0,0.8)')}
                onBlur={(e) => (e.currentTarget.style.borderBottomColor = 'rgba(0,0,0,0.15)')}
              />
              {errors.password && (
                <p style={{ fontWeight: 300, fontSize: '11.5px', color: '#dc2626', marginTop: '5px' }}>
                  {errors.password.message as string}
                </p>
              )}
            </div>

            {/* Submit */}
            <div style={{ paddingTop: '8px' }}>
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 bg-black text-white transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  fontFamily: "'Switzer', 'Inter', sans-serif",
                  fontWeight: 400,
                  fontSize: '13.5px',
                  letterSpacing: '0.02em',
                  padding: '14px 0',
                }}
                onMouseEnter={(e) => !loading && (e.currentTarget.style.background = 'rgba(0,0,0,0.82)')}
                onMouseLeave={(e) => !loading && (e.currentTarget.style.background = '#000')}
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Sign in
              </button>
            </div>
          </form>

          {/* Register link */}
          <p
            className="text-center text-black/35 mt-8"
            style={{ fontWeight: 300, fontSize: '13px' }}
          >
            No account?{' '}
            <Link
              href="/auth/register"
              className="text-black transition-colors"
              style={{ textDecoration: 'underline', textUnderlineOffset: '3px' }}
            >
              Create one
            </Link>
          </p>

          {/* Demo credentials */}
          <div
            style={{
              marginTop: '40px',
              paddingTop: '28px',
              borderTop: '1px solid rgba(0,0,0,0.08)',
            }}
          >
            <p
              className="uppercase text-black/25"
              style={{ fontWeight: 500, fontSize: '9px', letterSpacing: '0.12em', marginBottom: '10px' }}
            >
              Demo credentials
            </p>
            <p className="font-mono text-black/35" style={{ fontSize: '11px', fontWeight: 300, marginBottom: '3px' }}>
              recruiter@demo.com / password123
            </p>
            <p className="font-mono text-black/35" style={{ fontSize: '11px', fontWeight: 300 }}>
              candidate@demo.com / password123
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}