import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * One name per concept across quest management: the commands that prove a quest are "proof commands"
 * (as the quest board says), and a quest's ID is a "Quest ID". Older labels named the same field
 * "Validation commands", "Required commands" and "Automated checks", and the downloadable brief said
 * "Required validation commands", "Task ID" and opened with "Saved task work brief".
 */
const STALE = [
  /validation commands?/i,
  /required commands?/i,
  /required command list/i,
  /automated checks/i,
  /\bTask ID\b/,
  /title or task ID/i,
  /Model requirement on the/,
  /task work brief/i,
  /claim the task/,
];

/** Each file a person reads these labels from, with the exact label it must show. */
const FILES: Record<string, string[]> = {
  'apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx': ['>Proof commands<', '"Quest ID"', "'proof commands'"],
  'apps/web/components/tanduna/PublicTaskBrief.tsx': ['<h3>Proof commands</h3>', '"Quest ID"'],
  'apps/web/components/tanduna/TaskCreateForm.tsx': ["label: 'Proof commands'"],
  'apps/web/components/tanduna/TaskEditForm.tsx': ["label: 'Proof commands', item: 'Proof command'"],
  'apps/web/components/tanduna/TaskRequirementsForm.tsx': ['>Proof commands<', '>Why no proof command applies<', 'Model instructions on the'],
  'apps/web/components/tanduna/TaskPlanningRequirementsView.tsx': ['title="Proof commands"'],
  'apps/web/components/tanduna/TaskPublicationPlanView.tsx': ['>Proof commands<'],
  'apps/web/components/tanduna/TaskFilters.tsx': ['"Title or quest ID"'],
  'apps/web/components/tanduna/GuideContent.tsx': ['scope and proof commands'],
  'apps/web/lib/task-requirements-form.ts': ["'Why no proof command applies'"],
  'packages/server/src/task-work-brief.ts': ["'# Quest work brief'", "'### Quest ID'", "'## Proof commands'"],
  'packages/server/src/task-planning-requirements.ts': ['Supply proof commands or explain why no proof command applies.'],
};

const read = (file: string) => readFileSync(join(__dirname, '..', '..', '..', file), 'utf8');

describe('quest management wording', () => {
  for (const [file, labels] of Object.entries(FILES))
    it(`${file} says proof commands and Quest ID`, () => {
      const source = read(file);
      for (const label of labels) expect(source, `${file} should show ${label}`).toContain(label);
      // Comments are not shown to people.
      const shown = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const pattern of STALE) expect(shown, `${file} still says ${pattern}`).not.toMatch(pattern);
    });
});
