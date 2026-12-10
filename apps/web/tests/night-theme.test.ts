import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../app/globals.css'), 'utf8');

/** The custom properties of the first `:root { ... }` block in `source`. */
function rootTokens(source: string): Map<string, string> {
  const body = /:root\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

const day = rootTokens(css);
const nightBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
const night = css.includes('@media (prefers-color-scheme: dark)') ? rootTokens(nightBlock) : new Map<string, string>();

const isColour = (value: string) => /^(#|rgba?\()/.test(value);

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

const surfaces = ['--bg-canvas', '--bg-surface', '--bg-elevated'];
const textOnSurfaces = ['--text-primary', '--text-body', '--text-secondary', '--text-muted', '--accent-primary', '--stamp-ink', '--success', '--warning', '--danger'];
const pairs: [string, string][] = [
  ...textOnSurfaces.flatMap((text) => surfaces.map((surface): [string, string] => [text, surface])),
  ['--accent-ink', '--accent-primary'],
  ['--on-fill', '--accent-fill'],
];

describe('the night theme', () => {
  it('follows the system setting and redefines every colour of the day theme', () => {
    expect(nightBlock).toContain('color-scheme: dark');
    const colours = [...day].filter(([, value]) => isColour(value)).map(([name]) => name);
    // Highlighter yellow and white-on-fill read the same on both papers.
    const shared = new Set(['--highlight', '--on-fill']);
    expect(colours.filter((name) => !shared.has(name) && !night.has(name))).toEqual([]);
  });

  it.each([
    ['day', day],
    ['night', new Map([...day, ...night])],
  ])('keeps text readable by %s', (_name, tokens) => {
    const failing = pairs
      .map(([text, surface]) => ({ text, surface, ratio: contrast(tokens.get(text) ?? '#000000', tokens.get(surface) ?? '#000000') }))
      .filter(({ ratio }) => ratio < 4.5)
      .map(({ text, surface, ratio }) => `${text} on ${surface}: ${ratio.toFixed(2)}`);
    expect(failing).toEqual([]);
  });
});

describe('theme variables', () => {
  // An undefined variable falls back to the text colour: black outlines by day, white ones by night.
  it('are all defined before a screen uses them', () => {
    const sources = ['../app', '../components'].flatMap((root) =>
      (readdirSync(join(__dirname, root), { recursive: true }) as string[])
        .filter((file) => /\.(css|tsx)$/.test(file))
        .map((file) => readFileSync(join(__dirname, root, file), 'utf8')),
    );
    const all = sources.join('\n');
    const defined = new Set([...all.matchAll(/(--[\w-]+)['"]?\s*:/g)].map((m) => m[1]));
    const used = [...all.matchAll(/var\((--[\w-]+)\s*\)/g)].map((m) => m[1]!);
    expect([...new Set(used.filter((name) => !defined.has(name)))]).toEqual([]);
  });
});

describe('what the contrast pairs cannot see', () => {
  const source = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

  // --stamp, --ink and --cobalt turn light at night, so what is written on them has to turn dark.
  it('writes on stamp-coloured marks with the ink that flips with the theme', () => {
    const landing = source('components/tanduna/Landing.module.css');
    const gate = /\.station\[data-gate='true'\] \.stationDetails\[open\] \.stationDot \{([^}]*)\}/.exec(landing)?.[1];
    expect(gate).toContain('color: var(--accent-ink)');
    expect(source('components/tanduna/LandingPresentation.tsx')).not.toContain('fill="#fff"');
  });

  it('marks the current page differently from a hovered link, in both themes', () => {
    const current = /\.td-nav-link\[data-active='true'\] \{([^}]*)\}/.exec(css)?.[1];
    expect(current).toContain('background: var(--bg-current)');
    for (const theme of [day, new Map([...day, ...night])]) {
      expect(theme.get('--bg-current')).toBeDefined();
      expect(theme.get('--bg-current')).not.toBe(theme.get('--bg-hover'));
    }
  });
});
