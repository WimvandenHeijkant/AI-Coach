// AI Coach without Docker: the app, its database and the crawlers, started from one folder. For this computer only.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..'), WINDOWS = process.platform === 'win32';
const has = (name) => process.argv.includes(name), valueOf = (name) => (has(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const demo = has('--demo'), port = Number(valueOf('--port') ?? (demo ? 3010 : 3001)), address = `http://localhost:${port}`;
const home = WINDOWS ? process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
  : process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share');
const data = resolve(valueOf('--data') ?? process.env.AI_COACH_DATA ?? join(home, demo ? 'AI Coach demo' : 'AI Coach'));
const python = WINDOWS ? join(ROOT, 'runtime', 'python', 'python.exe') : join(ROOT, 'runtime', 'python', 'bin', 'python3');

const say = (text) => console.log(text);
const fail = (text) => { console.error(`\n${text}`); process.exit(1); };
const openBrowser = () => {
  if (has('--no-browser')) return;
  const [command, ...args] = WINDOWS ? ['cmd', '/c', 'start', '', address] : process.platform === 'darwin' ? ['open', address] : ['xdg-open', address];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};

if (!Number.isInteger(port) || port < 1 || port > 65535) fail('--port must be a number up to 65535.');
mkdirSync(data, { recursive: true, mode: 0o700 });

// Two programs on one database would ruin it, so the first one leaves its number here.
const lock = join(data, 'running.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
if (existsSync(lock)) {
  const [pid, where] = readFileSync(lock, 'utf8').split(' ');
  const answers = await fetch(`${where}/api/health`).then((r) => r.ok, () => false);
  if (answers) { say(`AI Coach is already running on ${where}`); process.exit(0); }
  if (Number(pid) !== process.pid && alive(Number(pid))) fail(`AI Coach seems to be starting or stopping already (process ${pid}).\nIf that is not so, delete ${lock} and try again.`);
  rmSync(lock, { force: true });
}
try { const f = openSync(lock, 'wx'); writeSync(f, `${process.pid} ${address}`); closeSync(f); } catch { fail('AI Coach was started twice at the same moment. Try again.'); }
process.on('exit', () => rmSync(lock, { force: true }));

// Settings of the app, before it is loaded. Sign-in is off: only this computer can reach it.
const zone = process.env.TZ, key = randomBytes(32).toString('hex'), folder = (...path) => { const p = join(data, ...path); mkdirSync(p, { recursive: true, mode: 0o700 }); return p; };
for (const name of ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_REQUIRED_GROUP', 'MCP_OIDC_ISSUER', 'MCP_OIDC_CLIENT_ID', 'DATABASE_URL']) delete process.env[name];
Object.assign(process.env, { AUTH_ENABLED: 'false', PUBLIC_BASE_URL: `${address}/`, CRAWLER_API_KEY: key, FILES_DIR: folder('files'), SECRETS_DIR: folder('secrets'),
  UI_DIR: join(ROOT, 'app', 'api', 'public'), TZ: zone || Intl.DateTimeFormat().resolvedOptions().timeZone });

const { useDatabase, closePool } = await import('../api/src/db/connection.js');
const { createApp } = await import('../api/src/app.js');
const app = createApp();
// Another website could point its own name at this computer; it would then ask for that name.
const ours = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
let ready = false;
const refuse = (res, status, text) => { res.writeHead(status, { 'Content-Type': 'text/plain', 'Retry-After': '3' }); res.end(text); };
const server = http.createServer((req, res) => {
  if (!ours.has(req.headers.host)) refuse(res, 403, 'Open AI Coach at localhost.');
  else if (!ready) refuse(res, 503, 'AI Coach is still starting. Try again in a moment.');
  else app(req, res);
});
await new Promise((ok) => {
  server.once('error', (e) => fail(e.code === 'EADDRINUSE' ? `Port ${port} is in use by another program. Start with another one: --port 3005` : e.message));
  server.once('listening', ok);
  server.listen(port, '127.0.0.1');
});

say('Starting AI Coach. The first time takes a little longer.');
const { openDatabase } = await import('./database.js');
useDatabase(await openDatabase(folder('database')));
const { runMigrations } = await import('../api/src/db/migrate.js');
await runMigrations();
await (await import('../api/src/labTests.js')).resetReading();
ready = true;

// ── the Python side ───────────────────────────────────────────────────────
const children = new Set();
let stopping = false;
function run(args, extra = {}) {
  // Windows itself does not know names such as Europe/Amsterdam, and would get the time wrong
  const { TZ: _zone, ...env } = process.env;
  const child = spawn(python, ['-X', 'utf8', '-B', '-u', ...args], { cwd: data, windowsHide: true, stdio: ['pipe', 'inherit', 'inherit'],
    env: { ...env, ...(WINDOWS ? {} : { TZ: process.env.TZ }), WEB_API_URL: `http://127.0.0.1:${port}/api`, ...extra } });
  children.add(child);
  const done = new Promise((ok) => { child.once('error', (e) => { console.error(`Python does not start: ${e.message}`); ok(1); }); child.once('exit', ok); });
  done.then(() => children.delete(child));
  return done;
}
async function crawler(source) {
  while (!stopping) {
    await run([join(ROOT, 'tools', 'portable', 'crawler.py'), source], { TOKEN_DIR: folder('tokens', source) });
    if (!stopping) await new Promise((ok) => { setTimeout(ok, 10_000).unref(); });
  }
}

async function stop() {
  if (stopping) return;
  stopping = true;
  say('\nStopping…');
  for (const child of children) child.kill();
  server.close();
  server.closeAllConnections();
  await closePool().catch((e) => console.error(e.message));
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, stop);

const { queryOne } = await import('../api/src/db/connection.js');
if (demo && !await queryOne('SELECT 1 FROM "RawRecords" LIMIT 1')) await run([join(ROOT, 'tools', 'demo', 'load.py')], { DEMO_URL: `http://127.0.0.1:${port}` });
if (!demo) { crawler('garmin'); crawler('withings'); crawler('trainingpeaks'); }

say(`\nAI Coach is running on ${address}\nYour data is in ${data}\nClose this window, or press Ctrl+C, to stop.\n`);
openBrowser();
