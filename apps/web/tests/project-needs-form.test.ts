import { describe, expect, it } from 'vitest';
import {
  fieldsForNeed,
  parseNeedDestination,
  parseNeedFields,
  readNeedFields,
} from '../lib/project-needs-form';
const origin = 'https://tanduna.example';
describe('canonical project need destinations', () => {
  it('accepts own project and exact typed targets, including records beyond any first page', () => {
    expect(parseNeedDestination('', 'demo', origin)).toEqual({ kind: 'PROJECT' });
    expect(parseNeedDestination('/projects/demo', 'demo', origin)).toEqual({ kind: 'PROJECT' });
    for (const [segment, kind] of [
      ['tasks', 'TASK'],
      ['proposals', 'PROPOSAL'],
      ['channels', 'CHANNEL'],
    ]) {
      expect(parseNeedDestination(`/p/demo/${segment}/target-999`, 'demo', origin)).toEqual({
        kind,
        id: 'target-999',
      });
      expect(
        parseNeedDestination(`${origin}/p/demo/${segment}/target-999`, 'demo', origin),
      ).toEqual({ kind, id: 'target-999' });
    }
  });
  it.each([
    '/p/other/tasks/a',
    'https://outside.example/p/demo/tasks/a',
    'https://tanduna.example.evil/p/demo/tasks/a',
    'https://me@tanduna.example/p/demo/tasks/a',
    '//tanduna.example/p/demo/tasks/a',
    '/p/demo/tasks/a/edit',
    '/p/demo/tasks/../a',
    'https://tanduna.example/p/demo/tasks/../a',
    '/p/demo/tasks/%2e%2e',
    '/p/demo/tasks/a%2fb',
    '/p/demo/tasks/a%5cb',
    '/p/demo/tasks/%61',
    '/p/demo/tasks/a?delete=1',
    '/p/demo/tasks/a#frag',
    '/p/demo/__proto__/a',
    '/p/demo/tasks/a\\b',
    ' /projects/demo',
    '/p/demo',
    'javascript:alert(1)',
  ])('rejects %s', (path) => expect(() => parseNeedDestination(path, 'demo', origin)).toThrow());
  it('validates unicode character limits and retains entered form bytes', () => {
    const fields = {
      kind: 'TESTING',
      summary: '🧪'.repeat(500),
      skills: 'TypeScript\nEspañol',
      destination: '',
    };
    expect(parseNeedFields(fields, 'demo', origin).summary).toBe(fields.summary);
    expect(() =>
      parseNeedFields({ ...fields, summary: fields.summary + 'x' }, 'demo', origin),
    ).toThrow();
    for (const bad of [' ', '\0', '\ud800'])
      expect(() => parseNeedFields({ ...fields, summary: bad }, 'demo', origin)).toThrow();
    expect(() =>
      parseNeedFields({ ...fields, skills: 'a\n'.repeat(13) }, 'demo', origin),
    ).toThrow();
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    expect(readNeedFields(data)).toEqual(fields);
  });
  it('reconstructs an unavailable saved target without requiring its public URL', () => {
    expect(
      fieldsForNeed(
        {
          content: {
            kind: 'DESIGN',
            summary: 'draw',
            skills: ['CSS'],
            destination: { kind: 'TASK', id: 'retained' },
          },
        } as Parameters<typeof fieldsForNeed>[0],
        'demo',
      ).destination,
    ).toBe('/p/demo/tasks/retained');
  });
});
