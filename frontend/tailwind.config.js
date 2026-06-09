/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Switzer', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Claude-inspired warm neutral palette
        ink:     '#1a1a1a',   // near-black for text/primary actions
        muted:   '#8a8a8a',   // secondary text
        border:  '#e8e4e0',   // warm gray borders
        surface: '#faf9f7',   // warm off-white background
        accent:  '#c96442',   // warm coral (Claude-ish)
        // Dark sidebar
        slate: {
          750: '#2a3040',
          800: '#1e2535',
          850: '#181f2e',
          900: '#111827',
        },
      },
      boxShadow: {
        card: '0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.04)',
        elevated: '0 4px 16px -2px rgb(0 0 0 / 0.10), 0 2px 8px -2px rgb(0 0 0 / 0.06)',
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        'slide-up': 'slideUp 0.25s ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}