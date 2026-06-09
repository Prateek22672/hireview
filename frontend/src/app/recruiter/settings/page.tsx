'use client'
import { useAuthStore } from '@/store/auth'
import { User, Bell, Shield } from 'lucide-react'

const sw: React.CSSProperties = { fontFamily: "'Switzer', 'Inter', sans-serif" }
const thinBorder = '1px solid rgba(0,0,0,0.08)'
const lbl: React.CSSProperties = { fontWeight: 500, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(0,0,0,0.32)' }
const inputStyle: React.CSSProperties = {
  width: '100%', border: 'none', borderBottom: '1px solid rgba(0,0,0,0.14)',
  padding: '9px 0', fontSize: '13.5px', fontWeight: 300, background: 'transparent',
  outline: 'none', color: 'rgba(0,0,0,0.55)', fontFamily: "'Switzer', 'Inter', sans-serif",
}

export default function SettingsPage() {
  const { user } = useAuthStore()

  return (
    <div style={{ ...sw, padding: '40px 48px', maxWidth: '760px', background: '#fff' }}>

      <div style={{ marginBottom: '40px' }}>
        <h1 style={{ fontWeight: 300, fontSize: 'clamp(1.8rem, 3vw, 2.6rem)', letterSpacing: '-0.03em', color: '#000', lineHeight: 1.1 }}>
          Settings
        </h1>
      </div>

      <Section icon={<User style={{ width: '14px', height: '14px' }} />} title="Account">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
          <Field label="Full Name"><input style={inputStyle} defaultValue={user?.full_name} readOnly /></Field>
          <Field label="Email"><input style={inputStyle} defaultValue={user?.email} readOnly /></Field>
          <Field label="Role"><input style={{ ...inputStyle, textTransform: 'capitalize' }} defaultValue={user?.role} readOnly /></Field>
        </div>
        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.4)', marginTop: '20px' }}>
          Contact support to update account details.
        </p>
      </Section>

      <Section icon={<Shield style={{ width: '14px', height: '14px' }} />} title="Proctoring defaults">
        <Toggles items={[
          ['Tab switching detection', true],
          ['Face detection (requires camera)', true],
          ['Multiple face detection', true],
          ['Background voice detection', false],
        ]} />
        <p style={{ fontWeight: 300, fontSize: '11.5px', color: 'rgba(0,0,0,0.4)', marginTop: '20px' }}>
          These defaults apply to all new job positions.
        </p>
      </Section>

      <Section icon={<Bell style={{ width: '14px', height: '14px' }} />} title="Notifications">
        <Toggles items={[
          ['Email when interview completes', true],
          ['Email when report is ready', true],
          ['Alert on integrity flags', true],
        ]} />
      </Section>
    </div>
  )
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div style={{ border: thinBorder, marginBottom: '16px' }}>
      <div style={{ padding: '14px 24px', borderBottom: thinBorder, display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ color: 'rgba(0,0,0,0.55)' }}>{icon}</span>
        <p style={lbl}>{title}</p>
      </div>
      <div style={{ padding: '24px' }}>{children}</div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ ...lbl, display: 'block', marginBottom: '8px' }}>{label}</label>
      {children}
    </div>
  )
}

function Toggles({ items }: { items: [string, boolean][] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {items.map(([label, def]) => (
        <label key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
          <span style={{ fontWeight: 300, fontSize: '13px', color: 'rgba(0,0,0,0.7)' }}>{label}</span>
          <input type="checkbox" defaultChecked={def} style={{ width: '14px', height: '14px', accentColor: '#000' }} />
        </label>
      ))}
    </div>
  )
}
