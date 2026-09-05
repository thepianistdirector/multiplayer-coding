import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskPublication } from '@multiplayer/server';
import { submitTaskPublicationAction, getTaskPublicationAction, reviewTaskPublicationAction } from '../app/p/[projectSlug]/tasks/publication-actions';
import { decideAction } from '../app/p/[projectSlug]/proposals/[proposalId]/decision-actions';
import { publicationReviewMode, taskPublicationFrozen, findPollTaskPublication, publicationAllowsVoting } from '../lib/task-publication-web';
import { requirePublicationResult } from '../components/tanduna/TaskPublicationWorkspace';
import { TaskPublicationPanel, type PublicationView } from '../components/tanduna/TaskPublicationPanel';

const fake = vi.hoisted(() => ({
  app: {
    adapters: { taskPublicationReview: { mode: 'disabled' } },
    getProjectBySlug: vi.fn(), submitTaskPublication: vi.fn(), getTaskPublication: vi.fn(),
    reviewTaskPublication: vi.fn(), listProjectTasks: vi.fn(), getScopedProposalView: vi.fn(), decideProposal: vi.fn(),
  },
  save: vi.fn(), revalidate: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'maintainer-1' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fake.app, saveApp: fake.save }));
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidate }));
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); }, notFound: () => { throw new Error('not found'); } }));

