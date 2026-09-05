import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { seedApp } from '../src/seed.js';

describe('poll developer estimates file persistence', () => {
  it('round-trips explicit, zero, null, and omitted person-minute estimates', async () => {
    const app = await seedApp();
    const project = await app.getPublicProject('neon-colony', 'usr_bob');
    const proposal = await app.createProposal(
      'usr_bob',
      project.id,
      'Choose effort',
      'Compare developer effort in person-minutes.',
      {
        options: [
          {
            key: 'prepared',
            label: 'Prepared',
            explanation: 'The work is already prepared.',
            estimatedTokens: {
              min: 50,
              max: 100,
              basis: 'token sample',
              provenance: 'proposal author',
            },
            estimatedDeveloperMinutes: {
              min: 0,
              max: 0,
              basis: 'completed prerequisite',
              provenance: 'proposal author',
            },
            risks: [],
          },
          {
            key: 'bounded',
            label: 'Bounded',
            explanation: 'A bounded implementation.',
            estimatedTokens: null,
            estimatedDeveloperMinutes: {
              min: 90,
              max: 150,
              basis: 'task breakdown',
              provenance: 'maintainer estimate',
            },
            risks: ['Integration may add effort'],
          },
          {
            key: 'unknown-null',
            label: 'Unknown null',
            explanation: 'Effort is explicitly unknown.',
            estimatedTokens: null,
            estimatedDeveloperMinutes: null,
            risks: [],
          },
          {
            key: 'unknown-omitted',
            label: 'Unknown omitted',
            explanation: 'Effort was not supplied.',
            estimatedTokens: null,
            risks: [],
          },
        ],
      },
    );
    const before = await app.getScopedProposalView(project.slug, proposal.id, 'usr_bob');
    expect(before.options.map((option) => option.estimatedDeveloperMinutes)).toEqual([
      {
        min: 0,
        max: 0,
        basis: 'completed prerequisite',
        provenance: 'proposal author',
      },
      {
        min: 90,
        max: 150,
        basis: 'task breakdown',
        provenance: 'maintainer estimate',
      },
      null,
      null,
    ]);
    expect(before.options[0]?.estimatedTokens).toEqual({
      min: 50,
      max: 100,
      basis: 'token sample',
      provenance: 'proposal author',
    });

    const directory = await mkdtemp(path.join(tmpdir(), 'poll-resources-'));
    const file = path.join(directory, 'app.json');
    try {
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters);
      const after = await reloaded.getScopedProposalView(project.slug, proposal.id, 'usr_bob');
      expect(after.options).toEqual(before.options);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('hydrates proposal option rows written before developer estimates existed', async () => {
    const app = await seedApp();
    const project = await app.getPublicProject('neon-colony', 'usr_bob');
    const proposal = await app.createProposal('usr_bob', project.id, 'Legacy resource row', 'Body');
    const legacy = structuredClone(app.db) as unknown as {
      proposalOptions: Array<Record<string, unknown>>;
    };
    for (const option of legacy.proposalOptions) {
      delete option.estimatedDeveloperMinutesMin;
      delete option.estimatedDeveloperMinutesMax;
      delete option.developerEstimateBasis;
      delete option.developerEstimateProvenance;
    }

    const directory = await mkdtemp(path.join(tmpdir(), 'poll-resources-legacy-'));
    const file = path.join(directory, 'app.json');
    try {
      await writeFile(file, JSON.stringify(legacy), 'utf8');
      const loaded = new MultiplayerApp(await loadDatabase(file), app.adapters);
      const view = await loaded.getScopedProposalView(project.slug, proposal.id, 'usr_bob');
      expect(view.options.map((option) => option.estimatedDeveloperMinutes)).toEqual([
        null,
        null,
      ]);
      expect(
        loaded.db.proposalOptions
          .filter((option) => option.proposalId === proposal.id)
          .map((option) => ({
            min: option.estimatedDeveloperMinutesMin,
            max: option.estimatedDeveloperMinutesMax,
            basis: option.developerEstimateBasis,
            provenance: option.developerEstimateProvenance,
          })),
      ).toEqual([
        { min: null, max: null, basis: null, provenance: null },
        { min: null, max: null, basis: null, provenance: null },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
