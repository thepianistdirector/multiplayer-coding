#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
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

export async function hiddenQuestion(prompt) {
  const previousRawMode = process.stdin.isRaw;
  let answer = '';
  let cleanup = () => {};
  try {
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    return await new Promise((resolve, reject) => {
      const onData = (value) => {
        for (const character of value) {
          if (character === '\u0003' || character === '\u0004') {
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
      const onEnd = () => {
        cleanup();
        reject(new Error('Login cancelled'));
      };
      cleanup = () => {
        process.stdin.off('data', onData);
        process.stdin.off('end', onEnd);
      };
      process.stdin.on('data', onData);
      process.stdin.once('end', onEnd);
      // The prompt is the signal to paste or type: echo must already be disabled,
      // and the input listener must be ready before it becomes visible.
      process.stdout.write(prompt);
      process.stdin.resume();
    });
  } finally {
    cleanup();
    process.stdin.setRawMode(previousRawMode ?? false);
    process.stdin.pause();
  }
}

export async function loginWithPassword(config, email, password, request = fetch) {
  const response = await request(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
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

  return payload.access_token;
}

export const GITHUB_CALLBACK_URL = 'http://127.0.0.1:43821/tanduna-mcp/callback';
const GITHUB_LOGIN_TIMEOUT_MS = 5 * 60 * 1_000;

export function parseLauncherArguments(args) {
  const separator = args.indexOf('--');
  const options = separator < 0 ? args : args.slice(0, separator);
  let client;
  let github = false;
  let help = false;
  for (let index = 0; index < options.length; index += 1) {
    const option = options[index];
    if (option === '--github') github = true;
    else if (option === '--help') help = true;
    else if (option === '--client') {
      const selected = options[++index];
      if (selected !== 'codex' && selected !== 'claude') {
        throw new Error('--client requires codex or claude.');
      }
      if (client && client !== selected) throw new Error('Choose only one --client.');
      client = selected;
    } else {
      throw new Error(
        'Unknown helper option. Use --client codex|claude, --github, --help, or -- before client arguments.',
      );
    }
  }
  return {
    github,
    help,
    ...(client ? { client } : {}),
    // Retain the existing export shape for callers using the default Codex launcher.
    codexArgs: separator < 0 ? [] : args.slice(separator + 1),
  };
}

export function createGitHubPkceAuthorization(supabaseUrl) {
  const verifier = randomBytes(32).toString('base64url');
  const authorizationUrl = new URL(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/authorize`);
  authorizationUrl.search = new URLSearchParams({
    provider: 'github',
    redirect_to: GITHUB_CALLBACK_URL,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 's256',
  }).toString();
  return { verifier, authorizationUrl: authorizationUrl.toString() };
}

function openSystemBrowser(url) {
  const command =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** Supabase owns the provider OAuth state; the local verifier binds the returned code to this attempt. */
export async function loginWithGitHub(
  config,
  {
    request = fetch,
    openBrowser = openSystemBrowser,
    log = console.log,
    signal,
    timeoutMs = GITHUB_LOGIN_TIMEOUT_MS,
  } = {},
) {
  const { verifier, authorizationUrl } = createGitHubPkceAuthorization(config.supabaseUrl);
  if (signal?.aborted) throw new Error('GitHub login cancelled. Run the helper again to retry.');
  return new Promise((resolve, reject) => {
    let settled = false;
    let exchanging = false;
    const exchangeAbort = new AbortController();
    const complete = (error, accessToken) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      exchangeAbort.abort();
      server.close();
      if (error) {
        server.closeAllConnections();
        reject(error);
      } else resolve(accessToken);
    };
    const cancel = () =>
      complete(new Error('GitHub login cancelled. Run the helper again to retry.'));
    const server = createServer(async (incoming, outgoing) => {
      outgoing.setHeader('Content-Type', 'text/plain; charset=utf-8');
      outgoing.setHeader('Cache-Control', 'no-store');
      outgoing.setHeader('Referrer-Policy', 'no-referrer');
      const url = new URL(incoming.url ?? '/', GITHUB_CALLBACK_URL);
      if (incoming.method !== 'GET' || url.pathname !== new URL(GITHUB_CALLBACK_URL).pathname) {
        outgoing.writeHead(404).end('Not found');
        return;
      }
      if (settled || exchanging) {
        outgoing.writeHead(409).end('This login is already being handled. Return to the terminal.');
        return;
      }
      if (url.searchParams.has('error')) {
        outgoing.end(
          'GitHub login was cancelled or denied. Return to the terminal and run the helper again.',
        );
        outgoing.once('finish', () =>
          complete(
            new Error('GitHub login was cancelled or denied. Run the helper again to retry.'),
          ),
        );
        return;
      }
      const code = url.searchParams.get('code');
      if (!code) {
        outgoing
          .writeHead(400)
          .end('No login code received. Return to the terminal; cancel with Ctrl+C and retry.');
        return;
      }
      exchanging = true;
      try {
        const response = await request(
          `${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/token?grant_type=pkce`,
          {
            method: 'POST',
            headers: { apikey: config.supabasePublishableKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
            signal: AbortSignal.any([exchangeAbort.signal, AbortSignal.timeout(15_000)]),
          },
        );
        const payload = await response.json();
        if (!response.ok || typeof payload?.access_token !== 'string' || !payload.access_token) {
          throw new Error('Unconfirmed session');
        }
        if (settled) return;
        outgoing.end(
          'GitHub sign-in finished. Return to the terminal to use your chosen agent. You may close this tab.',
        );
        // Only the short-lived access token leaves this function. No refresh or GitHub provider token is retained.
        complete(null, payload.access_token);
      } catch {
        if (settled) return;
        outgoing
          .writeHead(502)
          .end(
            'GitHub sign-in was not confirmed. Return to the terminal and run the helper again.',
          );
        outgoing.once('finish', () =>
          complete(new Error('GitHub sign-in was not confirmed. Run the helper again to retry.')),
        );
      }
    });
    const timer = setTimeout(
      () =>
        complete(
          new Error(
            `GitHub login timed out after five minutes. Use a browser on this computer and retry. Tanduna must allow the callback ${GITHUB_CALLBACK_URL}.`,
          ),
        ),
      timeoutMs,
    );
    signal?.addEventListener('abort', cancel, { once: true });
    server.once('error', (error) =>
      complete(
        new Error(
          error.code === 'EADDRINUSE'
            ? 'Local login port 43821 is already in use. Close the other helper or application and retry.'
            : 'Could not start the local GitHub login callback. Run the helper on your own computer.',
        ),
      ),
    );
    server.listen(43821, '127.0.0.1', () => {
      if (settled) return;
      log('Continue with GitHub in a browser on this same computer. Press Ctrl+C to cancel.');
      log(`If a browser does not open, open this URL on this computer:\n${authorizationUrl}`);
      Promise.resolve()
        .then(() => openBrowser(authorizationUrl))
        .catch(() => {
          if (!settled)
            log(
              'The browser could not be opened automatically. Open the URL above on this computer.',
            );
        });
    });
  });
}

export async function launchCodexWithAccessToken(
  accessToken,
  codexArgs,
  { environment = process.env, spawnProcess = spawn } = {},
) {
  const codexEnvironment = { ...environment, [TOKEN_ENV]: accessToken };
  delete codexEnvironment.TANDUNA_URL;
  const child = spawnProcess('codex', codexArgs, { stdio: 'inherit', env: codexEnvironment });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

/** Inline session configuration: the token value is supplied only in the child environment. */
export function claudeLaunchArguments(mcpUrl, clientArgs = []) {
  const config = {
    mcpServers: {
      [MCP_NAME]: {
        type: 'http',
        url: mcpUrl,
        headers: { Authorization: 'Bearer ${TANDUNA_ACCESS_TOKEN}' },
      },
    },
  };
  // The next option ends the variadic JSON list before any forwarded prompt or literal --.
  return ['--mcp-config', JSON.stringify(config), '--strict-mcp-config', ...clientArgs];
}

function claudeStartupError(error) {
  return new Error(
    error?.code === 'ENOENT'
      ? 'Claude Code was not found on PATH. Install Claude Code, then run this helper again.'
      : 'Could not start Claude Code. Check that the claude command runs, then retry.',
  );
}

export function inspectClaudeCli(runCommand = spawnSync) {
  const result = runCommand('claude', ['--help'], { encoding: 'utf8', timeout: 15_000 });
  if (result.error) throw claudeStartupError(result.error);
  if (result.status !== 0) throw claudeStartupError();
  if (
    !['--mcp-config', '--strict-mcp-config'].every((flag) => String(result.stdout).includes(flag))
  ) {
    throw new Error(
      'This Claude Code version lacks session MCP configuration. Update Claude Code, then retry.',
    );
  }
}

export async function launchClaudeWithAccessToken(
  accessToken,
  mcpUrl,
  clientArgs,
  { environment = process.env, spawnProcess = spawn } = {},
) {
  const clientEnvironment = { ...environment, [TOKEN_ENV]: accessToken };
  delete clientEnvironment.TANDUNA_URL;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnProcess('claude', claudeLaunchArguments(mcpUrl, clientArgs), {
        stdio: 'inherit',
        env: clientEnvironment,
      });
    } catch (error) {
      reject(claudeStartupError(error));
      return;
    }
    child.once('error', (error) => reject(claudeStartupError(error)));
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

async function main() {
  const options = parseLauncherArguments(process.argv.slice(2));
  if (options.help) {
    console.log(`Usage: [TANDUNA_URL=https://tanduna.com] node tanduna-mcp-codex-login.mjs [--client codex|claude] [--github] [-- CLIENT_ARGS...]

Fetches Tanduna's public MCP configuration, signs in with your chosen method,
and launches your chosen agent with a short-lived token. Node 22 is recommended.
--client codex: default; reuses a compatible named MCP entry or adds it if absent.
--client claude: launches Claude Code with Tanduna-only MCP configuration for this
session. Other MCP configurations are ignored for this session and remain unchanged.
Install your chosen CLI first. Claude mode does not require Codex.
Default: sign in with a confirmed Tanduna email and password.
--github: use the existing GitHub sign-in in your browser; no password prompt.
The browser and helper must run on the same computer. GitHub login listens only on
${GITHUB_CALLBACK_URL}, waits up to five minutes, and can be cancelled with Ctrl+C.
Tanduna must permit this callback; actual client login is not yet verified.
This identifies your Tanduna account; it does not connect a repository.
Passwords and tokens are not printed or persisted. No refresh token is retained.
When the session expires, exit your agent and run the helper again.
Examples:
  node tanduna-mcp-codex-login.mjs --client claude --github
  node tanduna-mcp-codex-login.mjs --client claude
  node tanduna-mcp-codex-login.mjs --github -- --help
For a connection check without a model request, open Claude's /mcp menu after
launch, inspect Tanduna's connection and tools, then exit without sending a prompt.`);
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

  const client = options.client ?? 'codex';
  let inspected;
  if (client === 'claude') {
    inspectClaudeCli();
  } else {
    inspected = inspectCodexMcpGet(
      spawnSync('codex', ['mcp', 'get', MCP_NAME, '--json'], { encoding: 'utf8' }),
      config.mcpUrl,
    );
    if (inspected.state === 'conflict') throw new Error(inspected.message);
  }

  let accessToken;
  if (options.github) {
    const cancellation = new AbortController();
    const cancel = () => cancellation.abort();
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    try {
      accessToken = await loginWithGitHub(config, { signal: cancellation.signal });
    } finally {
      process.off('SIGINT', cancel);
      process.off('SIGTERM', cancel);
    }
  } else {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    const email = (await terminal.question('Tanduna email: ')).trim().toLowerCase();
    terminal.close();
    if (!email) throw new Error('Email is required');
    const password = await hiddenQuestion('Tanduna password: ');
    if (!password) throw new Error('Password is required');

    accessToken = await loginWithPassword(config, email, password);
  }

  if (inspected?.state === 'absent') {
    const added = spawnSync('codex', codexAddArguments(config.mcpUrl), { stdio: 'inherit' });
    if (added.error) throw added.error;
    if (added.status !== 0) throw new Error('Codex could not add the Tanduna MCP configuration');
  }

  const result =
    client === 'claude'
      ? await launchClaudeWithAccessToken(accessToken, config.mcpUrl, options.codexArgs)
      : await launchCodexWithAccessToken(accessToken, options.codexArgs);
  if (result.signal) process.kill(process.pid, result.signal);
  else process.exitCode = result.code ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Tanduna login failed');
    process.exitCode = 1;
  }
}
