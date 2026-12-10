import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { runProjectCreateAction } from '../lib/project-create-action';
import { createdProjectHref, emptyProjectFormValues } from '../lib/project-create-form';

const details = [{ id: 'image-one', altText: 'A shared garden', caption: 'An early sketch', isReference: true }];
function form(images = details, overrides: Record<string, string> = {}) {
  const fields = { ...emptyProjectFormValues(), name: ' Garden ', slug: 'garden', tagline: ' Grow together ', description: ' **Keep these words** ', repositoryCandidateId: 'candidate-original', orderedMediaIds: JSON.stringify(images.map(row => row.id)), imageDetails: JSON.stringify(images), ...overrides };
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return { data, fields };
}
function setup(staged = ['image-one']) {
  const result = { project: { id: 'project-one', slug: 'garden' }, repository: { id: 'repository-one', projectId: 'project-one' } } as Awaited<ReturnType<AppContract['createProjectWithRepository']>>;
  const methods = {
    listStagedProjectMedia: vi.fn().mockResolvedValue(staged.map(id => ({ id }))),
    updateStagedProjectMediaDetails: vi.fn().mockResolvedValue([]),
    createProjectWithRepository: vi.fn().mockResolvedValue(result),
    listProjectMedia: vi.fn().mockResolvedValue(details),
  };
  return { app: methods as unknown as AppContract, methods, result };
}