const publication = {
  id: 'publication-1', projectId: 'project-1', proposalId: 'poll-1', optionKey: 'build', status: 'SUBMITTED',
  request: { requestId: 'request-1', snapshotHash: 'a'.repeat(64), snapshot: { tasks: [{ taskId: 'task-1', fields: { title: 'First task' }, dependsOnTaskIds: [] }] } },
  review: { requestId: 'request-1', snapshotHash: 'a'.repeat(64), scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PENDING', reason: 'disabled' },
} as TaskPublication;
const input = { proposalId: 'poll-1', optionKey: 'build', taskIds: ['task-1'], dependencies: [{ taskId: 'task-1', dependsOnTaskIds: [] }] };

describe('ordinary task publication web wiring', () => {
  it('uses the configured production reviewer delivery and supports an explicit pause', () => {
    expect(publicationReviewMode(fake.app as never, { VERCEL_ENV: 'production' })).toBe('remote_codex');
    expect(publicationReviewMode(fake.app as never, { VERCEL_ENV: 'production', TANDUNA_TASK_REVIEW_MODE: 'disabled' })).toBe('disabled');
    expect(publicationReviewMode(fake.app as never, { VERCEL_ENV: 'preview' })).toBe('disabled');
  });

  beforeEach(() => {
    vi.stubGlobal('React', React); vi.stubEnv('TANDUNA_TASK_REVIEW_MODE', ''); vi.clearAllMocks();
    fake.app.adapters.taskPublicationReview.mode = 'disabled';
    fake.app.getProjectBySlug.mockResolvedValue({ id: 'project-1' });
    fake.app.submitTaskPublication.mockResolvedValue(publication);
    fake.app.getTaskPublication.mockResolvedValue(publication);
    fake.app.reviewTaskPublication.mockResolvedValue(publication);
    fake.app.listProjectTasks.mockResolvedValue({ tasks: [] });
    fake.app.getScopedProposalView.mockResolvedValue({ publicationId: null });
    fake.app.decideProposal.mockResolvedValue({ id: 'poll-1' });
    fake.save.mockResolvedValue(undefined);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('submits through the normal scoped wrapper, persists, then refreshes public and workspace paths', async () => {
    await expect(submitTaskPublicationAction('project', input)).resolves.toEqual({ ok: true, publication });
    expect(fake.app.getProjectBySlug).toHaveBeenCalledWith('project', 'maintainer-1');
    expect(fake.app.submitTaskPublication).toHaveBeenCalledWith('maintainer-1', 'project-1', input);
    expect(fake.save).toHaveBeenCalledWith(fake.app);
    expect(fake.save.mock.invocationCallOrder[0]).toBeLessThan(fake.revalidate.mock.invocationCallOrder[0]!);
    for (const path of ['/p/project/tasks/task-1', '/p/project/tasks/task-1/brief', '/projects/project/tasks/task-1', '/projects/project', '/p/project/proposals/poll-1']) expect(fake.revalidate).toHaveBeenCalledWith(path);
  });

  it('keeps a failed persistence acknowledgment out of the success path and preserves readable client feedback', async () => {
    fake.save.mockRejectedValue(new Error('Private persistence details'));
    const result = await submitTaskPublicationAction('project', input);
    expect(result.ok).toBe(false);
    expect(fake.revalidate).not.toHaveBeenCalled();
    await expect(requirePublicationResult(Promise.resolve(result))).rejects.toThrow('saved publication was not confirmed');
  });

  it('reads saved status through the documented scoped method without starting a review', async () => {
    await expect(getTaskPublicationAction('project', 'publication-1')).resolves.toEqual({ ok: true, publication });
    expect(fake.app.getTaskPublication).toHaveBeenCalledWith('project', 'publication-1', 'maintainer-1');
    expect(fake.app.reviewTaskPublication).not.toHaveBeenCalled();
    expect(fake.save).not.toHaveBeenCalled();
  });

  it('keeps remote and disabled modes out of the web review adapter', async () => {
    for (const mode of ['', 'remote_codex']) {
      vi.stubEnv('TANDUNA_TASK_REVIEW_MODE', mode);
      const result = await reviewTaskPublicationAction('project', 'publication-1');
      expect(result.ok).toBe(false);
      expect(fake.app.reviewTaskPublication).not.toHaveBeenCalled();
      expect(fake.save).not.toHaveBeenCalled();
    }
    expect(publicationReviewMode(fake.app as never)).toBe('remote_codex');
  });

  it('requeues only a failed remote review through the atomic expected-status guard', async () => {
    vi.stubEnv('TANDUNA_TASK_REVIEW_MODE','remote_codex');
    fake.app.getTaskPublication.mockResolvedValue({...publication,review:{...publication.review,status:'FAILED',reason:'network'}});
    await expect(reviewTaskPublicationAction('project','publication-1')).resolves.toEqual({ok:true,publication});
    expect(fake.app.reviewTaskPublication).toHaveBeenCalledWith('maintainer-1','publication-1','FAILED');
    for(const status of ['RUNNING','CHANGES_REQUESTED'] as const){
      fake.app.reviewTaskPublication.mockClear();
      fake.app.getTaskPublication.mockResolvedValue({...publication,review:{...publication.review,status}});
      expect((await reviewTaskPublicationAction('project','publication-1')).ok).toBe(false);
      expect(fake.app.reviewTaskPublication).not.toHaveBeenCalled();
    }
    fake.app.getTaskPublication.mockResolvedValue({...publication,review:{...publication.review,status:'FAILED',reason:'network'}});
    fake.app.adapters.taskPublicationReview.mode='codex_cli';
    expect((await reviewTaskPublicationAction('project','publication-1')).ok).toBe(false);
    expect(fake.app.reviewTaskPublication).not.toHaveBeenCalled();
  });

  it('uses an actually enabled manual adapter only after scoped read and persists its result', async () => {
    fake.app.adapters.taskPublicationReview.mode = 'responses';
    await expect(reviewTaskPublicationAction('project', 'publication-1')).resolves.toEqual({ ok: true, publication });
    expect(fake.app.reviewTaskPublication).toHaveBeenCalledWith('maintainer-1', 'publication-1');
    expect(fake.app.getTaskPublication.mock.invocationCallOrder[0]).toBeLessThan(fake.app.reviewTaskPublication.mock.invocationCallOrder[0]!);
    expect(fake.save).toHaveBeenCalledWith(fake.app);
  });

  it('loads linked publication metadata using the scoped proposal marker', async () => {
    fake.app.getScopedProposalView.mockResolvedValue({ publicationId: 'publication-1' });
    await expect(findPollTaskPublication(fake.app as never, 'project', 'poll-1', 'maintainer-1')).resolves.toEqual(publication);
    expect(fake.app.getTaskPublication).toHaveBeenCalledTimes(1);
  });

  it('passes the exact approved option and refreshes linked published task surfaces', async () => {
    fake.app.getScopedProposalView.mockResolvedValue({ publicationId: 'publication-1' });
    const form = new FormData();form.set('slug','project');form.set('proposalId','poll-1');form.set('approved','yes');form.set('approvedOptionKey','build');
    await decideAction(form);
    expect(fake.app.decideProposal).toHaveBeenCalledWith('maintainer-1','poll-1',true,'build');
    expect(fake.revalidate).toHaveBeenCalledWith('/projects/project/tasks/task-1');
    fake.app.getScopedProposalView.mockResolvedValue({ publicationId: null });form.delete('approvedOptionKey');
    await decideAction(form);
    expect(fake.app.decideProposal).toHaveBeenLastCalledWith('maintainer-1','poll-1',true,undefined);
  });

  it('shows remote queue and running recovery truth without offering the web manual review action', () => {
    const action=vi.fn();
    for(const status of ['PENDING','RUNNING'] as const){
      const view: PublicationView={...publication,review:{...publication.review,status}};
      const html=renderToStaticMarkup(createElement(TaskPublicationPanel,{initialTaskId:'task-1',tasks:[],polls:[],initialPublication:view,reviewMode:'remote_codex',actions:{submit:action,review:action,get:action}}));
      expect(html).not.toContain('Request Tanduna review');expect(html).not.toContain('Retry stalled review');expect(html).toContain('Reload saved status');
      expect(html).toContain(status==='PENDING'?'Queued for remote review':'remote reviewer recovers stalled attempts');
    }
    const failed: PublicationView={...publication,review:{...publication.review,status:'FAILED'}};
    const failedHtml=renderToStaticMarkup(createElement(TaskPublicationPanel,{initialTaskId:'task-1',tasks:[],polls:[],initialPublication:failed,reviewMode:'remote_codex',actions:{submit:action,review:action,get:action}}));
    expect(failedHtml).toContain('Retry queued review');
    expect(action).not.toHaveBeenCalled();
  });

  it('displays actual CLI provenance without inventing an observed model or provider response ID', () => {
    const view: PublicationView={...publication,status:'REVIEWED',review:{...publication.review,status:'PASSED',evidence:{kind:'provider',source:'codex_cli',requestedModel:'configured-model',observedModel:null,runId:'actual-thread-record',cliVersion:'fixture-version'}}};
    const action=vi.fn();const html=renderToStaticMarkup(createElement(TaskPublicationPanel,{initialTaskId:'task-1',tasks:[],polls:[],initialPublication:view,reviewMode:'remote_codex',actions:{submit:action,review:action,get:action}}));
    expect(html).toContain('Codex review passed');expect(html).toContain('Requested model:');expect(html).toContain('configured-model');expect(html).toContain('Not reported by the CLI');expect(html).toContain('actual-thread-record');expect(html).not.toContain('Response:');
    expect(taskPublicationFrozen({state:'SUBMITTED',publicationId:'publication-1',reviewStatus:'PENDING',reviewEvidenceKind:null,snapshotHash:'a',roadmapPosition:1,dependsOnTaskIds:[]})).toBe(true);
  });
  it('uses frozen snapshot task titles after a page reload without draft choices', () => {
    const saved = {...publication,request:{...publication.request,snapshot:{tasks:[
      {taskId:'task-1',fields:{title:'First frozen task'},dependsOnTaskIds:[]},
      {taskId:'task-2',fields:{title:'Second frozen task'},dependsOnTaskIds:['task-1']},
    ]}}};
    const html=renderToStaticMarkup(createElement(TaskPublicationPanel,{initialTaskId:'task-1',tasks:[],polls:[],initialPublication:saved,reviewMode:'remote_codex',actions:{submit:vi.fn(),review:vi.fn(),get:vi.fn()}}));
    expect(html).toContain('Depends on: First frozen task');
    expect(html).not.toContain('Depends on: task-1');
  });

  it('offers voting only after a bound provider pass while preserving unlinked polls', () => {
    expect(publicationAllowsVoting(null)).toBe(true);
    expect(publicationAllowsVoting(publication)).toBe(false);
    for(const status of ['RUNNING','FAILED','CHANGES_REQUESTED'] as const) expect(publicationAllowsVoting({...publication,review:{...publication.review,status} as TaskPublication['review']})).toBe(false);
    const passed={...publication,review:{...publication.review,status:'PASSED',evidence:{kind:'provider'}}} as TaskPublication;
    expect(publicationAllowsVoting(passed)).toBe(true);
    expect(publicationAllowsVoting({...passed,review:{...passed.review,evidence:{kind:'fixture'}} as TaskPublication['review']})).toBe(false);
    expect(publicationAllowsVoting({...passed,review:{...passed.review,snapshotHash:'different'} as TaskPublication['review']})).toBe(false);
  });

});
