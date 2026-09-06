import type { Pool } from "pg";
import { MultiplayerApp, type AppAdapters } from "../../src/app.js";
import type { AppContract } from "../../src/contract.js";
import type {
  Project,
  ProjectRepositoryConnection,
  Task,
} from "../../src/models.js";
import type { TaskPlanningRequirements } from "../../src/task-planning-requirements.js";
import { ownerTestPool } from "./test-app.js";

/** Complete synthetic V3 prerequisites for publication read/claim/supersession tests.
 * Observations come from a local adapter; the real submission/review guards still run.
 * Repeated plans in the same project reuse their one synthetic repository connection. */
export async function preparePublicationReadFixture(
  app: AppContract & { adapters: AppAdapters },
  project: Pick<Project, "id">,
  tasks: Task[],
  owner?: Pool,
) {
  const pin = "c".repeat(40),
    connectionId = `planning_${project.id}`;
  const repository: ProjectRepositoryConnection = {
    id: connectionId,
    projectId: project.id,
    provider: "github",
    installationId: 1,
    providerRepositoryId: "fixture",
    repositoryNodeId: "fixture",
    ownerProviderId: "fixture",
    ownerNodeId: "fixture",
    ownerLogin: "fixture",
    name: "project",
    fullName: "fixture/project",
    htmlUrl: "https://example.test/project",
    defaultBranch: "main",
    visibility: "PUBLIC",
    licenseKey: "mit",
    licenseName: "MIT",
    licenseSpdx: "MIT",
    licenseHtmlUrl: null,
    licensePath: null,
    connectedByUserId: "owner",
    createdAt: 1,
    refreshedAt: 1,
  };
  if (app instanceof MultiplayerApp) {
    if (!app.db.repositories.some((row) => row.id === connectionId))
      app.db.repositories.push(repository);
  } else {
    const row = Object.fromEntries(
      Object.entries(repository).map(([key, value]) => [
        key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
        value,
      ]),
    );
    await (owner ?? ownerTestPool()!).query(
      "INSERT INTO repositories SELECT * FROM jsonb_populate_record(NULL::repositories,$1::jsonb) ON CONFLICT (id) DO NOTHING",
      [JSON.stringify(row)],
    );
  }

  app.adapters.taskPlanningEvidence = {
    observe: async (projectId, input) => ({
      repository: {
        projectId,
        connectionId,
        repositoryUrl: repository.htmlUrl,
        visibility: "PUBLIC",
        baseBranch: "main",
        baseSha: pin,
        observedAt: 1,
      },
      skills: input.requiredSkills.map(({ name: _name, ...skill }) => ({
        ...skill,
        observedAt: 1,
      })),
    }),
  };
  const primary = {
      provider: "fixture-a",
      model: "model-a",
      effort: "high" as const,
    },
    fallback = {
      provider: "fixture-b",
      model: "model-b",
      effort: "medium" as const,
    };
  for (const task of tasks) {
    const updated = await app.updateTask(
      "owner",
      task.id,
      {
        ...task.fields,
        repositoryId: connectionId,
        baseSha: pin,
        allowedPaths: task.fields.allowedPaths.length
          ? task.fields.allowedPaths
          : ["docs/**"],
        expectedArtifactType:
          task.fields.expectedArtifactType ?? "reviewed_document",
      },
      task.revision,
    );
    await app.setTaskModelRequirement("owner", task.id, {
      allowed: [
        {
          provider: primary.provider,
          model: primary.model,
          minEffort: primary.effort,
        },
        {
          provider: fallback.provider,
          model: fallback.model,
          minEffort: fallback.effort,
        },
      ],
      note: "Synthetic model metadata for lifecycle tests.",
    });
    const requirements: TaskPlanningRequirements = {
      schemaVersion: 1,
      repository: { connectionId, baseBranch: "main", baseSha: pin },
      models: { recommended: primary, fallback, allowed: [primary, fallback] },
      deliverable: {
        kind: updated.fields.expectedArtifactType!,
        description:
          "A scoped help-text patch with criterion-by-criterion review evidence.",
      },
      verification: {
        automated: {
          commands: [...updated.fields.requiredCommands],
          notApplicableReason: updated.fields.requiredCommands.length
            ? null
            : "This copy fixture uses the manual mobile protocol.",
        },
        manual: {
          steps: [
            "Read the changed help section at 320 px and follow its joining instructions. Confirm text is visible without horizontal overflow.",
          ],
          evidence: [
            "Record the resulting page and each acceptance criterion outcome.",
          ],
          notApplicableReason: null,
        },
      },
      acceptanceWorkflow: [
        "Contributor records each criterion and the reproducible check result.",
        "Maintainer repeats the material checks and records acceptance or requested changes.",
      ],
      requiredSkills: [
        {
          name: "Help review fixture",
          repositoryUrl: "https://example.test/skills",
          commitSha: pin,
          path: "help/SKILL.md",
          downloadUrl: `https://example.test/skills/${pin}/help/SKILL.md`,
        },
      ],
    };
    const saved = await app.setTaskPlanningRequirements(
      "owner",
      task.id,
      requirements,
      updated.revision,
    );
    Object.assign(task, saved);
  }
}
