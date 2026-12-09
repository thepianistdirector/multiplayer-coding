import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * One name per concept across quest management: the commands that prove a quest are "proof commands"
 * (as the quest board says), and a quest's ID is a "Quest ID". Older labels named the same field
 * "Validation commands", "Required commands" and "Automated checks".
 */
const FILES = [
  'app/p/[projectSlug]/tasks/[taskId]/page.tsx',
  'components/tanduna/PublicTaskBrief.tsx',
  'components/tanduna/TaskCreateForm.tsx',
  'components/tanduna/TaskEditForm.tsx',
  'components/tanduna/TaskRequirementsForm.tsx',
  'components/tanduna/TaskPlanningRequirementsView.tsx',
  'components/tanduna/TaskPublicationPlanView.tsx',
  'components/tanduna/TaskFilters.tsx',
  'components/tanduna/GuideContent.tsx',
  'lib/task-requirements-form.ts',
];
const STALE = [/validation commands?/i, /required commands/i, /automated checks/i, /\bTask ID\b/, /title or task ID/i, /Model requirement on the/];

describe('quest management wording', () => {
  for (const file of FILES)
    it(`${file} uses proof commands and Quest ID`, () => {
      const source = readFileSync(join(__dirname, '..', file), 'utf8')
        // Comments and identifiers are not shown to people.
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      for (const pattern of STALE) expect(source, `${file} still says ${pattern}`).not.toMatch(pattern);
    });

  it('labels the commands Proof commands where a person reads them', () => {
    for (const file of ['app/p/[projectSlug]/tasks/[taskId]/page.tsx', 'components/tanduna/PublicTaskBrief.tsx', 'components/tanduna/TaskCreateForm.tsx', 'components/tanduna/TaskEditForm.tsx', 'components/tanduna/TaskRequirementsForm.tsx'])
      expect(readFileSync(join(__dirname, '..', file), 'utf8'), file).toContain('Proof commands');
  });
});
