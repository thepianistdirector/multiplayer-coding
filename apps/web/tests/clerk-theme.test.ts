import { readFileSync } from 'node:fs';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ClerkAuthPanel } from '../components/tanduna/ClerkAuthPanel';

const provided = vi.hoisted(() => [] as Array<{ appearance?: { variables?: Record<string, string> } }>);
vi.mock('@clerk/react', () => ({
  ClerkProvider: (props: (typeof provided)[number]) => {
    provided.push(props);
    return null;
  },
  SignIn: () => null,
  SignUp: () => null,
  useAuth: () => ({}),
  useClerk: () => ({}),
}));

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const nightStart = css.indexOf('@media (prefers-color-scheme: dark)');
const night = css.slice(nightStart, css.indexOf('\n}', nightStart));

describe('the sign-in widget', () => {
  beforeAll(() => vi.stubGlobal('React', React));

  it('takes every colour from a token that changes with the night theme', () => {
    renderToStaticMarkup(
      createElement(ClerkAuthPanel, { publishableKey: 'pk_test_x', mode: 'sign-in', next: null, signedOut: false }),
    );
    const colours = Object.entries(provided[0]?.appearance?.variables ?? {}).filter(([name]) => name.startsWith('color'));
    expect(colours.map(([name]) => name)).toEqual(
      expect.arrayContaining(['colorBackground', 'colorForeground', 'colorPrimary', 'colorInput', 'colorInputForeground']),
    );
    for (const [name, value] of colours) {
      const token = /^var\((--[a-z-]+)\)$/.exec(value)?.[1];
      expect(token, name).toBeDefined();
      expect(night, name).toContain(`${token}:`);
    }
  });
});
