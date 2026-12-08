import { readFileSync } from 'node:fs';
import { assertProductionConfig, loadConfig } from '@multiplayer/config';
import { githubConnectionAdapterFromEnv, pullRequestGateFromEnv } from '@multiplayer/server';
import { describe, expect, it } from 'vitest';

/*
 * The production Worker boots only if its committed vars plus the secrets named in wrangler.jsonc
 * satisfy the production config checks. A missing var otherwise surfaces as a 500 on tanduna.com.
 */

interface WorkerEnvConfig {
  name: string;
  routes: Array<{ pattern: string; custom_domain?: boolean }>;
  images: { binding: string };
  vars: Record<string, string>;
  hyperdrive: Array<{ binding: string; id: string }>;
  services: Array<{ binding: string; service: string }>;
  triggers: { crons: string[] };
}

const raw = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
// JSONC: drop comments outside strings, then trailing commas.
const json = raw.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*/g, (_match, string?: string) => string ?? '').replace(/,(\s*[}\]])/g, '$1');
const config = JSON.parse(json) as { env: { production: WorkerEnvConfig } };
const production = config.env.production;
const secretNames = [...raw.matchAll(/^\s*\/\/.*$/gm)]
  .map((line) => line[0].replace(/^\s*\/\/\s?/, ''))
  .join(' ')
  .match(/(?<=secret put --env production\):)[^.]*/)?.[0]
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean);

function productionEnv(): NodeJS.Dict<string> {
  const secrets = Object.fromEntries((secretNames ?? []).map((name) => [name, `${name.toLowerCase()}-0123456789abcdef0123456789abcdef`]));
  return { ...production.vars, ...secrets };
}

describe('production Worker configuration (wrangler.jsonc env.production)', () => {
  it('names every secret it needs, and its vars carry none', () => {
    expect(secretNames).toEqual(
      expect.arrayContaining(['CLERK_SECRET_KEY', 'CLERK_WEBHOOK_SIGNING_SECRET', 'GITHUB_APP_PRIVATE_KEY', 'GITHUB_WEBHOOK_SECRET']),
    );
    for (const [name, value] of Object.entries(production.vars)) {
      expect(secretNames).not.toContain(name);
      expect(value, name).not.toMatch(/^(sk_|whsec_)|PRIVATE KEY/);
    }
  });

  it('passes the production config checks with those secrets', () => {
    const env = productionEnv();
    const app = loadConfig(env);
    expect(app.appEnv).toBe('production');
    expect(app.authMode).toBe('clerk');
    expect(() => assertProductionConfig(app, env)).not.toThrow();
  });

  it('opens the live GitHub connection with the Gauntlet still on mock', () => {
    const env = productionEnv();
    const connection = githubConnectionAdapterFromEnv(env);
    expect(connection.mode).toBe('live');
    expect(pullRequestGateFromEnv(env, connection).mode).toBe('mock');
  });

  it('builds with the same public vars and Clerk mode, so the baked CSP admits Clerk', () => {
    const scripts = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> })
      .scripts;
    const buildEnv = Object.fromEntries(
      [...(scripts['cf:build:production'] ?? '').matchAll(/\b([A-Z_]+)=(\S+)/g)].map((match) => [match[1], match[2]]),
    );
    expect(buildEnv).toEqual({
      AUTH_MODE: production.vars.AUTH_MODE,
      NEXT_PUBLIC_APP_URL: production.vars.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: production.vars.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    });
  });

  it('serves tanduna.com from its own Worker and database', () => {
    expect(production.name).toBe('tanduna');
    expect(production.routes).toEqual([{ pattern: 'tanduna.com', custom_domain: true }]);
    expect(production.images).toEqual({ binding: 'IMAGES' });
    expect(production.services).toEqual([{ binding: 'WORKER_SELF_REFERENCE', service: 'tanduna' }]);
    expect(production.triggers.crons).toHaveLength(1);
    expect(production.hyperdrive.map((h) => h.binding).sort()).toEqual(['HYPERDRIVE_APP', 'HYPERDRIVE_SERVICE']);
    expect(production.vars.NEXT_PUBLIC_APP_URL).toBe('https://tanduna.com');
    expect(production.vars.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY).toMatch(/^pk_live_/);
  });
});
