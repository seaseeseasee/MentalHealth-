// "Start using" form instead of accounts: validation, server-side gating, and separation of staff sign-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ADMIN, Browser, removeDir, runScript, startServer, tempDir, type Server } from './helpers.ts';

const dir = tempDir('mindease-access-');
const DB_PATH = join(dir, 'test.db');
let server: Server;

before(async () => {
  server = await startServer({ DB_PATH, ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password });
});
after(async () => {
  await server.stop();
  removeDir(dir);
});

const ST5 = [1, 1, 1, 1, 1];

test('every assessment API is closed until the form has been filled in', async () => {
  const b = new Browser(server.base);
  assert.equal((await b.call('GET', '/session')).data.profile, null);
  for (const [method, path, body] of [
    ['POST', '/attempts', { assessmentId: 'st5' }],
    ['POST', '/results', { assessmentId: 'st5', answers: ST5 }],
    ['GET', '/results'], ['GET', '/results/1'], ['DELETE', '/results/1'],
    ['GET', '/stats'], ['GET', '/moods'], ['PUT', '/moods/today', { mood: 2 }],
    ['PUT', '/profile', { ageRange: '20-29', gender: 'male' }], ['GET', '/me/export'], ['DELETE', '/me']
  ] as [string, string, unknown?][]) {
    assert.equal((await b.call(method, path, body)).status, 401, `${method} ${path}`);
  }
  // The public catalogue needs no session.
  assert.equal((await b.call('GET', '/assessments/availability')).status, 200);
});

test('the old account endpoints are gone', async () => {
  const b = new Browser(server.base);
  const body = { email: 'a@example.com', password: 'password123', displayName: 'a', consent: true };
  for (const path of ['/auth/register', '/auth/login']) assert.equal((await b.call('POST', path, body)).status, 404, path);
});

test('all six age ranges and all four sex options are accepted', async () => {
  for (const ageRange of ['under20', '20-29', '30-39', '40-49', '50-59', '60plus']) {
    for (const gender of ['female', 'male', 'diverse', 'unspecified']) {
      const b = new Browser(server.base);
      const res = await b.call('POST', '/profile', { ageRange, gender });
      assert.equal(res.status, 201, `${ageRange} ${gender}`);
      assert.deepEqual([res.data.profile.ageRange, res.data.profile.gender], [ageRange, gender]);
    }
  }
});

test('values outside the lists and any other field are rejected, without storing or logging them', async () => {
  const MARK = 'ZzSecretNameZz';
  const bad: unknown[] = [
    {}, { ageRange: '20-29' }, { gender: 'male' },
    { ageRange: '19', gender: 'male' }, { ageRange: '20-29', gender: 'other' }, { ageRange: 20, gender: 'male' },
    { ageRange: ['20-29'], gender: 'male' }, { ageRange: '20-29', gender: null },
    ...['name', 'displayName', 'nickname', 'email', 'username', 'password', 'whatever']
      .map((k) => ({ ageRange: '20-29', gender: 'male', [k]: MARK })),
    [], [{ ageRange: '20-29', gender: 'male' }]
  ];
  const b = new Browser(server.base);
  for (const body of bad) {
    const res = await b.call('POST', '/profile', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(!res.text.includes(MARK), 'the rejected value must not be echoed');
  }
  assert.equal((await b.call('GET', '/session')).data.profile, null);

  await b.enter();
  assert.equal((await b.call('PUT', '/profile', { ageRange: '30-39', gender: 'male', displayName: MARK })).status, 400);
  assert.equal((await b.call('PUT', '/preferences', { displayName: MARK })).status, 400);
  assert.equal((await b.call('POST', '/results', { assessmentId: 'st5', answers: ST5, name: MARK })).status, 400);
  assert.equal((await b.call('POST', '/attempts', { assessmentId: 'st5', email: MARK })).status, 400);
  assert.equal((await b.call('PUT', '/moods/today', { mood: 1, username: MARK })).status, 400);

  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[];
  const dump = tables.map((t) => JSON.stringify(db.prepare(`SELECT * FROM "${t.name}"`).all())).join('');
  db.close();
  assert.ok(!dump.includes(MARK), 'rejected values must not reach the database');
  assert.ok(!server.output().includes(MARK), 'rejected values must not reach the log');
});

test('the profile carries no identity fields and the form unlocks the assessments', async () => {
  const b = new Browser(server.base);
  const created = await b.enter('40-49', 'male');
  assert.equal(created.status, 201);
  for (const key of ['email', 'displayName', 'name', 'role', 'password']) assert.ok(!(key in created.data.profile), key);
  assert.equal(created.data.profile.sex, 'male');
  assert.ok(b.jar.has('me_session') && b.jar.has('me_browser'));

  const attempt = await b.call('POST', '/attempts', { assessmentId: 'st5' });
  assert.equal(attempt.status, 201);
  const saved = await b.call('POST', '/results', { assessmentId: 'st5', answers: ST5, attemptId: attempt.data.attemptId });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.result.score, 5);
  assert.equal(saved.data.result.bandLabel, 'เครียดปานกลาง');
  assert.equal((await b.call('GET', '/results')).data.results.length, 1);
  await b.call('PUT', '/moods/today', { mood: 4 });
  assert.equal((await b.call('GET', '/stats')).data.streak, 1);

  const exported = await b.call('GET', '/me/export');
  assert.equal(exported.data.results.length, 1);
  assert.ok(!exported.text.includes('email') && !exported.text.includes('displayName'));
});

