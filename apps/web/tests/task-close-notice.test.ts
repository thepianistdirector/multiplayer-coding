import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TaskSupersessionNotice } from '../components/tanduna/TaskSupersessionNotice';

describe('closed quest notice', () => {
  // The test transform compiles JSX to React.createElement.
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('says a maintainer closed it, with the reason, and names no replacement plan', () => {
    const html = renderToStaticMarkup(createElement(TaskSupersessionNotice, {
      slug: 'tanduna',
      supersession: { kind: 'closed', previousStatus: 'READY', taskRevisionId: 'rev', taskRevisionHash: 'hash', reason: 'Already built in #131', createdBy: 'usr_1', createdAt: Date.UTC(2026, 11, 9, 9) },
    }));
    expect(html).toContain('Closed by a maintainer · Not completed');
    expect(html).toContain('Already built in #131');
    expect(html).toContain('2026-12-09 09:00:00 UTC');
    expect(html).not.toContain('Replacement plan');
    expect(html).not.toContain('/proposals/');
  });
});
