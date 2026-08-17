export type PlanKey =
  | 'personal_free'
  | 'builder_plus'
  | 'project_free'
  | 'project_boost'
  | 'project_scale'
  | 'capacity_pass';

export interface PlanDefinition {
  key: PlanKey;
  name: string;
  interval: 'month' | 'once';
  priceUsdCents: number;
  entitlements: Record<string, number | boolean>;
}

export const PLAN_DEFINITIONS: Record<PlanKey, PlanDefinition> = {
  personal_free: {
    key: 'personal_free',
    name: 'Free personal',
    interval: 'month',
    priceUsdCents: 0,
    entitlements: {
      max_owned_active_projects: 3,
      max_external_active_builder: 3,
      max_personal_runners: 1,
    },
  },
  builder_plus: {
    key: 'builder_plus',
    name: 'Builder Plus',
    interval: 'month',
    priceUsdCents: 900,
    entitlements: {
      max_owned_active_projects: 20,
      max_external_active_builder: 20,
      max_personal_runners: 5,
      advanced_analytics: true,
      custom_profile: true,
    },
  },
  project_free: {
    key: 'project_free',
    name: 'Free Project',
    interval: 'month',
    priceUsdCents: 0,
    entitlements: {
      active_build_slots: 5,
      concurrent_local_runs: 2,
      connected_repositories: 3,
      attachment_bytes: 2 * 1024 * 1024 * 1024,
      max_attachment_bytes: 25 * 1024 * 1024,
      run_event_retention_days: 30,
      raw_artifact_retention_days: 7,
      sponsored_builder_slots: 0,
      project_runner: false,
    },
  },
  project_boost: {
    key: 'project_boost',
    name: 'Project Boost',
    interval: 'month',
    priceUsdCents: 1500,
    entitlements: {
      active_build_slots: 20,
      concurrent_local_runs: 5,
      connected_repositories: 10,
      attachment_bytes: 10 * 1024 * 1024 * 1024,
      max_attachment_bytes: 25 * 1024 * 1024,
      run_event_retention_days: 90,
      raw_artifact_retention_days: 30,
      sponsored_builder_slots: 20,
      project_analytics: true,
    },
  },
  project_scale: {
    key: 'project_scale',
    name: 'Project Scale',
    interval: 'month',
    priceUsdCents: 3900,
    entitlements: {
      active_build_slots: 100,
      concurrent_local_runs: 20,
      connected_repositories: 50,
      attachment_bytes: 50 * 1024 * 1024 * 1024,
      max_attachment_bytes: 25 * 1024 * 1024,
      run_event_retention_days: 365,
      raw_artifact_retention_days: 90,
      sponsored_builder_slots: 100,
      project_runner: true,
      audit_export: true,
      advanced_role_templates: true,
      priority_jam_capacity: true,
    },
  },
  capacity_pass: {
    key: 'capacity_pass',
    name: 'Capacity Pass',
    interval: 'once',
    priceUsdCents: 1000,
    entitlements: {
      active_build_slots: 10,
    },
  },
};

export const CAPACITY_PASS_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
