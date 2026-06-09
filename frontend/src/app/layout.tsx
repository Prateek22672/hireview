import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { Providers } from './providers'

// Switzer isn't on Google Fonts. We load Inter as the fallback and pull Switzer
// from Fontshare at the top of globals.css. Together the CSS stack
// "'Switzer', 'Inter', sans-serif" resolves to Switzer when present, Inter when not.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })

export const metadata: Metadata = {
  title: 'HireView — AI Interview Platform',
  description: 'AI that actually reads the resume. Personalized interviews, integrity scoring, and a ranked shortlist in minutes.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body style={{ fontFamily: "'Switzer', 'Inter', sans-serif" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
