"""Run the real launcher main in a PTY against synthetic local auth and CLI boundaries."""
import json, os, pathlib, pty, select, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
node, helper, mode = sys.argv[1:]
secret = 'synthetic-password-DO-NOT-ECHO'
requests = []
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def send(self, status, data=None):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        if data is not None: self.wfile.write(json.dumps(data).encode())
    def do_GET(self):
        if self.path != '/api/mcp/config': self.send(404); return
        self.send(200, {'origin': origin, 'mcpUrl': origin + '/api/mcp', 'supabaseUrl': origin, 'supabasePublishableKey': 'sb_publishable_fixture'})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path.startswith('/auth/v1/token'):
            requests.append('login')
            if body != {'email': 'fixture@quality.invalid', 'password': secret}: self.send(400); return
            if mode == 'bad-password': self.send(400, {'error_code': 'invalid_credentials'}); return
            if mode == 'race': state.write_text('conflict')
            self.send(200, {'access_token': 'synthetic-access', 'refresh_token': 'discarded-refresh'}); return
        method = body.get('method'); requests.append(method)
        if self.headers.get('Authorization') != 'Bearer synthetic-access': self.send(401); return
        if mode == 'unauthorized': self.send(401); return
        if mode == 'outage': self.send(503); return
        if method == 'initialize': result = {'protocolVersion': '2025-11-25', 'serverInfo': {'name': 'tanduna'}, 'capabilities': {'tools': {}}}
        elif method == 'notifications/initialized': self.send(202); return
        elif method == 'tools/list': result = {'tools': [{'name': 'tanduna.projects.search', 'inputSchema': {}, 'annotations': {'readOnlyHint': True}}]}
        elif method == 'tools/call': result = {'isError': mode == 'failed-read', 'structuredContent': {'projects': []}}
        else: self.send(400); return
        self.send(200, {'jsonrpc': '2.0', 'id': body['id'], 'result': result})
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
origin = 'http://127.0.0.1:' + str(server.server_port)
threading.Thread(target=server.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory(prefix='tanduna-login-pty-') as folder:
    root = pathlib.Path(folder); cli_log = root/'cli.jsonl'; state = root/'configured'
    program = r'''
const fs = require('fs');
const args = process.argv.slice(2), env = process.env;
fs.appendFileSync(env.FIXTURE_LOG, JSON.stringify({args, hasToken: env.TANDUNA_ACCESS_TOKEN === 'synthetic-access'}) + '\n');
if(env.FIXTURE_MODE === 'missing-cli') process.exit(127);
if(args.includes('--help')) { console.log('--bearer-token-env-var --mcp-config --strict-mcp-config'); process.exit(0); }
if(args[0] === 'mcp' && args[1] === 'get') {
 if(env.FIXTURE_MODE === 'conflict' || (env.FIXTURE_MODE === 'race' && fs.existsSync(env.FIXTURE_STATE))) { console.log(JSON.stringify({url: 'https://wrong.test/api/mcp', bearer_token_env_var: 'TANDUNA_ACCESS_TOKEN'})); process.exit(0); }
 if(fs.existsSync(env.FIXTURE_STATE)) { console.log(JSON.stringify({url: env.TANDUNA_URL + '/api/mcp', bearer_token_env_var: 'TANDUNA_ACCESS_TOKEN'})); process.exit(0); }
 console.error('No MCP server named tanduna found'); process.exit(1);
}
if(args[0] === 'mcp' && args[1] === 'add') { fs.writeFileSync(env.FIXTURE_STATE, 'yes'); process.exit(0); }
if(env.TANDUNA_ACCESS_TOKEN !== 'synthetic-access') process.exit(23);
console.log('SYNTHETIC_CLIENT_STARTED');
'''
    for client in ['codex', 'claude']:
        file = root/client; file.write_text('#!' + node + '\n' + program); file.chmod(0o700)
    env = dict(os.environ, PATH=folder + os.pathsep + os.environ.get('PATH', ''), TANDUNA_URL=origin, FIXTURE_LOG=str(cli_log), FIXTURE_STATE=str(state), FIXTURE_MODE=mode)
    env.pop('TANDUNA_ACCESS_TOKEN', None)
    args = [node, helper]
    if mode == 'check': args += ['--check']
    elif mode == 'claude': args += ['--client', 'claude']
    master, slave = pty.openpty()
    proc = subprocess.Popen(args, stdin=slave, stdout=slave, stderr=slave, env=env, cwd=folder)
    output = b''; email_sent = False; password_sent = False
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if select.select([master], [], [], .02)[0]:
            try: output += os.read(master, 65536)
            except OSError: break
        if b'Tanduna email: ' in output and not email_sent:
            os.write(master, b'fixture@quality.invalid\n'); email_sent = True
        if b'Tanduna password: ' in output and not password_sent:
            os.write(master, (secret + '\n').encode()); password_sent = True
        if proc.poll() is not None:
            while select.select([master], [], [], 0)[0]:
                try: output += os.read(master, 65536)
                except OSError: break
            break
    timed_out = proc.poll() is None
    if timed_out: proc.kill()
    proc.wait(); os.close(master); os.close(slave)
    calls = [json.loads(line) for line in cli_log.read_text().splitlines()] if cli_log.exists() else []
    print(json.dumps({'exit': proc.returncode, 'timedOut': timed_out, 'output': output.decode(errors='replace'), 'calls': calls, 'configured': state.exists(), 'stateData': state.read_text() if state.exists() else None, 'requests': requests, 'emailPrompt': email_sent, 'passwordPrompt': password_sent}))
server.shutdown(); server.server_close()
