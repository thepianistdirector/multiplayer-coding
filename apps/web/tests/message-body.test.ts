import React, { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MessageMention } from '@multiplayer/server';
import { MessageBody } from '../components/tanduna/MessageBody';

const render = (body: string, mentions?: readonly MessageMention[]) =>
  renderToStaticMarkup(createElement(MessageBody, { body, mentions }));
const literal = (body: string) => renderToStaticMarkup(createElement(Fragment, null, body));
const withoutLinks = (html: string) => html.replace(/<\/?a\b[^>]*>/g, '');
const occurrence = (body: string, label: string, from = 0): MessageMention => {
  const start = body.indexOf(label, from);
  return { start, end: start + label.length, userId: 'user-' + label.slice(1).toLowerCase(), username: label.slice(1).toLowerCase() };
};

describe('literal message text with saved mentions', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('preserves Unicode, case, punctuation, whitespace and repeated occurrences exactly', () => {
    const body = '👋  (@AlIce),\r\n\t@alice & @bob_2!  ';
    const html = render(body, [occurrence(body, '@AlIce'), occurrence(body, '@alice'), occurrence(body, '@bob_2')]);
    expect(withoutLinks(html)).toBe(literal(body));
    expect(html.match(/href="\/u\/alice\?userId=user-alice"/g)).toHaveLength(2);
    expect(html).toContain('href="/u/bob_2?userId=user-bob_2"');
    expect(html).toContain('>@AlIce</a>');
    expect(html.match(/<a\b/g)).toHaveLength(3);
  });

  it('does not resolve unknown text, code spans or an old body without saved metadata', () => {
    const body = '@alice `@bob_2`\n```text\n@alice\n```\n@unknown';
    const html = render(body, [occurrence(body, '@alice')]);
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(withoutLinks(html)).toBe(literal(body));
    expect(render(body)).toBe(literal(body));
    expect(render(body, [])).toBe(literal(body));
  });

  it('keeps HTML-looking content escaped around the real profile link', () => {
    const body = '<img src=x onerror="alert(1)"> @alice <script>bad</script>';
    const html = render(body, [occurrence(body, '@alice')]);
    expect(withoutLinks(html)).toBe(literal(body));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('href="/u/alice?userId=user-alice"');
  });

  it.each([
    { start: -1 }, { start: 0.5 }, { end: 100 }, { end: 2 },
    { username: 'other' }, { username: '../admin' }, { username: 'Alice' },
    { userId: '' }, { userId: ' ' }, { userId: '\0' }, { userId: 'x'.repeat(301) },
  ])('retains the entire body without a wrong link for malformed/stale projection %j', (change) => {
    const body = 'Hi @alice';
    expect(render(body, [{ ...occurrence(body, '@alice'), ...change }])).toBe(literal(body));
  });

  it('does not reorder or lose text when stored occurrences overlap or arrive out of order', () => {
    const body = '@alice then @bob_2';
    const alice = occurrence(body, '@alice'), bob = occurrence(body, '@bob_2');
    expect(render(body, [alice, alice])).toBe(literal(body));
    expect(render(body, [bob, alice])).toBe(literal(body));
  });

  it('binds the saved account identity without interpreting it as URL syntax', () => {
    const body = '@alice';
    const html = render(body, [{ ...occurrence(body, body), userId: 'account/?other=yes&old=1' }]);
    expect(html).toContain('href="/u/alice?userId=account%2F%3Fother%3Dyes%26old%3D1"');
    expect(withoutLinks(html)).toBe(literal(body));
  });
});
