// Regressions found by the second security review.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ADMIN_PASSWORD, ANALYST_PASSWORD, Browser, removeDir, startServer, tempDir, type Server } from './helpers.ts';

const dir = tempDir('mindease-hardening-');
const DB_PATH = join(dir, 'test.db');
let server: Server;

before(async () => {
  // A small heap, so a runaway loop fails the test quickly instead of using all the memory.
  server = await startServer({ DB_PATH, ADMIN_PASSWORD, ANALYST_PASSWORD, NODE_OPTIONS: '--max-old-space-size=96' });
});
after(async () => {
  await server.stop();
  removeDir(dir);
});

const count = (table: string) => {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const n = (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  db.close();
  return n;
};

test('dates outside 2000-2100 are refused and the server stays up', { timeout: 30_000 }, async () => {
  const staff = new Browser(server.base);
  assert.equal((await staff.adminLogin(ANALYST_PASSWORD)).status, 200);
  const paths = ['overview', 'users', 'assessments', 'risk', 'reports/usage', 'reports/assessments', 'reports/risk',
    'dashboard/assessments', 'dashboard/visitors'];
  for (const path of paths) {
    for (const range of ['from=9999-12-31&to=9999-12-31', 'from=1999-12-31&to=2000-01-02', 'from=2100-12-31&to=2101-01-01']) {
      assert.equal((await staff.call('GET', `/admin/${path}?${range}`)).status, 400, `${path}?${range}`);
    }
    // The limits themselves are allowed.
    assert.equal((await staff.call('GET', `/admin/${path}?from=2100-12-31&to=2100-12-31`)).status, 200, `${path} at the upper limit`);
  }
  assert.equal((await staff.call('GET', '/health')).status, 200);
});

test('registering again with the same session adds no usage rows and is limited', async () => {
  const user = new Browser(server.base);
  assert.equal((await user.register()).status, 201);
  const rows = count('usage_events');
  const users = count('users');
  const statuses: number[] = [];
  for (let i = 0; i < 40; i++) statuses.push((await user.register('30_39', 'male')).status);
  assert.deepEqual(statuses, [...Array(30).fill(200), ...Array(10).fill(429)]);
  assert.equal(count('usage_events'), rows);
  assert.equal(count('users'), users);
});

test('avatar keys inherited from Object are refused', async () => {
  const user = new Browser(server.base);
  await user.register();
  for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const body = JSON.parse(`{"avatar":{"${key}":"x"}}`);
    assert.equal((await user.call('PUT', '/preferences', body)).status, 400, key);
  }
  assert.equal((await user.call('PUT', '/preferences', { avatar: { hair: 'bun', glasses: true } })).status, 200);
});

// Last: it locks staff sign-in for this address.
test('staff sign-ins are logged without the password', async () => {
  const from = server.output().length;
  const staff = new Browser(server.base);
  await staff.adminLogin(ADMIN_PASSWORD);
  for (let i = 0; i < 13; i++) await staff.adminLogin(`wrong-guess-${i}-secret`);
  await new Promise((r) => setTimeout(r, 200));
  const log = server.output().slice(from);
  const lines = (what: string) => log.split('\n').filter((l) => l.includes(what));
  assert.equal(lines('staff sign-in ok role=admin').length, 1);
  assert.equal(lines('staff sign-in failed').length, 10);
  // Said once, so a flood of blocked requests cannot push the evidence out of the rotated log.
  assert.equal(lines('staff sign-in locked').length, 1);
  assert.match(lines('staff sign-in failed')[0], /^\d{4}-\d{2}-\d{2}T[\d:.]+Z /);
  assert.ok(!log.includes('wrong-guess') && !log.includes(ADMIN_PASSWORD), 'no password in the log');
});
