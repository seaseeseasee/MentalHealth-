// Answers and scores must never be written to the application log, even when a request is malformed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'mindease-log-'));
const port = 39000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}/api`;
let server: ChildProcess;
let output = '';

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../src/server.ts', import.meta.url))], {
    env: { ...process.env, PORT: String(port), DB_PATH: join(dir, 'test.db') },
    stdio: 'pipe'
  });
  server.stdout?.on('data', (d) => { output += d; });
  server.stderr?.on('data', (d) => { output += d; });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/health')).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(async () => {
  // Wait for the server to exit: on Windows the database file stays locked until it does.
  await new Promise((r) => { server.once('exit', r); server.kill(); });
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('a malformed JSON body is not echoed into the log', async () => {
  // Distinctive answer pattern so any echo of the body or of a message quoting it is easy to spot.
  const answers = '[3,1,2,3,1,2,3,1,2]';
  const res = await fetch(base + '/results', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: `{"assessmentId":"phq9","answers":${answers},}`
  });
  assert.equal(res.status, 400);
  await new Promise((r) => setTimeout(r, 200));
  assert.match(output, /entity\.parse\.failed/, 'the error itself is still logged');
  assert.ok(!output.includes('3,1,2,3'), 'answers must not appear in the log');
  assert.ok(!output.includes('phq9'), 'the request body must not appear in the log');
});
