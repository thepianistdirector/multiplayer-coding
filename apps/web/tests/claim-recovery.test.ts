// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Project } from '@multiplayer/server';
import { PublicQuestClaim, type PublicQuestClaimState } from '../components/tanduna/PublicQuestClaim';
import { TaskReleaseForm } from '../components/tanduna/TaskForms';
import { PublicTaskBrief, type SavedTask } from '../components/tanduna/PublicTaskBrief';

const project = { name: 'Star charts', slug: 'star-charts' } as Project;
const fields = {
  title: 'Show a star', goal: 'Find a star.', body: 'Draw the sky.', acceptanceCriteria: ['The sky is visible.'],
  repositoryId: null, baseSha: null, networkPolicy: 'none', expectedArtifactType: null,
  allowedPaths: [], prohibitedPaths: [], requiredCommands: [], secretScope: [], maxExecutionPermissions: [],
};
const taskId = 'tsk_e65b40c5de5240b8bdb1fdb30cfbe349';
const current = '/projects/star-charts/quests/' + taskId;

it.each([
  ['join', 'Somebody else claimed this quest.'],
  ['claim', 'The server did not confirm the claim.'],
  ['claimed', 'The server did not confirm the release.'],
  ['maintainer', 'The server did not confirm the release.'],
] as const)('offers a fresh read, not another write, after a %s failure', async (kind, message) => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  const holding = kind === 'claimed';
  const managing = kind === 'maintainer';
  const state: PublicQuestClaimState = holding || managing
    ? { kind: 'claimed', name: 'Bea', mine: holding, since: 'today', note: null, credit: holding ? 'linked' : null, justClaimed: holding, canRelease: holding }
    : { kind, credit: 'missing' };
  const task = { id: taskId, fields, title: fields.title, revision: 1, status: holding || managing ? 'CLAIMED' : 'READY',
    claim: holding || managing ? { userId: 'bea' } : null } as unknown as SavedTask;
  const submit = vi.fn(async () => {
    if (kind !== 'join') throw new Error('Lost response');
    return { status: 'error' as const, message };
  });
  const claim = createElement(PublicQuestClaim, { state, slug: project.slug, taskId, action: submit, releaseAction: submit, justReleased: !holding && !managing });
  const controls = managing ? createElement(TaskReleaseForm, { slug: project.slug, taskId, action: submit, claimVersion: 'a'.repeat(64) }) : null;
  try {
    await act(async () => root.render(createElement(PublicTaskBrief, { project, task, claim, holding, controls, claimKind: state.kind })));
    const write = el.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(write.textContent).toMatch(managing ? /Release their claim/ : holding ? /Release this quest/ : /claim/i);
    expect(el.textContent).toContain(managing ? 'Bea' : 'Copy for my agent');
    await act(async () => write.click());
    const alert = el.querySelector('[role=alert]');
    expect(alert?.textContent).toContain(message);
    expect(document.activeElement).toBe(alert);
    expect(el.querySelector('button[type=submit]')).toBeNull();
    expect(el.querySelector('[data-stamp=open], [data-stamp=claimed]')).toBeNull();
    expect(el.textContent).not.toMatch(/Link GitHub|Nobody has claimed|You claimed it|Claim it\.|Copy for my agent|Released\.|Claimed\. Copy/);
    expect(el.textContent).not.toContain('Bea');
    expect(el.textContent).toContain(fields.goal);
    expect(el.querySelector('a[href="' + current + '"]')?.textContent).toBe('Check quest status');
    expect(submit).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  }
});
