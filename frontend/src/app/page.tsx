'use client'
import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/auth'
import Link from 'next/link'
import {
  ArrowRight, CheckCircle2, Upload,
  Mic, Shield, Brain, Zap, FileText,
  Users, Building2,
} from 'lucide-react'

// ── Palm botanical SVG ─────────────────────────────────────────────────────
function PalmFronds() {
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 900 320" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
      <g stroke="#3a6b1e" fill="none">
        <path d="M900 310 C780 265 650 235 500 220 C420 213 350 212 290 218" strokeWidth="2.5" opacity="0.3" />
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
        <path d="M840 292 C846 300 845 310 840 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M790 273 C794 288 792 305 786 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M740 257 C742 272 740 290 734 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M690 244 C690 260 688 278 684 320" strokeWidth="1.2" opacity="0.15" />
        <path d="M640 234 C638 250 636 268 634 320" strokeWidth="1.2" opacity="0.14" />
        <path d="M590 225 C586 242 584 262 584 320" strokeWidth="1.1" opacity="0.13" />
        <path d="M540 219 C534 236 532 258 534 320" strokeWidth="1.1" opacity="0.13" />
        <path d="M490 215 C482 233 480 256 484 320" strokeWidth="1.0" opacity="0.12" />
        <path d="M900 240 C780 205 650 190 510 198 C460 201 410 208 370 220" strokeWidth="2" opacity="0.2" />
        <path d="M840 225 C856 185 858 138 848 90" strokeWidth="1.2" opacity="0.16" />
        <path d="M790 210 C804 170 804 122 792 75" strokeWidth="1.2" opacity="0.15" />
        <path d="M740 198 C752 158 750 110 736 64" strokeWidth="1.1" opacity="0.14" />
        <path d="M690 190 C700 150 696 102 680 57" strokeWidth="1.1" opacity="0.13" />
        <path d="M640 184 C648 144 642 96 626 52" strokeWidth="1.0" opacity="0.12" />
        <path d="M590 180 C596 140 589 92 572 49" strokeWidth="1.0" opacity="0.11" />
        <path d="M900 280 C820 268 740 268 670 280 C620 288 580 300 550 316" strokeWidth="1.8" opacity="0.18" />
        <path d="M830 270 C842 242 844 208 836 172" strokeWidth="1.1" opacity="0.14" />
        <path d="M780 268 C790 240 790 206 780 170" strokeWidth="1.1" opacity="0.13" />
        <path d="M730 270 C738 242 736 208 724 172" strokeWidth="1.0" opacity="0.13" />
        <path d="M680 274 C686 246 682 212 668 177" strokeWidth="1.0" opacity="0.12" />
        <path d="M630 280 C634 252 628 219 612 185" strokeWidth="1.0" opacity="0.11" />
        <path d="M830 270 C840 290 840 308 832 320" strokeWidth="1.0" opacity="0.12" />
        <path d="M780 268 C788 288 788 308 782 320" strokeWidth="1.0" opacity="0.12" />
        <path d="M900 195 C800 170 680 162 560 172 C500 177 450 188 410 205" strokeWidth="1.5" opacity="0.12" />
        <path d="M820 180 C830 148 828 110 816 72" strokeWidth="0.9" opacity="0.09" />
        <path d="M760 168 C768 136 764 98 750 61" strokeWidth="0.9" opacity="0.09" />
        <path d="M700 162 C706 130 700 92 684 56" strokeWidth="0.8" opacity="0.08" />
      </g>
      <g fill="#2d5a18" fillOpacity="0.07">
        <path d="M900 310 C820 270 720 248 620 248 C680 230 740 205 800 168 C840 148 876 125 900 98 Z" />
        <path d="M900 240 C830 212 740 200 650 208 C700 190 756 168 810 140 C850 120 880 98 900 75 Z" />
        <path d="M900 280 C840 272 770 276 710 292 C760 270 808 244 848 210 L900 200 Z" />
      </g>
    </svg>
  )
}

