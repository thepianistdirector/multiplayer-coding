#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const MCP_NAME = 'tanduna';
const TOKEN_ENV = 'TANDUNA_ACCESS_TOKEN';

export function codexAddArguments(mcpUrl) {
  return ['mcp', 'add', MCP_NAME, '--url', mcpUrl, '--bearer-token-env-var', TOKEN_ENV];
}

function configuredUrl(value) {
  return value?.transport?.url ?? value?.url ?? value?.server?.url ?? null;
}

function configuredTokenEnv(value) {
  return (
    value?.transport?.bearer_token_env_var ??
    value?.transport?.bearerTokenEnvVar ??
    value?.bearer_token_env_var ??
    value?.bearerTokenEnvVar ??
    null
  );
}

function canonicalUrl(value) {
  try {
    return new URL(value).toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function inspectCodexMcpGet(result, expectedMcpUrl) {
  if (result.error) throw result.error;
  if (result.status === 0) {
    let value;
    try {
      value = JSON.parse(result.stdout);
    } catch {
      throw new Error('Codex returned unreadable MCP configuration JSON');
    }
    const existingUrl = configuredUrl(value);
    const tokenEnv = configuredTokenEnv(value);
    const enabled = value?.enabled;
    if (
      canonicalUrl(existingUrl) !== canonicalUrl(expectedMcpUrl) ||
      tokenEnv !== TOKEN_ENV ||
      enabled === false
    ) {
      return {
        state: 'conflict',
        message: `Codex already has an incompatible '${MCP_NAME}' MCP configuration; remove or rename it manually before using this launcher.`,
      };
    }
    return { state: 'ready' };
  }

  const stderr = String(result.stderr ?? '');
  if (/not found|no mcp server named|does not exist|unknown mcp server/i.test(stderr)) {
    return { state: 'absent' };
  }
  throw new Error('Could not inspect the existing Codex MCP configuration');
}

function exactPublicConfig(value) {
  if (!value || typeof value !== 'object')
    throw new Error('Tanduna returned invalid public MCP configuration');
  const keys = ['origin', 'mcpUrl', 'supabaseUrl', 'supabasePublishableKey'];
  if (
    Object.keys(value).some((key) => !keys.includes(key)) ||
    keys.some((key) => typeof value[key] !== 'string' || value[key].length === 0)
  ) {
    throw new Error('Tanduna returned invalid public MCP configuration');
  }
  const origin = new URL(value.origin).origin;
  const mcpUrl = new URL(value.mcpUrl);
  if (mcpUrl.origin !== origin || mcpUrl.pathname !== '/api/mcp') {
    throw new Error('Tanduna returned an inconsistent MCP endpoint');
  }
  return value;
}

async function hiddenQuestion(prompt) {
  process.stdout.write(prompt);
  const previousRawMode = process.stdin.isRaw;
  process.stdin.setEncoding('utf8');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let answer = '';
  try {
    return await new Promise((resolve, reject) => {
      const onData = (value) => {
        for (const character of value) {
          if (character === '\u0003') {
            process.stdout.write('\n');
            cleanup();
            reject(new Error('Login cancelled'));
            return;
          }
          if (character === '\r' || character === '\n') {
            process.stdout.write('\n');
            cleanup();
            resolve(answer);
            return;
          }
          if (character === '\u007f' || character === '\b') {
            answer = [...answer].slice(0, -1).join('');
            continue;
          }
          if (character >= ' ') answer += character;
        }
      };
      const cleanup = () => process.stdin.off('data', onData);
      process.stdin.on('data', onData);
    });
  } finally {
    process.stdin.setRawMode(previousRawMode ?? false);
    process.stdin.pause();
  }
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log(`Usage: [TANDUNA_URL=https://tanduna.com] node tanduna-mcp-codex-login.mjs [-- CODEX_ARGS...]

Fetches Tanduna's public MCP configuration, prompts for a confirmed email and password,
ensures the named Codex MCP entry is compatible, and launches Codex with a short-lived token.
Passwords and tokens are not printed or persisted.`);
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Interactive terminal input is required');
  }

  const tandunaUrl = new URL(process.env.TANDUNA_URL ?? 'https://tanduna.com').origin;
  const configResponse = await fetch(new URL('/api/mcp/config', tandunaUrl), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!configResponse.ok) {
    throw new Error(`Tanduna MCP login is unavailable (HTTP ${configResponse.status})`);
  }
  const config = exactPublicConfig(await configResponse.json());

  const inspected = inspectCodexMcpGet(
    spawnSync('codex', ['mcp', 'get', MCP_NAME, '--json'], { encoding: 'utf8' }),
    config.mcpUrl,
  );
  if (inspected.state === 'conflict') throw new Error(inspected.message);

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const email = (await terminal.question('Tanduna email: ')).trim().toLowerCase();
  terminal.close();
  if (!email) throw new Error('Email is required');
  const password = await hiddenQuestion('Tanduna password: ');
  if (!password) throw new Error('Password is required');

  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: config.supabasePublishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(15_000),
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Supabase login returned HTTP ${response.status} without JSON`);
  }
  if (
    !response.ok ||
    typeof payload?.access_token !== 'string' ||
    payload.access_token.length === 0
  ) {
    const code = typeof payload?.error_code === 'string' ? ` (${payload.error_code})` : '';
    throw new Error(`Supabase login failed${code}`);
  }

  if (inspected.state === 'absent') {
    const added = spawnSync('codex', codexAddArguments(config.mcpUrl), { stdio: 'inherit' });
    if (added.error) throw added.error;
    if (added.status !== 0) throw new Error('Codex could not add the Tanduna MCP configuration');
  }

  const separator = process.argv.indexOf('--');
  const codexArgs = separator >= 0 ? process.argv.slice(separator + 1) : [];
  const codexEnvironment = { ...process.env, [TOKEN_ENV]: payload.access_token };
  delete codexEnvironment.TANDUNA_URL;
  const child = spawn('codex', codexArgs, { stdio: 'inherit', env: codexEnvironment });
  const result = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  if (result.signal) process.kill(process.pid, result.signal);
  else process.exitCode = result.code ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