describe('repository-first project create action', () => {
  it('builds the project from its own fields only, whatever else the form carries', async () => {
    const { app, methods } = setup();
    await runProjectCreateAction(app, 'owner', form([], { organizationId: 'org_attacker' }).data);
    expect(methods.createProjectWithRepository.mock.calls[0]?.[1].project).not.toHaveProperty('organizationId');
  });

  it('opens the new project, or its images page when the image details need another look', () => {
    const created = { status: 'created' as const, projectSlug: 'garden', message: null };
    expect(createdProjectHref({ ...created, imageDetailsApplied: true })).toBe('/projects/garden');
    expect(createdProjectHref({ ...created, imageDetailsApplied: false })).toBe('/projects/garden/settings/images?creationRecovered=1');
  });

  it('creates without images and delegates candidate verification to the atomic core', async () => {
    const { app, methods, result } = setup();
    const response = await runProjectCreateAction(app, 'owner', form([]).data);
    expect(response).toEqual({ status: 'success', ...result, imageDetailsApplied: true, message: null });
    expect(methods.listStagedProjectMedia).not.toHaveBeenCalled();
    expect(methods.updateStagedProjectMediaDetails).not.toHaveBeenCalled();
    expect(methods.createProjectWithRepository).toHaveBeenCalledWith('owner', { repositoryCandidateId: 'candidate-original', orderedMediaIds: [], project: { name: 'Garden', slug: 'garden', tagline: 'Grow together', descriptionMarkdown: ' **Keep these words** ', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' } });
  });

  it('awaits staged metadata persistence before creating with the exact ordered IDs', async () => {
    const { app, methods } = setup();
    let finish!: () => void;
    methods.updateStagedProjectMediaDetails.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const pending = runProjectCreateAction(app, 'owner', form().data);
    await vi.waitFor(() => expect(methods.updateStagedProjectMediaDetails).toHaveBeenCalledWith('owner', details));
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
    finish();
    expect((await pending).status).toBe('success');
    expect(methods.createProjectWithRepository.mock.calls[0]?.[1].orderedMediaIds).toEqual(['image-one']);
  });

  it('keeps raw values and never creates after metadata persistence fails', async () => {
    const { app, methods } = setup();
    methods.updateStagedProjectMediaDetails.mockRejectedValue(new Error('secret provider response'));
    const { data, fields } = form();
    const response = await runProjectCreateAction(app, 'owner', data);
    expect(response).toMatchObject({ status: 'rejected', reason: 'transport', values: fields });
    expect(JSON.stringify(response)).not.toContain('secret provider response');
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
  });

  it('recovers an attached completed create even with an expired candidate and changed image words', async () => {
    const { app, methods, result } = setup([]);
    const changed = [{ ...details[0]!, caption: 'Changed after the response was lost' }];
    const response = await runProjectCreateAction(app, 'owner', form(changed, { repositoryCandidateId: 'expired-completed-candidate' }).data);
    expect(response).toMatchObject({ status: 'success', ...result, imageDetailsApplied: false });
    if (response.status === 'success') expect(response.message).toContain('could not be confirmed');
    expect(methods.updateStagedProjectMediaDetails).not.toHaveBeenCalled();
    expect(methods.createProjectWithRepository).toHaveBeenCalledWith('owner', expect.objectContaining({ repositoryCandidateId: 'expired-completed-candidate', orderedMediaIds: ['image-one'] }));
  });

  it('does not mutate a partial staging selection before authoritative replay or refusal', async () => {
    const { app, methods } = setup(['image-one']);
    const images = [...details, { ...details[0]!, id: 'missing-image' }];
    methods.createProjectWithRepository.mockRejectedValue(new DomainError('NOT_FOUND', 'Project media not found'));
    const response = await runProjectCreateAction(app, 'owner', form(images).data);
    expect(response).toMatchObject({ status: 'invalid', errors: [{ field: 'images' }] });
    expect(methods.updateStagedProjectMediaDetails).not.toHaveBeenCalled();
  });

  it('allows core replay when another create attaches the images after the staging read', async () => {
    const { app, methods } = setup();
    methods.listStagedProjectMedia.mockResolvedValueOnce([{ id: 'image-one' }]).mockResolvedValueOnce([]);
    methods.updateStagedProjectMediaDetails.mockRejectedValue(new DomainError('NOT_FOUND', 'Project media not found'));
    expect(await runProjectCreateAction(app, 'owner', form().data)).toMatchObject({ status: 'success', imageDetailsApplied: true });
    expect(methods.createProjectWithRepository).toHaveBeenCalledTimes(1);
  });

  it('does not reinterpret a metadata rejection while the selected uploads still exist', async () => {
    const { app, methods } = setup();
    methods.updateStagedProjectMediaDetails.mockRejectedValue(new DomainError('NOT_FOUND', 'Project media not found'));
    expect(await runProjectCreateAction(app, 'owner', form().data)).toMatchObject({ status: 'invalid', errors: [{ field: 'images' }] });
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
  });

  it('reports successful project recovery without confirming changed gallery details', async () => {
    const { app, methods } = setup();
    methods.listProjectMedia.mockResolvedValue([{ ...details[0]!, caption: 'Saved concurrently by another request' }]);
    expect(await runProjectCreateAction(app, 'owner', form().data)).toMatchObject({ status: 'success', imageDetailsApplied: false });
    expect(methods.listProjectMedia).toHaveBeenCalledExactlyOnceWith('garden', 'owner');
  });

  it('preserves confirmed creation when gallery readback fails', async () => {
    const { app, methods, result } = setup();
    methods.listProjectMedia.mockRejectedValue(new Error('internal readback failure'));
    const response = await runProjectCreateAction(app, 'owner', form().data);
    expect(response).toMatchObject({ status: 'success', project: result.project, imageDetailsApplied: false });
    expect(JSON.stringify(response)).not.toContain('internal readback failure');
  });

  it.each([
    ['CONFLICT', 'Project slug taken', 'conflict'],
    ['CONFLICT', 'GitHub repository identity changed', 'repository'],
    ['INVALID_INPUT', 'GitHub repository candidate is invalid or expired', 'repository'],
    ['CONFLICT', 'This repository choice was already used for a different project', 'stale'],
    ['CONFLICT', 'opaque provider failure with a sensitive URL', 'stale'],
  ] as const)('classifies %s / %s without exposing provider details', async (code, message, reason) => {
    const { app, methods } = setup();
    methods.createProjectWithRepository.mockRejectedValue(new DomainError(code, message, { token: 'private-token' }));
    const { data, fields } = form([]);
    const response = await runProjectCreateAction(app, 'owner', data);
    expect(response).toMatchObject({ status: 'rejected', reason, values: fields });
    expect(JSON.stringify(response)).not.toContain('private-token');
    expect(JSON.stringify(response)).not.toContain('sensitive URL');
  });

  it.each([
    { name: '' },
    { orderedMediaIds: '["different-id"]' },
    { orderedMediaIds: '["image-one","image-one"]', imageDetails: JSON.stringify([...details, ...details]) },
    { imageDetails: 'not JSON' },
    { imageDetails: JSON.stringify([{ ...details[0], caption: 'x\u0000y' }]) },
    { imageDetails: JSON.stringify([{ ...details[0], caption: ' '.repeat(501) }]) },
  ])('rejects invalid input before any app read or write: %j', async overrides => {
    const { app, methods } = setup();
    const { data, fields } = form(details, overrides);
    expect(await runProjectCreateAction(app, 'owner', data)).toMatchObject({ status: 'invalid', values: fields });
    for (const method of Object.values(methods)) expect(method).not.toHaveBeenCalled();
  });

  it('does not create after staging lookup fails and keeps unknown failures generic', async () => {
    const { app, methods } = setup();
    methods.listStagedProjectMedia.mockRejectedValue(new Error('postgres connection password'));
    const response = await runProjectCreateAction(app, 'owner', form().data);
    expect(response).toMatchObject({ status: 'rejected', reason: 'transport' });
    expect(JSON.stringify(response)).not.toContain('password');
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
  });
});
