import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
const helper = fileURLToPath(new URL('../public/downloads/tanduna-mcp-codex-login.mjs', import.meta.url));
const probe = fileURLToPath(new URL('./fixtures/mcp-login-pty.py', import.meta.url));
type Result = { exit: number; timedOut: boolean; output: string; calls: Array<{ args: string[]; hasToken: boolean }>; configured: boolean; stateData: string | null; requests: string[]; emailPrompt: boolean; passwordPrompt: boolean };
describe('real launcher main through a terminal', () => {
 it.each(['check', 'codex', 'claude', 'unauthorized', 'outage', 'failed-read', 'bad-password', 'missing-cli', 'conflict', 'race'])('%s preserves credential and launch boundaries', mode => {
   const child = spawnSync('python3', [probe, process.execPath, helper, mode], { encoding: 'utf8', timeout: 15000 });
   expect(child.error).toBeUndefined(); expect(child.status, child.stderr).toBe(0);
   const result: Result = JSON.parse(child.stdout);
   expect(result.timedOut).toBe(false);
   expect(result.output).not.toMatch(/synthetic-password-DO-NOT-ECHO|synthetic-access|discarded-refresh/);
   const successful = ['check', 'codex', 'claude'].includes(mode);
   expect(result.exit).toBe(successful ? 0 : 1);
   if (['missing-cli', 'conflict'].includes(mode)) {
     expect(result.emailPrompt).toBe(false); expect(result.passwordPrompt).toBe(false); expect(result.requests).toEqual([]);
   }
   if (successful) expect(result.requests).toEqual(['login', 'initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
   if (mode === 'check') { expect(result.calls).toEqual([]); expect(result.configured).toBe(false); expect(result.output).toContain('No agent was launched'); }
   if (mode === 'codex' || mode === 'claude') {
     expect(result.output).toContain('SYNTHETIC_CLIENT_STARTED');
     expect(result.calls.filter(call => call.hasToken)).toHaveLength(1);
     expect(result.configured).toBe(mode === 'codex');
     expect(result.output.indexOf('connection verified')).toBeLessThan(result.output.indexOf('SYNTHETIC_CLIENT_STARTED'));
   }
   if (!successful) { expect(result.output).not.toContain('SYNTHETIC_CLIENT_STARTED'); expect(result.configured).toBe(mode === 'race'); if (mode === 'race') expect(result.stateData).toBe('conflict'); expect(result.calls.some(call => call.hasToken)).toBe(false); }
 }, 20000);
});
