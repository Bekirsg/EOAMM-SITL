/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      colors: {
        // EOAMM design tokens
        brand: {
          bg:       '#080d14',
          surface:  '#0f1822',
          elevated: '#162030',
          card:     '#1a2640',
          border:   '#243046',
        },
      },
      animation: {
        'fade-in':       'fade-in 0.3s ease forwards',
        'slide-in':      'slide-in-right 0.3s ease forwards',
        'pulse-slow':    'pulse 3s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
