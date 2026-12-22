// Starts a built package the way a user does, and checks that it works. With the Node.js of the package itself:
//   dist/ai-coach-linux/runtime/node/node tools/portable/test.mjs dist/ai-coach-linux
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2]), windows = process.platform === 'win32';
const file = join(root, windows ? 'Start AI Coach.cmd' : 'start.sh');
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const check = (name, ok) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}`); if (!ok) process.exitCode = 1; };

async function withApp(port, data, args, work) {
  const line = ['--no-browser', '--port', port, '--data', data, ...args];
  const child = windows ? spawn(`"${file}" ${line.map((a) => `"${a}"`).join(' ')}`, { shell: true }) : spawn(file, line.map(String));
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { output += d; });
  const ended = new Promise((ok) => { child.once('exit', ok); });
  for (let i = 0; i < 240 && !output.includes('is running on') && child.exitCode == null; i++) await sleep(500);
  const get = async (path) => { const r = await fetch(`http://localhost:${port}/${path}`); return r.headers.get('content-type')?.includes('json') ? r.json() : r.text(); };
  try { check('starts', output.includes('is running on')); await work(get); }
  catch (e) { check(e.message, false); }
  if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']); else child.kill();
  await ended;
  await sleep(1500);
  check('is gone after stopping', await fetch(`http://localhost:${port}/api/health`).then(() => false, () => true));
  if (process.exitCode) console.log(output);
}

const work = mkdtempSync(join(tmpdir(), 'ai coach ')), demo = join(work, 'demo');
console.log('Demo');
await withApp(3921, demo, ['--demo'], async (get) => {
  check('page', (await get('')).includes('<div id="root">'));
  check('data', (await get('api/data/home')).next.length > 0);
});
console.log('Again, on the same data');
await withApp(3921, demo, ['--demo'], async (get) => check('data is still there', (await get('api/data/home')).next.length > 0));
console.log('With the crawlers');
await withApp(3922, join(work, 'real'), [], async (get) => {
  const all = ['garmin', 'trainingpeaks', 'withings'];
  let online = [];
  for (let i = 0; i < 60 && online.length < all.length; i++) {
    await sleep(500);
    online = (await get('api/crawlers')).filter((c) => c.online).map((c) => c.source).sort();
  }
  check('Garmin, Withings and TrainingPeaks crawlers run', all.every((source) => online.includes(source)));
});
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
