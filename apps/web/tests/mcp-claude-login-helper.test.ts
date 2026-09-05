import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  claudeLaunchArguments,
  inspectClaudeCli,
  launchClaudeWithAccessToken,
  parseLauncherArguments,
} from '../public/downloads/tanduna-mcp-codex-login.mjs';

const mcpUrl = 'https://tanduna.com/api/mcp';

describe('ordinary Claude MCP login helper', () => {
  it('selects either client with both login methods and preserves the Codex default shape', () => {
    expect(parseLauncherArguments([])).toEqual({ github: false, help: false, codexArgs: [] });
    expect(parseLauncherArguments(['--client', 'codex', '--github'])).toEqual({
      client: 'codex', github: true, help: false, codexArgs: [],
    });
    expect(parseLauncherArguments(['--client', 'claude'])).toEqual({
      client: 'claude', github: false, help: false, codexArgs: [],
    });
    expect(parseLauncherArguments(['--github', '--client', 'claude', '--', '--help'])).toEqual({
      client: 'claude', github: true, help: false, codexArgs: ['--help'],
    });
    expect(parseLauncherArguments(['--help', '--client', 'claude']).help).toBe(true);
    expect(parseLauncherArguments(['--', '--client', 'claude'])).toEqual({
      github: false, help: false, codexArgs: ['--client', 'claude'],
    });
  });

  it('rejects missing, unsupported or conflicting client selections before login', () => {
    for (const args of [['--client'], ['--client', '--github'], ['--client', 'other']]) {
      expect(() => parseLauncherArguments(args)).toThrow('--client requires codex or claude');
    }
    expect(() => parseLauncherArguments(['--client', 'codex', '--client', 'claude'])).toThrow('Choose only one');
    expect(() => parseLauncherArguments(['--unknown'])).toThrow('Unknown helper option');
  });

  it('uses inline HTTP configuration and literal token interpolation without swallowing a prompt', () => {
    const args = claudeLaunchArguments(mcpUrl, ['--model', 'fixture', 'A user supplied prompt']);
    expect(args[0]).toBe('--mcp-config');
    expect(args.slice(2)).toEqual([
      '--strict-mcp-config', '--model', 'fixture', 'A user supplied prompt',
    ]);
    expect(JSON.parse(args[1]!)).toEqual({
      mcpServers: { tanduna: {
        type: 'http', url: mcpUrl,
        headers: { Authorization: 'Bearer ${TANDUNA_ACCESS_TOKEN}' },
      } },
    });
  });

  it('keeps session configuration before a forwarded literal option separator', () => {
    const options = parseLauncherArguments(['--client', 'claude', '--', '--', '-literal prompt']);
    const args = claudeLaunchArguments(mcpUrl, options.codexArgs);
    expect(args[0]).toBe('--mcp-config');
    expect(JSON.parse(args[1]!).mcpServers.tanduna.url).toBe(mcpUrl);
    expect(args.slice(2)).toEqual(['--strict-mcp-config', '--', '-literal prompt']);
    expect(claudeLaunchArguments(mcpUrl, ['Plain positional prompt']).slice(2)).toEqual([
      '--strict-mcp-config', 'Plain positional prompt',
    ]);
  });

  it('checks supported Claude flags using only the non-model help command', () => {
    const run = vi.fn().mockReturnValue({ status: 0, stdout: '--mcp-config --strict-mcp-config' });
    inspectClaudeCli(run);
    expect(run).toHaveBeenCalledExactlyOnceWith('claude', ['--help'], {
      encoding: 'utf8', timeout: 15_000,
    });
    expect(() => inspectClaudeCli(() => ({ status: 0, stdout: '--help' }))).toThrow('Update Claude Code');
    expect(() => inspectClaudeCli(() => ({ status: 1, stdout: '' }))).toThrow('Could not start Claude Code');
    expect(() => inspectClaudeCli(() => ({ error: { code: 'ENOENT' } }))).toThrow('not found on PATH');
  });

  it('launches Claude with its own token environment, no config command, and returns its exit code', async () => {
    const child = new EventEmitter();
    const spawnProcess = vi.fn().mockReturnValue(child);
    const environment = { PATH: '/fixture/bin', TANDUNA_URL: 'https://fixture.test', KEEP: 'yes' };
    const result = launchClaudeWithAccessToken('fixture-access', mcpUrl, [], { spawnProcess, environment });
    expect(spawnProcess).toHaveBeenCalledExactlyOnceWith('claude', claudeLaunchArguments(mcpUrl), {
      stdio: 'inherit', env: { PATH: '/fixture/bin', KEEP: 'yes', TANDUNA_ACCESS_TOKEN: 'fixture-access' },
    });
    expect(JSON.stringify(spawnProcess.mock.calls[0]?.slice(0, 2))).not.toContain('fixture-access');
    expect(environment).toEqual({ PATH: '/fixture/bin', TANDUNA_URL: 'https://fixture.test', KEEP: 'yes' });
    child.emit('exit', 17, null);
    await expect(result).resolves.toEqual({ code: 17, signal: null });
  });

  it('retains termination signals from the selected client', async () => {
    const child = new EventEmitter();
    const result = launchClaudeWithAccessToken('fixture', mcpUrl, [], {
      spawnProcess: () => child, environment: {},
    });
    child.emit('exit', null, 'SIGINT');
    await expect(result).resolves.toEqual({ code: null, signal: 'SIGINT' });
  });

  it('reports both asynchronous and synchronous startup failure without printing spawn details', async () => {
    const child = new EventEmitter();
    const result = launchClaudeWithAccessToken('fixture-secret', mcpUrl, [], {
      spawnProcess: () => child, environment: {},
    });
    const rejected = expect(result).rejects.toThrow('not found on PATH');
    child.emit('error', Object.assign(new Error('fixture-secret'), { code: 'ENOENT' }));
    await rejected;
    await expect(launchClaudeWithAccessToken('fixture-secret', mcpUrl, [], {
      spawnProcess: () => { throw new Error('fixture-secret'); }, environment: {},
    })).rejects.toThrow('Could not start Claude Code. Check that the claude command runs, then retry.');
  });
});
