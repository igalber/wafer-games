import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/* Runs Playwright with the given arguments, one run at a time on this computer: they share the ports of the servers, and would slow each other down.
   Whose turn it is shows in who holds a port, which the system frees however a run ends. */

const TURN = 5175;

/** Takes the turn, unless another run has it. Whoever connects is told the folder. */
const take = () => new Promise<boolean>((done, fail) => {
  const turn = createServer((other) => other.on('error', () => {}).end(process.cwd()));
  turn.on('error', (e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? done(false) : fail(e)));
  turn.listen(TURN, '127.0.0.1', () => done(true));
});

async function holder() {
  let folder = '';
  const other = connect(TURN, '127.0.0.1').setTimeout(2000, () => other.destroy());
  other.on('data', (d) => { folder += d; });
  await once(other, 'close').catch(() => {}); // It may have ended just now.
  return folder || 'another folder';
}

if (!(await take())) {
  console.log(`Waiting for the test run in ${await holder()} to end.`);
  while (!(await take())) await sleep(1000);
}
// Windows refuses a new connection now and then (WSAENOBUFS, 1 in 16,000 measured here, without a browser). Vite answers on ::1 only; Chromium then turns to 127.0.0.1, so the servers of the tests are to be found there too.
if (process.platform === 'win32') for (const port of [5174, 4174]) createServer((from) => {
  const to = connect(port, '::1');
  for (const [one, other] of [[from, to], [to, from]]) one.on('error', () => other.destroy()).pipe(other);
}).on('error', (e) => console.log(`127.0.0.1:${port} is not passed on: ${e.message}`)).listen(port, '127.0.0.1');
process.on('SIGINT', () => {}); // Ctrl+C reaches Playwright too, which stops the servers first.
const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const [code] = await once(spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], { stdio: 'inherit' }), 'exit');
process.exit(code ?? 1);