// ── Section label ─────────────────────────────────────────────────────────
function SectionLabel({ label, light }: { label: string; light?: boolean }) {
  return (
    <div className="flex items-center gap-4" style={{ marginBottom: '56px' }}>
      <p style={{
        fontWeight: 500, fontSize: '10px', letterSpacing: '0.12em',
        textTransform: 'uppercase', color: light ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)',
        whiteSpace: 'nowrap',
      }}>
        {label}
      </p>
      <div style={{ flex: 1, height: '1px', background: light ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }} />
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────
export default function Home() {
  const router = useRouter()
  const { user, hasHydrated } = useAuthStore()
  const statementRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!hasHydrated || !user) return
    if (user.role === 'recruiter' || user.role === 'admin') router.replace('/recruiter')
    else router.replace('/dashboard')
  }, [user, hasHydrated, router])

  // ── Scroll-reveal: statement heading lines ──
  useEffect(() => {
    const wrapper = statementRef.current
    if (!wrapper) return
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        wrapper.querySelectorAll<HTMLElement>('.rl').forEach((el, i) => {
          setTimeout(() => {
            el.style.opacity = '1'
            el.style.transform = 'translateY(0)'
          }, i * 115)
        })
        obs.disconnect()
      },
      { threshold: 0.12 }
    )
    obs.observe(wrapper)
    return () => obs.disconnect()
  }, [])

  // ── Scroll-reveal: general fade-up sections ──
  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach(e => {
          if (!e.isIntersecting) return
          ;(e.target as HTMLElement).style.opacity = '1'
          ;(e.target as HTMLElement).style.transform = 'translateY(0)'
          obs.unobserve(e.target)
        })
      },
      { threshold: 0.08, rootMargin: '0px 0px -32px 0px' }
    )
    document.querySelectorAll('[data-fade]').forEach(el => obs.observe(el))
    return () => obs.disconnect()
  }, [])

  const rlStyle: React.CSSProperties = {
    display: 'block',
    opacity: 0,
    transform: 'translateY(60px)',
    transition: 'opacity 0.95s cubic-bezier(0.16,1,0.3,1), transform 0.95s cubic-bezier(0.16,1,0.3,1)',
    fontWeight: 300,
    fontSize: 'clamp(2.8rem, 6vw, 6.2rem)',
    letterSpacing: '-0.045em',
    lineHeight: 1.02,
    color: '#000',
  }

  const fadeStyle: React.CSSProperties = {
    opacity: 0,
    transform: 'translateY(24px)',
    transition: 'opacity 0.75s ease, transform 0.75s ease',
  }

  return (
    <div className="min-h-screen bg-white" style={{ fontFamily: "'Switzer', 'Inter', sans-serif" }}>

      {/* ═══════════════════════════════════════════
          NAV
      ═══════════════════════════════════════════ */}
      <nav className="sticky top-0 z-50 bg-white" style={{ borderBottom: '1px solid rgba(0,0,0,0.08)' }}>
        <div className="w-full max-w-screen-xl mx-auto px-8 lg:px-16 flex items-center justify-between" style={{ height: '56px' }}>
          <Link href="/" className="flex items-center gap-2">
            <span style={{ fontWeight: 300, fontSize: '17px', letterSpacing: '-0.02em', color: '#000' }}>HireView</span>
            <div style={{ width: '5px', height: '5px', background: '#000', borderRadius: '50%' }} />
          </Link>
          <div className="flex items-center">
            <Link href="/demo" style={{ fontWeight: 400, fontSize: '13.5px', color: '#3d6b22', padding: '8px 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ display: 'inline-block', width: '6px', height: '6px', background: '#cae8a6', borderRadius: '50%' }} />
              Try the demo
            </Link>
            <Link href="/jobs" style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.48)', padding: '8px 14px' }}>
              Browse jobs
            </Link>
            <Link href="/auth/login" style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.48)', padding: '8px 14px' }}>
              Sign in
            </Link>
            <Link href="/auth/register" className="inline-flex items-center gap-1.5 bg-black hover:bg-black/85 transition-colors" style={{ fontWeight: 400, fontSize: '13.5px', color: '#fff', padding: '9px 18px' }}>
              Get started <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      </nav>

      {/* ═══════════════════════════════════════════
          HERO — restrained above fold
          No giant heading here. Just the tagline + CTA.
          The big statement lives below (scroll-revealed).
      ═══════════════════════════════════════════ */}
      <section className="flex flex-col" style={{ height: 'calc(100vh - 56px)', minHeight: '580px' }}>

        {/* White top — comfortable medium tagline, not a giant heading */}
        <div className="flex-1 bg-white flex flex-col justify-end">
          <div className="w-full max-w-screen-xl mx-auto px-8 lg:px-16 pb-12 lg:pb-14 pt-12 lg:pt-0">
            <div className="flex flex-col lg:flex-row lg:items-end gap-10 lg:gap-0">

              {/* Left: elegant tagline (calm, not screaming) */}
              <div className="flex-1 lg:pr-14">
                <h1
                  style={{
                    fontWeight: 300,
                    fontSize: 'clamp(3rem, 6.9vw, 7rem)',
                    letterSpacing: '-0.03em',
                    lineHeight: 1.18,
                    color: '#000',
                  }}
                >
                  Interviews that<br />
                  actually work.
                </h1>
              </div>

              {/* Right: divider + description + CTA — mirrors reference image exactly */}
              <div className="flex gap-6 lg:flex-shrink-0 items-start lg:pb-1" style={{ maxWidth: '340px' }}>
                <div
                  className="hidden lg:block shrink-0"
                  style={{ width: '1px', height: '88px', background: 'rgba(0,0,0,0.15)', marginTop: '4px' }}
                />
                <div>
                  <p style={{ fontWeight: 300, fontSize: '13.5px', lineHeight: 1.7, color: 'rgba(0,0,0,0.52)', maxWidth: '280px', marginTop: '6px', marginBottom: '36px' }}>
                    Personalized AI interviews for every applicant — grounded in their actual resume. Ranked shortlist with integrity scores and video evidence.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <Link
                      href="/demo"
                      className="inline-flex items-center justify-between transition-colors"
                      style={{
                        fontWeight: 400, fontSize: '13.5px', color: '#000',
                        padding: '13px 20px', maxWidth: '250px', letterSpacing: '0.01em',
                        background: '#cae8a6', border: '1px solid rgba(61,107,34,0.25)',
                      }}
                    >
                      Try a demo interview <ArrowRight size={14} />
                    </Link>
                    <Link
                      href="/auth/register"
                      className="inline-flex items-center justify-between bg-black hover:bg-black/85 transition-colors"
                      style={{ fontWeight: 400, fontSize: '13.5px', color: '#fff', padding: '13px 20px', maxWidth: '250px', letterSpacing: '0.01em' }}
                    >
                      Start free — no card <ArrowRight size={14} />
                    </Link>
                    <Link href="/auth/login" style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.4)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                      Sign in to your account
                    </Link>
                  </div>
                  <p style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.24)', marginTop: '18px' }}>
                    Demo interview · no signup · 10 minutes
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Green botanical — "AI-Powered Hiring Platform" lives here as a tasteful chip */}
        <div
          className="relative overflow-hidden"
          style={{ flex: '0 0 42%', background: 'linear-gradient(160deg, #d8f0bf 0%, #c8e8aa 40%, #bde0a0 100%)' }}
        >
          <PalmFronds />

          {/* Metrics grid — bottom anchored */}
          <div className="absolute bottom-0 left-0 right-0 max-w-screen-xl mx-auto px-8 lg:px-16" style={{ paddingBottom: '36px' }}>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-12">
              {[
                ['60 sec', 'Schedule 100 interviews'],
                ['$0', 'Voice & proctoring cost'],
                ['~3 sec', 'Per resume parsed'],
                ['24 / 7', 'Available — no scheduling'],
              ].map(([v, l]) => (
                <div key={l}>
                  <p style={{ fontWeight: 300, fontSize: 'clamp(1.4rem, 3vw, 2rem)', letterSpacing: '-0.04em', color: '#000', marginBottom: '4px' }}>{v}</p>
                  <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.4)' }}>{l}</p>
                </div>
              ))}
            </div>
          </div>

          {/* "AI-Powered Hiring Platform" — glass chip, top-right, elegant and unobtrusive */}
          <div className="absolute" style={{ top: '20px', right: '64px' }}>
            <span
              style={{
                fontWeight: 400, fontSize: '10px', letterSpacing: '0.09em',
                textTransform: 'uppercase', color: 'rgba(0,0,0,0.42)',
                background: 'rgba(255,255,255,0.38)', padding: '5px 12px',
                borderRadius: '20px', border: '1px solid rgba(255,255,255,0.55)',
                backdropFilter: 'blur(4px)',
              }}
            >
              AI-Powered Hiring Platform
            </span>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          STATEMENT — the big headline, revealed on scroll
          Each line slides up independently with staggered delay.
      ═══════════════════════════════════════════ */}
      <section style={{ borderTop: '1px solid rgba(0,0,0,0.07)', padding: '96px 0 104px' }}>
        <div className="w-full max-w-screen-xl mx-auto px-8 lg:px-16" ref={statementRef}>
          {['Interview 100', 'candidates in the', 'time it takes to', 'interview one.'].map((line, i) => (
            <span key={i} className="rl" style={rlStyle}>{line}</span>
          ))}
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          PROBLEM → SOLUTION
      ═══════════════════════════════════════════ */}
      <section className="py-24 lg:py-36 px-8 lg:px-16" style={{ borderTop: '1px solid rgba(0,0,0,0.07)' }}>
        <div className="max-w-screen-xl mx-auto" data-fade style={fadeStyle}>
          <SectionLabel label="The problem" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-14 lg:gap-0">
            <div className="lg:pr-16 lg:border-r" style={{ borderColor: 'rgba(0,0,0,0.08)' }}>
              <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.3)', marginBottom: '16px' }}>
                The old way
              </p>
              <h2 style={{ fontWeight: 300, fontSize: 'clamp(1.6rem, 3vw, 2.4rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.12, marginBottom: '32px' }}>
                100 applicants.<br />One inbox.<br />No time.
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {[
                  'Manually create 100 interview slots',
                  'Type every name, email, phone',
                  'Ask the same generic questions to everyone',
                  'Hope no one is cheating on the call',
                  'Pay $50–$150 per interview to a vendor',
                ].map(item => (
                  <div key={item} className="flex gap-3 items-start">
                    <span style={{ color: 'rgba(0,0,0,0.22)', fontSize: '14px', marginTop: '2px', flexShrink: 0 }}>✗</span>
                    <span style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.52)', lineHeight: 1.65 }}>{item}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="lg:pl-16">
              <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.3)', marginBottom: '16px' }}>
                With HireView
              </p>
              <h2 style={{ fontWeight: 300, fontSize: 'clamp(1.6rem, 3vw, 2.4rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.12, marginBottom: '32px' }}>
                Drop the resumes.<br />Walk away.
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {[
                  'Drag in a folder of PDFs — we parse all 100',
                  'Personalized interview links generated in seconds',
                  'Each candidate gets resume-grounded questions',
                  'Live face-match + integrity scoring built in',
                  'Ranked shortlist with AI recommendation, ready to call',
                ].map(item => (
                  <div key={item} className="flex gap-3 items-start">
                    <CheckCircle2 style={{ width: '15px', height: '15px', color: '#4a8a2a', flexShrink: 0, marginTop: '3px' }} />
                    <span style={{ fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.52)', lineHeight: 1.65 }}>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          FEATURES — editorial numbered grid
      ═══════════════════════════════════════════ */}
      <section className="py-24 lg:py-36 px-8 lg:px-16" style={{ borderTop: '1px solid rgba(0,0,0,0.07)' }}>
        <div className="max-w-screen-xl mx-auto">
          <div data-fade style={fadeStyle}>
            <SectionLabel label="Platform" />
            <h2 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 4vw, 3.8rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.08, marginBottom: '64px' }}>
              Everything hiring needs.<br />
              <span style={{ color: 'rgba(0,0,0,0.3)' }}>Nothing it doesn't.</span>
            </h2>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3" style={{ borderTop: '1px solid rgba(0,0,0,0.09)' }}>
            {[
              { n: '01', icon: <Brain size={17} />, title: 'Resume intelligence (RAG)', body: 'Any resume, any layout — parsed into a structured profile and semantically chunked. The AI interviewer reads it before the call and asks about their actual projects and impact claims.' },
              { n: '02', icon: <Zap size={17} />, title: 'JD-match shortlisting', body: 'Every applicant scored against your job description — skill overlap, experience depth, AI reasoning. Ranked shortlist with "AI pick" flags. You keep the final call.' },
              { n: '03', icon: <Mic size={17} />, title: 'Live voice interviewer', body: 'A real-time speech-to-speech AI holds the conversation — natural voice, instant turn-taking, resume-aware follow-ups. No headsets, no plugins.' },
              { n: '04', icon: <Shield size={17} />, title: 'Integrity + one-time links', body: 'Face match, tab-switch and phone detection, live integrity score. Every interview link works exactly once — completed interviews can\'t be reopened or replayed.' },
              { n: '05', icon: <Upload size={17} />, title: 'Bulk resume import', body: 'Drop a folder of PDFs. Name, email, skills and experience extracted in seconds; personalized interview links generated for all of them at once.' },
              { n: '06', icon: <FileText size={17} />, title: 'Instant review + decisions', body: 'Scoring runs the moment an interview ends. Pending → In review → Accepted / Rejected — the candidate sees their status live. No silent rejections.' },
            ].map((f, i) => (
              <div
                key={f.n}
                data-fade
                style={{
                  ...fadeStyle,
                  padding: '32px 28px',
                  borderBottom: '1px solid rgba(0,0,0,0.09)',
                  borderRight: i % 3 !== 2 ? '1px solid rgba(0,0,0,0.09)' : undefined,
                  transitionDelay: `${(i % 3) * 0.08}s`,
                }}
              >
                <div className="flex items-center justify-between" style={{ marginBottom: '24px' }}>
                  <span style={{ fontWeight: 300, fontSize: '11px', color: 'rgba(0,0,0,0.26)', letterSpacing: '0.04em' }}>{f.n}</span>
                  <span style={{ color: 'rgba(0,0,0,0.32)' }}>{f.icon}</span>
                </div>
                <h3 style={{ fontWeight: 400, fontSize: '15px', color: '#000', marginBottom: '10px', letterSpacing: '-0.01em' }}>{f.title}</h3>
                <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.5)', lineHeight: 1.75 }}>{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          HOW IT WORKS — black section
      ═══════════════════════════════════════════ */}
      <section className="py-24 lg:py-36 px-8 lg:px-16" style={{ background: '#000' }}>
        <div className="max-w-screen-xl mx-auto">
          <div data-fade style={fadeStyle}>
            <SectionLabel label="How it works" light />
            <h2 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 4vw, 3.8rem)', letterSpacing: '-0.035em', color: '#fff', lineHeight: 1.08, marginBottom: '64px' }}>
              A 60-second workflow.<br />
              <span style={{ color: 'rgba(255,255,255,0.28)' }}>From inbox to interviews.</span>
            </h2>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
            {[
              { n: '01', title: 'Post the job', body: 'Paste a JD or fill the form. AI drafts the scoring rubric and question set.' },
              { n: '02', title: 'Drop the resumes', body: 'Folder of PDFs in, 100 personalized interview links out in under a minute.' },
              { n: '03', title: 'Review the shortlist', body: 'Scores, recommendations, integrity flags — all ranked on one screen.' },
            ].map((step, i) => (
              <div
                key={step.n}
                data-fade
                style={{
                  ...fadeStyle,
                  padding: '40px 32px',
                  borderBottom: '1px solid rgba(255,255,255,0.08)',
                  borderRight: i < 2 ? '1px solid rgba(255,255,255,0.08)' : undefined,
                  transitionDelay: `${i * 0.1}s`,
                }}
              >
                <p style={{ fontWeight: 300, fontSize: 'clamp(2rem, 4vw, 3rem)', letterSpacing: '-0.04em', color: '#cae8a6', marginBottom: '20px', lineHeight: 1 }}>
                  {step.n}
                </p>
                <h3 style={{ fontWeight: 400, fontSize: '16px', color: '#fff', marginBottom: '10px', letterSpacing: '-0.01em' }}>{step.title}</h3>
                <p style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(255,255,255,0.42)', lineHeight: 1.75 }}>{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          THE FULL FLOW — LinkedIn-class hiring journey
      ═══════════════════════════════════════════ */}
      <section className="py-24 lg:py-36 px-8 lg:px-16" style={{ borderTop: '1px solid rgba(0,0,0,0.07)' }}>
        <div className="max-w-screen-xl mx-auto">
          <div data-fade style={fadeStyle}>
            <SectionLabel label="The full flow" />
            <h2 style={{ fontWeight: 300, fontSize: 'clamp(2rem, 4vw, 3.8rem)', letterSpacing: '-0.035em', color: '#000', lineHeight: 1.08, marginBottom: '24px' }}>
              From posting a role<br />
              <span style={{ color: 'rgba(0,0,0,0.3)' }}>to a signed offer.</span>
            </h2>
            <p style={{ fontWeight: 300, fontSize: '15px', color: 'rgba(0,0,0,0.5)', maxWidth: '620px', lineHeight: 1.7, marginBottom: '72px' }}>
              The same shape as LinkedIn or any modern ATS — minus the form-filling, minus the
              30-minute screening calls, minus the gut-feel evaluations. Every step is what you'd
              expect; nothing is what you'd expect.
            </p>
          </div>

          {/* Two parallel rails: recruiter side (left) and candidate side (right) */}
          <div data-fade style={{ ...fadeStyle, position: 'relative' }}>
            {/* Vertical timeline spine — sage gradient that runs the length of the flow */}
            <div style={{
              position: 'absolute', left: '50%', top: '20px', bottom: '20px', width: '1px',
              background: 'linear-gradient(to bottom, transparent, rgba(0,0,0,0.12) 8%, rgba(0,0,0,0.12) 92%, transparent)',
              transform: 'translateX(-0.5px)',
              display: 'none',
            }} className="lg:block" />

            {([
              {
                step: '01',
                side: 'recruiter',
                title: 'Recruiter posts the role',
                body: 'Five-step wizard: title, format, topics, integrity rules, custom questions. Toggle "list publicly" and the role goes live on the /jobs board instantly — like a LinkedIn job, but smarter.',
                meta: ['Job created', 'Public link generated', 'Bulk import optional'],
              },
              {
                step: '02',
                side: 'candidate',
                title: 'Candidates apply — resumes parsed instantly',
                body: 'They land on /jobs, pick the role, drop name + email + resume. Every resume — whatever the design — is parsed into a structured profile and semantically chunked. All applicants appear in your Candidates page with "Intelligence ready" status.',
                meta: ['No signup wall', 'Any resume layout', 'Deep-parsed + chunked'],
              },
              {
                step: '03',
                side: 'recruiter',
                title: 'AI shortlists against your JD',
                body: 'One click: every applicant\'s parsed resume is scored against the job description — skill overlap, experience fit, AI reasoning with strengths and gaps. Sort by fit, see "AI pick" flags, and schedule interviews for the top of the list (or add anyone manually).',
                meta: ['JD-fit score per applicant', 'AI suggests · you decide', 'Manual override always'],
              },
              {
                step: '04',
                side: 'candidate',
                title: 'Candidate takes the AI voice interview',
                body: 'Face verification + mic check, then a live speech-to-speech AI that has read their resume — it asks about their actual projects and probes their claimed impact. Hands-free, natural conversation. The link works exactly once.',
                meta: ['Resume-aware brain', 'Live integrity scoring', 'One-time secure link'],
              },
              {
                step: '05',
                side: 'system',
                title: 'AI scores honestly, instantly',
                body: 'The moment the interview ends, scoring runs in the background. Strict rubric — empty answers get low scores, strong answers get high. Strengths, weaknesses, topic breakdown, integrity timeline.',
                meta: ['~30s end-to-end scoring', 'Per-topic breakdown', 'Integrity flags timeline'],
              },
              {
                step: '06',
                side: 'both',
                title: 'Review, decide — candidate sees it live',
                body: 'One ranked screen: JD fit, interview score, AI recommendation, integrity — full report + transcript a click away. You pick accepted / rejected; the candidate sees the status update within seconds. Ended an interview by mistake? Reschedule re-arms the same link.',
                meta: ['Ranked shortlist', 'Real-time status', 'Reschedule safety net'],
              },
            ] as const).map((row, i) => (
              <div key={row.step} data-fade
                style={{
                  ...fadeStyle,
                  transitionDelay: `${i * 0.08}s`,
                  display: 'grid',
                  gridTemplateColumns: '1fr',
                  gap: '0',
                  padding: '32px 0',
                  borderTop: i === 0 ? '1px solid rgba(0,0,0,0.08)' : undefined,
                  borderBottom: '1px solid rgba(0,0,0,0.08)',
                  position: 'relative',
                }}
                className="lg:grid-cols-2 lg:gap-12"
              >
                {/* Number tag */}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '20px' }}>
                  <div style={{
                    fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.8rem)',
                    letterSpacing: '-0.04em', color: '#000', lineHeight: 1, flexShrink: 0,
                    minWidth: '64px',
                  }}>
                    {row.step}
                  </div>
                  <div>
                    <div style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '3px 9px', marginBottom: '12px',
                      background: row.side === 'recruiter' ? '#000' : row.side === 'candidate' ? 'rgba(202,232,166,0.22)' : 'rgba(0,0,0,0.05)',
                      color: row.side === 'recruiter' ? '#cae8a6' : row.side === 'candidate' ? '#3d6b22' : 'rgba(0,0,0,0.55)',
                      fontWeight: 500, fontSize: '9.5px', letterSpacing: '0.12em', textTransform: 'uppercase',
                    }}>
                      {row.side === 'recruiter' ? 'Recruiter' :
                       row.side === 'candidate' ? 'Candidate' :
                       row.side === 'system'    ? 'AI system' : 'Both'}
                    </div>
                    <h3 style={{
                      fontWeight: 400, fontSize: 'clamp(1.1rem, 1.6vw, 1.45rem)', color: '#000',
                      letterSpacing: '-0.01em', lineHeight: 1.25, maxWidth: '420px',
                    }}>
                      {row.title}
                    </h3>
                  </div>
                </div>

                {/* Body + bullet meta */}
                <div style={{ paddingLeft: '84px' }} className="lg:pl-0">
                  <p style={{
                    fontWeight: 300, fontSize: '14px', color: 'rgba(0,0,0,0.62)',
                    lineHeight: 1.75, marginBottom: '20px', maxWidth: '520px', marginTop: '8px',
                  }}>
                    {row.body}
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {row.meta.map(m => (
                      <span key={m} style={{
                        fontSize: '10.5px', fontWeight: 400, padding: '4px 10px',
                        background: 'rgba(0,0,0,0.04)', color: 'rgba(0,0,0,0.65)',
                        letterSpacing: '0.01em',
                      }}>
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}

            {/* Closing line */}
            <div data-fade style={{ ...fadeStyle, transitionDelay: '0.5s', paddingTop: '40px', display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ width: '32px', height: '1px', background: '#cae8a6' }} />
              <p style={{ fontWeight: 400, fontSize: '12px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.5)' }}>
                The same shape as a real ATS · 1/100th of the friction
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          AUDIENCE
      ═══════════════════════════════════════════ */}
      <section className="py-24 lg:py-36 px-8 lg:px-16" style={{ borderTop: '1px solid rgba(0,0,0,0.07)' }}>
        <div className="max-w-screen-xl mx-auto">
          <div data-fade style={fadeStyle}>
            <SectionLabel label="Built for everyone" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recruiters — black */}
            <div
              data-fade
              style={{
                ...fadeStyle,
                background: '#000', padding: '48px 44px',
                display: 'flex', flexDirection: 'column', minHeight: '380px',
              }}
            >
              <div className="flex items-center gap-2" style={{ marginBottom: '32px' }}>
                <Building2 style={{ width: '15px', height: '15px', color: 'rgba(255,255,255,0.32)' }} />
                <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.3)' }}>For recruiters</p>
              </div>
              <h3 style={{ fontWeight: 300, fontSize: 'clamp(1.6rem, 2.5vw, 2.3rem)', letterSpacing: '-0.03em', color: '#fff', lineHeight: 1.12, flex: 1, marginBottom: '28px' }}>
                Less typing.<br />Better shortlists.<br />Real signal.
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '36px' }}>
                {['Bulk import 100+ candidates', 'Personalized questions per resume', 'Live integrity + auto-scoring', 'Side-by-side ranked dashboard'].map(b => (
                  <div key={b} className="flex gap-3 items-start">
                    <div style={{ width: '4px', height: '4px', background: '#cae8a6', borderRadius: '50%', marginTop: '8px', flexShrink: 0 }} />
                    <span style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(255,255,255,0.5)', lineHeight: 1.65 }}>{b}</span>
                  </div>
                ))}
              </div>
              <Link href="/auth/register" className="inline-flex items-center justify-between bg-white hover:bg-white/90 transition-colors" style={{ fontWeight: 400, fontSize: '13px', color: '#000', padding: '12px 18px', maxWidth: '190px', letterSpacing: '0.01em' }}>
                Start hiring <ArrowRight size={13} />
              </Link>
            </div>

            {/* Candidates — white */}
            <div
              data-fade
              style={{
                ...fadeStyle,
                background: '#fff', border: '1px solid rgba(0,0,0,0.1)',
                padding: '48px 44px', display: 'flex', flexDirection: 'column',
                minHeight: '380px', transitionDelay: '0.12s',
              }}
            >
              <div className="flex items-center gap-2" style={{ marginBottom: '32px' }}>
                <Users style={{ width: '15px', height: '15px', color: 'rgba(0,0,0,0.28)' }} />
                <p style={{ fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.28)' }}>For candidates</p>
              </div>
              <h3 style={{ fontWeight: 300, fontSize: 'clamp(1.6rem, 2.5vw, 2.3rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.12, flex: 1, marginBottom: '28px' }}>
                A real conversation.<br />Any time of day.
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '36px' }}>
                {['Browser-only — no installs', 'Questions about your real work', 'See your status in real time', 'No black-box rejections'].map(b => (
                  <div key={b} className="flex gap-3 items-start">
                    <div style={{ width: '4px', height: '4px', background: '#4a8a2a', borderRadius: '50%', marginTop: '8px', flexShrink: 0 }} />
                    <span style={{ fontWeight: 300, fontSize: '13.5px', color: 'rgba(0,0,0,0.48)', lineHeight: 1.65 }}>{b}</span>
                  </div>
                ))}
              </div>
              <Link href="/auth/login" className="inline-flex items-center justify-between hover:bg-black/[0.03] transition-colors" style={{ fontWeight: 400, fontSize: '13px', color: '#000', padding: '12px 18px', maxWidth: '195px', border: '1px solid rgba(0,0,0,0.14)', letterSpacing: '0.01em' }}>
                Take an interview <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          CTA — sage green bookend (mirrors hero green)
      ═══════════════════════════════════════════ */}
      <section className="relative overflow-hidden" style={{ background: 'linear-gradient(160deg, #d8f0bf 0%, #c8e8aa 40%, #bde0a0 100%)' }}>
        <PalmFronds />
        <div className="relative max-w-screen-xl mx-auto px-8 lg:px-16" style={{ paddingTop: '96px', paddingBottom: '96px' }}>
          <div data-fade style={fadeStyle}>
            <SectionLabel label="Get started" />
            <h2 style={{ fontWeight: 300, fontSize: 'clamp(2.2rem, 5vw, 4.8rem)', letterSpacing: '-0.04em', color: '#000', lineHeight: 1.04, marginBottom: '28px', maxWidth: '640px' }}>
              Stop reading 100 resumes.
            </h2>
            <p style={{ fontWeight: 300, fontSize: '15px', color: 'rgba(0,0,0,0.52)', lineHeight: 1.75, maxWidth: '320px', marginBottom: '36px' }}>
              Let the AI do the first round. You do the second. 45 seconds to your first interview link.
            </p>
            <Link href="/auth/register" className="inline-flex items-center gap-3 bg-black hover:bg-black/85 transition-colors" style={{ fontWeight: 400, fontSize: '14px', color: '#fff', padding: '14px 24px', letterSpacing: '0.01em' }}>
              Create your free account <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          FOOTER
      ═══════════════════════════════════════════ */}
      <footer className="px-8 lg:px-16" style={{ borderTop: '1px solid rgba(0,0,0,0.08)', paddingTop: '28px', paddingBottom: '28px' }}>
        <div className="max-w-screen-xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span style={{ fontWeight: 300, fontSize: '15px', letterSpacing: '-0.02em', color: '#000' }}>HireView</span>
            <div style={{ width: '4px', height: '4px', background: '#000', borderRadius: '50%' }} />
            <span style={{ fontWeight: 300, fontSize: '12px', color: 'rgba(0,0,0,0.32)' }}>© {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/auth/login" style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.42)' }}>Sign in</Link>
            <Link href="/auth/register" style={{ fontWeight: 300, fontSize: '12.5px', color: 'rgba(0,0,0,0.42)' }}>Sign up</Link>
          </div>
        </div>
      </footer>
    </div>
  )
}