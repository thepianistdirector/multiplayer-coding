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
    const headerSources = [
      value?.http_headers,
      value?.env_http_headers,
      value?.transport?.http_headers,
      value?.transport?.env_http_headers,
    ];
    const overridesAuthorization = headerSources.some(
      (headers) =>
        headers && Object.keys(headers).some((key) => key.toLowerCase() === 'authorization'),
    );
    const usesHeaderHelper = value?.http_headers_helper || value?.transport?.http_headers_helper;
    if (
      canonicalUrl(existingUrl) !== canonicalUrl(expectedMcpUrl) ||
      tokenEnv !== TOKEN_ENV ||
      enabled === false ||
      overridesAuthorization ||
      usesHeaderHelper
    ) {
      return {
        state: 'conflict',
        message: `Codex already has an incompatible '${MCP_NAME}' MCP configuration; remove or rename it manually before using this launcher.`,
      };
    }
    const restricted =
      value?.enabled_tools != null ||
      (Array.isArray(value?.disabled_tools) && value.disabled_tools.length > 0);
    return {
      state: 'ready',
      ...(restricted
        ? {
            warning:
              'Your Codex configuration restricts Tanduna tools. Those restrictions stay in place; the endpoint check does not prove every tool is enabled in Codex.',
          }
        : {}),
    };
  }

  const stderr = String(result.stderr ?? '');
  if (/not found|no mcp server named|does not exist|unknown mcp server/i.test(stderr)) {
    return { state: 'absent' };
  }
  throw new Error('Could not inspect the existing Codex MCP configuration');
}

export function exactPublicConfig(value, expectedOrigin) {
  if (!value || typeof value !== 'object')
    throw new Error('Tanduna returned invalid public MCP configuration');
  const keys = ['origin', 'mcpUrl', 'supabaseUrl', 'supabasePublishableKey'];
  if (
    Object.keys(value).some((key) => !keys.includes(key)) ||
    keys.some((key) => typeof value[key] !== 'string' || value[key].length === 0)
  ) {
    throw new Error('Tanduna returned invalid public MCP configuration');
  }
  const origin = trustedOrigin(value.origin);
  const mcpUrl = new URL(value.mcpUrl);
  const supabaseUrl = new URL(value.supabaseUrl);
  trustedOrigin(value.supabaseUrl);
  if (
    (expectedOrigin && origin !== trustedOrigin(expectedOrigin)) ||
    mcpUrl.origin !== origin ||
    mcpUrl.pathname !== '/api/mcp' ||
    mcpUrl.username ||
    mcpUrl.password ||
    mcpUrl.search ||
    mcpUrl.hash ||
    supabaseUrl.pathname !== '/' ||
    supabaseUrl.search ||
    supabaseUrl.hash
  ) {
    throw new Error('Tanduna returned an inconsistent MCP endpoint');
  }
  return value;
}

/** Credentials are sent only to explicit HTTPS origins or this computer's loopback. */
export function trustedOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Use a valid Tanduna HTTPS URL.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
  ) {
    throw new Error(
      'Use a Tanduna HTTPS origin without credentials, path, query or fragment. HTTP is allowed only on loopback for local development.',
    );
  }
  return url.origin;
}

