// The same reports driven through the real HTTP API with cookies, as a browser would.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ADMIN, Browser, removeDir, startServer, tempDir, type Server } from './helpers.ts';

const dir = tempDir('mindease-report-http-');
let server: Server;

before(async () => {
  server = await startServer({ DB_PATH: join(dir, 'test.db'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password });
});
after(async () => {
  await server.stop();
  removeDir(dir);
});

const thaiYear = Number(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 4));

async function report() {
  const admin = new Browser(server.base);
  await admin.adminLogin();
  const res = await admin.call('GET', `/admin/report?year=${thaiYear}`);
  assert.equal(res.status, 200);
  return res;
}

test('refreshes, form completion, repeats and sex changes are counted per browser and per visit', async () => {
  // A visitor who only looks around: many page loads, one visit.
  const looker = new Browser(server.base);
  for (let i = 0; i < 4; i++) await looker.call('GET', '/session');
  assert.ok(looker.jar.has('me_visit'));

  // A visitor who completes the form in the same visit.
  const user = new Browser(server.base);
  await user.call('GET', '/session');
  await user.enter('20-29', 'female');
  await user.call('GET', '/session');
  await user.call('POST', '/results', { assessmentId: 'st5', answers: [0, 0, 0, 0, 0] });
  await user.call('POST', '/results', { assessmentId: 'st5', answers: [1, 1, 1, 1, 1] });
  await user.call('POST', '/results', { assessmentId: 'phq9', answers: [0, 0, 0, 0, 0, 0, 0, 0, 0] });

  let res = await report();
  assert.equal(res.data.total.visits.unconverted, 1);
  assert.equal(res.data.total.access.total, 1);
  assert.deepEqual(res.data.total.access.byGender, { female: 1, male: 0, unspecified: 0 });
  const row = (id: string) => res.data.total.assessments.find((a: any) => a.id === id);
  assert.equal(row('st5').total, 1);
  assert.equal(row('phq9').total, 1);

  // Changing sex moves the access count; assessment counts follow the latest submission of that assessment.
  await user.call('PUT', '/profile', { ageRange: '20-29', gender: 'male' });
  await user.call('POST', '/results', { assessmentId: 'st5', answers: [1, 1, 1, 1, 1] });
  res = await report();
  assert.deepEqual(res.data.total.access.byGender, { female: 0, male: 1, unspecified: 0 });
  assert.deepEqual(row('st5').byGender, { female: 0, male: 1, unspecified: 0 });
  assert.deepEqual(row('phq9').byGender, { female: 1, male: 0, unspecified: 0 });

  // The same browser starting over is still one browser.
  await user.call('DELETE', '/session');
  await user.enter('30-39', 'male');
  res = await report();
  assert.equal(res.data.total.access.total, 1);

  // Aggregates only.
  for (const leak of ['answers', 'score', 'email', '@', 'displayName', 'userId', 'browser_key']) {
    assert.ok(!res.text.includes(leak), leak);
  }
  assert.equal(res.data.statsStartedAt.slice(0, 4), new Date().toISOString().slice(0, 4));
});

test('year parameter is validated', async () => {
  const admin = new Browser(server.base);
  await admin.adminLogin();
  for (const year of ['abc', '1999', '3000', '2026.5']) {
    assert.equal((await admin.call('GET', `/admin/report?year=${year}`)).status, 400, year);
  }
});

test('the recent-activity feed names nobody', async () => {
  const admin = new Browser(server.base);
  await admin.adminLogin();
  await admin.call('PUT', '/admin/roles', { email: ADMIN.email, role: 'admin' });
  const act = await admin.call('GET', '/admin/activity');
  assert.ok(act.data.adminEvents.length > 0);
  assert.ok(!act.text.includes('@'), 'no e-mail addresses');
  assert.ok(!act.text.includes('"admin":"'), 'no staff names');
});
