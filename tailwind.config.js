/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        app: 'var(--bg)',
        panel: {
          DEFAULT: 'var(--panel)',
          2: 'var(--panel-2)',
          3: 'var(--panel-3)',
        },
        line: {
          DEFAULT: 'var(--border)',
          strong: 'var(--border-strong)',
        },
        ink: {
          DEFAULT: 'var(--text)',
          muted: 'var(--muted)',
          faint: 'var(--faint)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          strong: 'var(--accent-strong)',
          soft: 'var(--accent-soft)',
        },
        row: {
          DEFAULT: 'var(--row)',
          soft: 'var(--row-soft)',
        },
        col: {
          DEFAULT: 'var(--col)',
          soft: 'var(--col-soft)',
        },
        ras: {
          DEFAULT: 'var(--ras)',
          soft: 'var(--ras-soft)',
        },
        cas: {
          DEFAULT: 'var(--cas)',
          soft: 'var(--cas-soft)',
        },
        refresh: {
          DEFAULT: 'var(--refresh)',
          soft: 'var(--refresh-soft)',
        },
        data: {
          DEFAULT: 'var(--data)',
          soft: 'var(--data-soft)',
        },
        write: {
          DEFAULT: 'var(--write)',
          soft: 'var(--write-soft)',
        },
        read: {
          DEFAULT: 'var(--read)',
          soft: 'var(--read-soft)',
        },
        ok: {
          DEFAULT: 'var(--ok)',
          soft: 'var(--ok-soft)',
        },
        warn: {
          DEFAULT: 'var(--warn)',
          soft: 'var(--warn-soft)',
        },
        danger: {
          DEFAULT: 'var(--danger)',
          soft: 'var(--danger-soft)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        panel: '0 24px 60px -36px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
};
