import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A real terminal is necessary here: pipes and mocked readline never echo a password.
const terminalProbe = String.raw`
import json, os, pty, select, subprocess, sys, termios, time
node, helper, mode = sys.argv[1:]
program = '''
import { pathToFileURL } from 'node:url';
const helperUrl = pathToFileURL(process.argv[1]);
process.argv[1] = 'password-probe';
const { hiddenQuestion } = await import(helperUrl.href);
const originalWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (value, ...rest) => {
  if (value === 'Password: ' && !process.stdin.isRaw) throw new Error('PROMPT_WITH_ECHO');
  return originalWrite(value, ...rest);
};
try {
  const answer = await hiddenQuestion('Password: ');
  console.log(answer === 'synthetic-pässword' ? 'ANSWER_OK' : 'ANSWER_WRONG');
} catch (error) {
  console.log(error.message === 'Login cancelled' ? 'CANCELLED' : error.message);
}
console.log(process.stdin.isRaw ? 'RAW_LEFT_ON' : 'RAW_RESTORED');
'''
master, slave = pty.openpty()
proc = subprocess.Popen([node, '--input-type=module', '-e', program, helper], stdin=slave, stdout=slave, stderr=slave)
output = b''
sent = False
echo_at_prompt = None
deadline = time.monotonic() + 5
while time.monotonic() < deadline:
    ready, _, _ = select.select([master], [], [], 0.05)
    if ready:
        try: output += os.read(master, 65536)
        except OSError: break
    if b'Password: ' in output and not sent:
        echo_at_prompt = bool(termios.tcgetattr(slave)[3] & termios.ECHO)
        value = {'paste': 'synthetic-pässword\n', 'backspace': 'synthetic-pässworX\x7fd\n', 'interrupt': '\x03', 'eof': '\x04'}[mode]
        os.write(master, value.encode())
        sent = True
    if proc.poll() is not None:
        while select.select([master], [], [], 0)[0]:
            try: output += os.read(master, 65536)
            except OSError: break
        break
if proc.poll() is None: proc.kill()
proc.wait()
restored = bool(termios.tcgetattr(slave)[3] & termios.ECHO)
os.close(master)
os.close(slave)
print(json.dumps({'exit': proc.returncode, 'output': output.decode(errors='replace'), 'echoAtPrompt': echo_at_prompt, 'echoRestored': restored}))
`;

describe.skipIf(process.platform === 'win32')('MCP password input on a real terminal', () => {
  it.each(['paste', 'backspace', 'interrupt', 'eof'])('hides %s input and restores terminal echo', (mode) => {
    const helper = fileURLToPath(new URL('../public/downloads/tanduna-mcp-codex-login.mjs', import.meta.url));
    const result = spawnSync('python3', ['-c', terminalProbe, process.execPath, helper, mode], { encoding: 'utf8', timeout: 10_000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    const observed = JSON.parse(result.stdout);
    expect(observed.exit, observed.output).toBe(0);
    expect(observed.echoAtPrompt, observed.output).toBe(false);
    expect(observed.echoRestored).toBe(true);
    expect(observed.output).not.toContain('synthetic-');
    expect(observed.output).toContain(mode === 'paste' || mode === 'backspace' ? 'ANSWER_OK' : 'CANCELLED');
    expect(observed.output).toContain('RAW_RESTORED');
    expect(observed.output).not.toContain('PROMPT_WITH_ECHO');
  });
});
