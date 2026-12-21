// The dashboard API driven through real requests and cookies.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ADMIN_PASSWORD, Browser, removeDir, startServer, tempDir, type Server } from './helpers.ts';

const dir = tempDir('mindease-dash-http-');
let server: Server;
let admin: Browser;

before(async () => {
  server = await startServer({ DB_PATH: join(dir, 'test.db'), ADMIN_PASSWORD });
  admin = new Browser(server.base);
  await admin.adminLogin();
});
after(async () => {
  await server.stop();
  removeDir(dir);
});

const thai = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const year = Number(thai.slice(0, 4));

test('visits, registration and assessments show up as real figures', async () => {
  const looker = new Browser(server.base);
  for (let i = 0; i < 4; i++) await looker.visit();
  let v = (await admin.call('GET', `/admin/dashboard/visitors?from=${thai}&to=${thai}`)).data;
  assert.deepEqual([v.summary.visits, v.summary.uniqueVisitors, v.summary.registeredVisitors], [1, 1, 0]);

  const people: Browser[] = [];
  for (let i = 0; i < 6; i++) {
    const b = new Browser(server.base);
    await b.visit();
    await b.register('20_29', 'female');
    await b.visit();
    await b.call('POST', '/results', { assessmentId: 'st5', answers: [1, 1, 1, 1, 1] });
    people.push(b);
  }
  await people[0].call('POST', '/results', { assessmentId: 'st5', answers: [0, 0, 0, 0, 0] });
  await people[0].call('POST', '/results', { assessmentId: 'phq9', answers: [0, 0, 0, 0, 0, 0, 0, 0, 1] });

  v = (await admin.call('GET', `/admin/dashboard/visitors?from=${thai}&to=${thai}`)).data;
  assert.deepEqual([v.summary.visits, v.summary.uniqueVisitors, v.summary.registeredVisitors, v.summary.unregisteredVisitors], [7, 7, 6, 1]);
  assert.ok(Math.abs(v.summary.conversionRate - 6 / 7) < 1e-9);

  const u = (await admin.call('GET', `/admin/dashboard/users?year=${year}`)).data;
  assert.equal(u.total, 6, 'a visitor who did not register is not a user');
  assert.equal(u.yearTotal.byGender.female, 6);
  assert.equal(u.minGroupSize, 5);

  const a = (await admin.call('GET', `/admin/dashboard/assessments?year=${year}`)).data;
  const st5 = a.rows.find((x: any) => x.id === 'st5');
  assert.deepEqual([st5.uniqueUsers, st5.attempts, st5.byGender.female], [6, 7, 6]);
  assert.equal(a.rows.find((x: any) => x.id === 'phq9').uniqueUsers, null, 'one person is hidden');

  const o = (await admin.call('GET', '/admin/dashboard/overview')).data;
  assert.equal(o.users.total, 6);
  assert.equal(o.assessments.uniqueUsers, 6);
  assert.equal(o.assessments.attempts, null, 'one hidden row, so the attempts total is withheld too');
  assert.equal(o.visitors.uniqueVisitors, 7);

  const raw = [v, u, a, o].map((x) => JSON.stringify(x)).join('');
  for (const leak of ['publicId', 'public_id', 'userId', 'answers', 'score', 'visitor_hash', '@']) assert.ok(!raw.includes(leak), leak);
});

test('query parameters are validated and cannot inject SQL', async () => {
  for (const path of [
    'users?year=abc', 'users?year=1999', 'users?month=13', 'users?gender=x', "users?year=2026'%20OR%201=1--",
    'assessments?assessmentId=nope', 'assessments?gender=%27', 'assessments?from=2026-13-01', 'assessments?from=2026-02-01&to=2026-01-01',
    'visitors?from=x', 'visitors?year=2026&month=0'
  ]) {
    assert.equal((await admin.call('GET', '/admin/dashboard/' + path)).status, 400, path);
  }
  assert.equal((await admin.call('GET', `/admin/dashboard/visitors?year=${year}&month=1`)).status, 200);
});
