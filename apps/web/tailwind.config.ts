import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        rail: 'var(--bg-rail)',
        sidebar: 'var(--bg-sidebar)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-elevated)',
        hover: 'var(--bg-hover)',
        line: 'var(--border-subtle)',
        ink: 'var(--text-primary)',
        mute: 'var(--text-secondary)',
        faint: 'var(--text-muted)',
        accent: 'var(--accent-primary)',
        cyan: 'var(--accent-secondary)',
      },
      fontFamily: {
        sans: ['Geist', 'IBM Plex Sans', 'ui-sans-serif', 'system-ui'],
        mono: ['Geist Mono', 'IBM Plex Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        control: '6px',
        panel: '8px',
        market: '12px',
      },
    },
  },
  plugins: [],
};

export default config;
