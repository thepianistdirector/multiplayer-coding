import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QuestRuleSetting } from '../components/tanduna/QuestRuleSetting';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const render = (requireQuest: boolean) =>
  renderToStaticMarkup(React.createElement(QuestRuleSetting, { projectSlug: 'tide', requireQuest, action: async () => {} }));

describe('quest rule setting', () => {
  it('says what happens today and offers to require a quest', () => {
    const html = render(false);
    expect(html).toContain('The Gauntlet ignores pull requests that name no quest.');
    expect(html).toContain('name="require" value="true"');
    expect(html).toContain('Require a quest');
  });

  it('says who gets bounced and who does not, and offers to stop', () => {
    const html = render(true);
    expect(html).toContain('Members of the repository, your maintainers and dependency bots are exempt.');
    expect(html).toContain('name="require" value="false"');
    expect(html).toContain('Stop requiring a quest');
  });
});
