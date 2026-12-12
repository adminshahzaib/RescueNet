// Tailwind settings: the RescueNet colour palette.
// Saturated colours are RESERVED for operational status (see components/Badge.jsx).
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F1F5F9',     // page background
        ink: '#0F172A',        // primary text
        ink2: '#475569',       // secondary text
        line: '#CBD5E1',       // borders
        soft: '#E2E8F0',       // light dividers
        crit: '#B91C1C',       // CRITICAL, urgent alerts, critical vitals
        warn: '#B45309',       // URGENT, BUSY, DISPATCHED, ON_SCENE
        ok: '#15803D',         // NORMAL, AVAILABLE
        divert: '#6D28D9',     // DIVERT, TRANSPORTING (never blends into amber)
      },
      fontFamily: {
        sans: ['system-ui', '"Segoe UI"', 'Roboto', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', '"Cascadia Mono"', 'Consolas', 'monospace'],
      },
      borderRadius: { DEFAULT: '4px', md: '6px', lg: '8px' },
    },
  },
  plugins: [],
};
