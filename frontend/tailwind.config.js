/** @type {import('tailwindcss').Config} */
/**
 * Glass workspace tokens. Every accent colour resolves to a CSS variable
 * (RGB triplet) set by `PreferencesProvider`, so the Settings accent swatch
 * re-themes the whole app live — including legacy `brand-*` classes.
 */
const accent = (name) => `rgb(var(--accent-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Legacy brand scale now follows the selected accent.
        brand: { 50: accent('50'), 100: accent('100'), 400: accent('400'), 500: accent('700'), 600: accent('700'), 700: accent('900') },
        accent: { 50: accent('50'), 100: accent('100'), 400: accent('400'), 700: accent('700'), 900: accent('900') },
        // Text colours follow the active theme (PreferencesProvider sets the triplets).
        ink: { DEFAULT: 'rgb(var(--text-1-rgb) / <alpha-value>)', 2: 'rgb(var(--text-2-rgb) / <alpha-value>)', 3: 'rgb(var(--text-3-rgb) / <alpha-value>)', muted: 'rgb(var(--text-muted-rgb) / <alpha-value>)' },
        surface: { card: 'rgb(var(--card-bg-rgb) / <alpha-value>)', inset: 'rgb(var(--inset-bg-rgb) / <alpha-value>)', dock: 'rgb(var(--dock-bg-rgb) / <alpha-value>)' },
        status: { success: '#1E7F45', warning: '#B4690E', error: '#C8283F', info: '#2F5FC4', badge: '#E5484D', orange: '#F08C3A', online: '#30A46C' },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', '"Noto Sans Tamil Variable"', '"Noto Sans Tamil"', 'sans-serif'],
        serif: ['"Instrument Serif"', '"Playfair Display"', 'Georgia', 'serif'],
      },
      borderRadius: { canvas: '40px', card: '30px', inset: '18px' },
      letterSpacing: { display: '-0.035em', label: '0.08em' },
      minHeight: { tap: '44px' },
      minWidth: { tap: '44px' },
      boxShadow: {
        glass: 'inset 0 1px 0 rgba(255,255,255,.6), 0 10px 30px rgba(60,25,25,.10)',
        'glass-lg': '0 24px 60px rgba(40,15,20,.25)',
        knob: '0 3px 10px rgba(40,15,20,.22)',
      },
    },
  },
  plugins: [],
};