test('another browser with the same age range and sex sees none of that history', async () => {
  const first = new Browser(server.base);
  await first.enter('50-59', 'female');
  const mine = await first.call('POST', '/results', { assessmentId: 'st5', answers: ST5 });
  await first.call('PUT', '/moods/today', { mood: 0 });

  const second = new Browser(server.base);
  await second.enter('50-59', 'female');
  assert.deepEqual((await second.call('GET', '/results')).data.results, []);
  assert.deepEqual((await second.call('GET', '/moods')).data.moods, []);
  assert.equal((await second.call('GET', `/results/${mine.data.result.id}`)).status, 404);

  // The same browser after ending its session starts empty too (shared computers).
  await first.call('DELETE', '/session');
  assert.equal((await first.call('GET', '/results')).status, 401);
  await first.enter('50-59', 'female');
  assert.deepEqual((await first.call('GET', '/results')).data.results, []);
});

test('an assessment user session opens neither the dashboard pages nor the report APIs', async () => {
  const b = new Browser(server.base);
  await b.enter();
  assert.equal((await b.call('GET', '/admin/me')).status, 401);
  for (const path of ['/admin/report?year=2026', '/admin/overview', '/admin/risk', '/admin/users', '/admin/assessments',
    '/admin/reports/risk', '/admin/roles', '/admin/activity', '/admin/settings']) {
    assert.equal((await b.call('GET', path)).status, 401, path);
  }
  // Pretending the profile session is a staff session does not work either.
  b.jar.set('me_admin', b.jar.get('me_session')!);
  assert.equal((await b.call('GET', '/admin/report?year=2026')).status, 401);
});

test('staff sign in separately, and a staff session is not an assessment session', async () => {
  const admin = new Browser(server.base);
  assert.equal((await admin.adminLogin(ADMIN.email, 'wrong-password-123')).status, 401);
  const ok = await admin.adminLogin();
  assert.equal(ok.status, 200);
  assert.equal(ok.data.staff.role, 'admin');
  assert.ok(admin.jar.has('me_admin') && !admin.jar.has('me_session'));
  assert.equal((await admin.call('GET', '/admin/report')).status, 200);
  assert.equal((await admin.call('POST', '/results', { assessmentId: 'st5', answers: ST5 })).status, 401);
  assert.equal((await admin.call('POST', '/admin/logout')).status, 200);
  assert.equal((await admin.call('GET', '/admin/report')).status, 401);
});

test('analysts are created from the command line and can only read', async () => {
  const made = runScript('cli.ts', ['create-staff', 'analyst@example.com', 'analyst'], { DB_PATH, STAFF_PASSWORD: 'analyst-password-1' });
  assert.equal(made.status, 0, made.stderr);
  const a = new Browser(server.base);
  assert.equal((await a.adminLogin('analyst@example.com', 'analyst-password-1')).status, 200);
  assert.equal((await a.call('GET', '/admin/report')).status, 200);
  assert.equal((await a.call('PUT', '/admin/settings', { minGroupSize: 6 })).status, 403);
  assert.equal((await a.call('GET', '/admin/roles')).status, 403);
});

test('without ADMIN_PASSWORD no staff account exists, and a short password is refused', async () => {
  const other = tempDir('mindease-noadmin-');
  const s = await startServer({ DB_PATH: join(other, 'x.db'), ADMIN_EMAIL: 'short@example.com', ADMIN_PASSWORD: 'short' });
  const b = new Browser(s.base);
  assert.equal((await b.adminLogin('short@example.com', 'short')).status, 401);
  assert.match(s.output(), /Admin not configured/);
  assert.ok(!s.output().includes('short@example.com'), 'the configured values are not logged');
  await s.stop();
  removeDir(other);
});