export async function fetchPublicConfig(origin, request = fetch) {
  const expected = trustedOrigin(origin);
  let response;
  try {
    response = await request(new URL('/api/mcp/config', expected), {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error(
      'Could not reach Tanduna. Check your connection and TANDUNA_URL, then retry. Redirects are not accepted; use the canonical Tanduna URL.',
    );
  }
  if (!response.ok)
    throw new Error(
      `Tanduna MCP login is unavailable (HTTP ${response.status}). Try again after the service recovers.`,
    );
  let value;
  try {
    value = await response.json();
  } catch {
    throw new Error('Tanduna returned unreadable MCP configuration. Retry later.');
  }
  return exactPublicConfig(value, expected);
}

export function passwordLoginFailure(status, code) {
  if (code === 'email_not_confirmed')
    return 'Confirm your Tanduna email using the link in your inbox, then run this helper again. You can request another link on the Tanduna sign-in page.';
  if (code === 'invalid_credentials')
    return 'The email or password was not accepted. Try again, reset your password on Tanduna, or use --github if that is how you registered.';
  if (status === 429 || code === 'over_request_rate_limit')
    return 'Too many sign-in attempts. Wait a few minutes before trying again.';
  return 'Supabase login failed. Sign in on Tanduna to check your account, then run this helper again.';
}

/** Read-only real endpoint probe. A successful login alone is not an MCP connection. */
export async function verifyMcpConnection(config, accessToken, request = fetch) {
  const version = '2025-11-25';
  let sequence = 0;
  async function rpc(method, params, notification = false) {
    const id = ++sequence;
    let response;
    try {
      response = await request(config.mcpUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': version,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          ...(notification ? {} : { id }),
          method,
          ...(params === undefined ? {} : { params }),
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error(
        'MCP connection could not be checked. Check your network and try again; the agent was not launched.',
      );
    }
    if (response.status === 401)
      throw new Error(
        'Tanduna did not accept this session. Finish registration and email confirmation on Tanduna, then run the helper again.',
      );
    if (response.status === 409)
      throw new Error(
        'This Tanduna account needs attention. Sign in on the Tanduna website to resolve the account link, then rerun the helper.',
      );
    if (response.status === 403)
      throw new Error(
        'Tanduna refused the MCP connection. Check the configured Tanduna address and your account access.',
      );
    if (!response.ok)
      throw new Error(
        `MCP connection check failed (HTTP ${response.status}). Retry after the service recovers.`,
      );
    if (notification) {
      if (response.status !== 202)
        throw new Error(
          'Tanduna did not acknowledge MCP initialization. Update this helper and retry.',
        );
      return;
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error(
        'MCP returned an unreadable response. Download the current helper and retry.',
      );
    }
    if (
      payload?.jsonrpc !== '2.0' ||
      payload.id !== id ||
      payload.error ||
      !payload.result ||
      typeof payload.result !== 'object'
    )
      throw new Error(
        'MCP returned an invalid connection-check result. Download the current helper and retry.',
      );
    return payload.result;
  }
  const initialized = await rpc('initialize', {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: 'tanduna-login-check', version: '1.0.0' },
  });
  if (
    initialized.protocolVersion !== version ||
    initialized.serverInfo?.name !== 'tanduna' ||
    !initialized.capabilities?.tools
  )
    throw new Error(
      'This endpoint did not confirm the expected Tanduna MCP protocol. Download the current helper and check TANDUNA_URL.',
    );
  await rpc('notifications/initialized', undefined, true);
  const catalogue = await rpc('tools/list', {});
  if (
    !Array.isArray(catalogue.tools) ||
    !catalogue.tools.length ||
    catalogue.nextCursor ||
    catalogue.tools.some((tool) => typeof tool?.name !== 'string' || !tool.inputSchema) ||
    new Set(catalogue.tools.map((tool) => tool.name)).size !== catalogue.tools.length ||
    !catalogue.tools.some(
      (tool) => tool.name === 'tanduna.projects.search' && tool.annotations?.readOnlyHint === true,
    )
  )
    throw new Error(
      'Tanduna tool discovery was not confirmed. Download the current helper and retry.',
    );
  const read = await rpc('tools/call', {
    name: 'tanduna.projects.search',
    arguments: { query: '' },
  });
  if (read.isError || !Array.isArray(read.structuredContent?.projects))
    throw new Error(
      'Tanduna authenticated, but its project read failed. Check your account on Tanduna and retry.',
    );
  return { toolCount: catalogue.tools.length };
}

export function inspectCodexCli(expectedMcpUrl, runCommand = spawnSync) {
  const help = runCommand('codex', ['mcp', 'add', '--help'], { encoding: 'utf8', timeout: 15_000 });
  if (help.error?.code === 'ENOENT')
    throw new Error('Codex was not found on PATH. Install Codex, then run this helper again.');
  if (help.error || help.status !== 0)
    throw new Error('Could not start Codex. Check that codex runs in this terminal, then retry.');
  if (!String(help.stdout).includes('--bearer-token-env-var'))
    throw new Error(
      'Update Codex: this version does not support the required MCP bearer environment setting.',
    );
  const result = runCommand('codex', ['mcp', 'get', MCP_NAME, '--json'], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (result.error)
    throw new Error(
      'Could not inspect Codex MCP configuration. Check that codex mcp get tanduna --json finishes, then retry.',
    );
  return inspectCodexMcpGet(result, expectedMcpUrl);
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
  let response;
  try {
    response = await request(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: config.supabasePublishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error(
      'Could not reach the sign-in service. Check your connection and retry; your password was not saved.',
    );
  }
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
    throw new Error(passwordLoginFailure(response.status, payload?.error_code));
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
  let check = false;
  for (let index = 0; index < options.length; index += 1) {
    const option = options[index];
    if (option === '--github') github = true;
    else if (option === '--help') help = true;
    else if (option === '--check') check = true;
    else if (option === '--client') {
      const selected = options[++index];
      if (selected !== 'codex' && selected !== 'claude') {
        throw new Error('--client requires codex or claude.');
      }
      if (client && client !== selected) throw new Error('Choose only one --client.');
      client = selected;
    } else {
      throw new Error(
        'Unknown helper option. Use --client codex|claude, --github, --check, --help, or -- before client arguments.',
      );
    }
  }
  return {
    github,
    help,
    ...(client ? { client } : {}),
    ...(check ? { check: true } : {}),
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
            redirect: 'error',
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
    console.log(`Usage: [TANDUNA_URL=https://tanduna.com] node tanduna-mcp-codex-login.mjs [--client codex|claude] [--github] [--check] [-- CLIENT_ARGS...]

Fetches Tanduna's public MCP configuration, signs in with your chosen method,
and launches your chosen agent with a short-lived token. Node 22 is recommended.
--client codex: default; reuses a compatible named MCP entry or adds it if absent.
--client claude: launches Claude Code with Tanduna-only MCP configuration for this
session. Other MCP configurations are ignored for this session and remain unchanged.
Install your chosen CLI first. Claude mode does not require Codex.
--check: sign in and verify MCP tools plus a read; exit without launching an agent,
changing client configuration or making a model request. No client installation is required.
Every normal launch also verifies this connection before starting your agent.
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

  const tandunaUrl = trustedOrigin(process.env.TANDUNA_URL ?? 'https://tanduna.com');
  const client = options.client ?? 'codex';
  // Inspect local prerequisites before asking for a password or opening consent.
  let inspected;
  if (!options.check) {
    if (client === 'claude') inspectClaudeCli();
    else {
      inspected = inspectCodexCli(new URL('/api/mcp', tandunaUrl).toString());
      if (inspected.state === 'conflict') throw new Error(inspected.message);
      if (inspected.warning) console.log(inspected.warning);
    }
  }
  const config = await fetchPublicConfig(tandunaUrl);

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

  console.log('Checking your Tanduna session, available tools and a read-only project request...');
  const connection = await verifyMcpConnection(config, accessToken);
  console.log(
    `Tanduna connection verified: ${connection.toolCount} tools available; authenticated project read succeeded.`,
  );
  if (options.check) {
    console.log(
      'Check complete. No agent was launched and no client configuration was changed. Run without --check to open your agent.',
    );
    return;
  }
  console.log(
    `Opening ${client === 'claude' ? 'Claude Code' : 'Codex'}. Keep this agent session open; if the Tanduna session expires, exit and rerun this helper.`,
  );

  // Browser sign-in may take minutes; do not reuse the earlier absence decision.
  if (client === 'codex') {
    inspected = inspectCodexCli(config.mcpUrl);
    if (inspected.state === 'conflict') throw new Error(inspected.message);
    if (inspected.warning) console.log(inspected.warning);
  }
  if (inspected?.state === 'absent') {
    const added = spawnSync('codex', codexAddArguments(config.mcpUrl), {
      stdio: 'inherit',
      timeout: 15_000,
    });
    if (added.error)
      throw new Error(
        'Codex could not save its MCP configuration. Check local configuration access and retry.',
      );
    if (added.status !== 0) throw new Error('Codex could not add the Tanduna MCP configuration');
  }

  if (client === 'codex') {
    const confirmed = inspectCodexCli(config.mcpUrl);
    if (confirmed.state !== 'ready')
      throw new Error(
        'Codex MCP configuration changed or was not saved. Inspect codex mcp get tanduna --json before retrying.',
      );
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
