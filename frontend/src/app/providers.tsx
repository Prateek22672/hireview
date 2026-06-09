'use client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'react-hot-toast'
import { useState } from 'react'
import NavProgress from '@/components/NavProgress'
import Splash from '@/components/Splash'

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        // Treat data as fresh for 60s — navigating between pages skips the refetch entirely.
        staleTime: 60_000,
        // Keep cached data in memory for 10 min so revisits are instant.
        gcTime: 10 * 60_000,
        retry: 1,
        // Don't refire queries every time the tab regains focus — kills perceived speed.
        refetchOnWindowFocus: false,
        // Don't refetch when a component remounts if data is still fresh.
        refetchOnMount: false,
        // Don't refetch when the network reconnects — visible flicker otherwise.
        refetchOnReconnect: false,
      },
    },
  }))

  return (
    <QueryClientProvider client={queryClient}>
      <Splash />
      <NavProgress />
      {children}
      <Toaster
        position="top-right"
        gutter={8}
        toastOptions={{
          duration: 4000,
          style: {
            background: '#000',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 0,
            padding: '12px 16px',
            fontFamily: "'Switzer', 'Inter', sans-serif",
            fontWeight: 400,
            fontSize: '13px',
            letterSpacing: '0.005em',
            boxShadow: '0 12px 40px rgba(0,0,0,0.25), 0 2px 8px rgba(0,0,0,0.15)',
            maxWidth: '380px',
          },
          // Success → sage accent (matches our brand dot)
          success: {
            iconTheme: { primary: '#cae8a6', secondary: '#000' },
            style: {
              background: '#000',
              color: '#fff',
              border: '1px solid rgba(202,232,166,0.35)',
              borderLeft: '3px solid #cae8a6',
              borderRadius: 0,
              padding: '12px 16px',
              fontFamily: "'Switzer', 'Inter', sans-serif",
              fontWeight: 400,
              fontSize: '13px',
              letterSpacing: '0.005em',
              boxShadow: '0 12px 40px rgba(0,0,0,0.25), 0 2px 8px rgba(0,0,0,0.15)',
              maxWidth: '380px',
            },
          },
          // Error → warm red, still on-brand
          error: {
            iconTheme: { primary: '#ff7b7b', secondary: '#000' },
            style: {
              background: '#000',
              color: '#fff',
              border: '1px solid rgba(220,38,38,0.4)',
              borderLeft: '3px solid #ff7b7b',
              borderRadius: 0,
              padding: '12px 16px',
              fontFamily: "'Switzer', 'Inter', sans-serif",
              fontWeight: 400,
              fontSize: '13px',
              letterSpacing: '0.005em',
              boxShadow: '0 12px 40px rgba(220,38,38,0.18), 0 2px 8px rgba(0,0,0,0.15)',
              maxWidth: '380px',
            },
          },
        }}
      />
    </QueryClientProvider>
  )
}
