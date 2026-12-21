// Anonymous registration: validation, server-side gating, sessions, cookies, CSRF and staff sign-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ASSESSMENTS, scoreAssessment, optionsFor } from '../../shared/assessments.ts';
import { ADMIN_PASSWORD, ANALYST_PASSWORD, Browser, removeDir, startServer, tempDir, type Server } from './helpers.ts';

const dir = tempDir('mindease-access-');
const DB_PATH = join(dir, 'test.db');
let server: Server;

before(async () => {
  server = await startServer({ DB_PATH, ADMIN_PASSWORD, ANALYST_PASSWORD });
});
after(async () => {
  await server.stop();
  removeDir(dir);
});

const ST5 = [1, 1, 1, 1, 1];
const sql = (q: string, ...params: string[]) => {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA busy_timeout = 5000');
  const rows = db.prepare(q).all(...params).map((r) => ({ ...r })) as any[];
  db.close();
  return rows;
};

test('the users table stores no name, e-mail, username or birth date', () => {
  const columns = sql('PRAGMA table_info(users)').map((c) => c.name);
  assert.deepEqual(columns, ['id', 'public_id', 'age_range', 'gender', 'sex', 'avatar', 'notify_mood', 'consent_at', 'created_at', 'updated_at', 'legacy_staff']);
});

test('assessment APIs are closed without a session', async () => {
  const b = new Browser(server.base);
  assert.equal((await b.call('GET', '/auth/me')).status, 401);
  for (const [method, path, body] of [
    ['POST', '/attempts', { assessmentId: 'st5' }], ['POST', '/results', { assessmentId: 'st5', answers: ST5 }],
    ['GET', '/results'], ['GET', '/results/1'], ['DELETE', '/results/1'], ['GET', '/stats'], ['GET', '/moods'],
    ['PUT', '/moods/today', { mood: 2 }], ['PUT', '/profile', { ageRange: '20_29', gender: 'male' }],
    ['PUT', '/preferences', { notifyMood: false }], ['GET', '/me/export'], ['DELETE', '/me']
  ] as [string, string, unknown?][]) {
    assert.equal((await b.call(method, path, body)).status, 401, `${method} ${path}`);
  }
  assert.equal((await b.call('GET', '/assessments/availability')).status, 200);
});

test('every listed age range and gender registers and receives a random anonymous id', async () => {
  const ids = new Set<string>();
  for (const ageRange of ['under_20', '20_29', '30_39', '40_49', '50_59', '60_plus']) {
    for (const gender of ['male', 'female', 'other', 'prefer_not_to_say']) {
      const res = await new Browser(server.base).register(ageRange, gender);
      assert.equal(res.status, 201, `${ageRange} ${gender}`);
      assert.deepEqual([res.data.user.ageRange, res.data.user.gender], [ageRange, gender]);
      assert.match(res.data.user.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      ids.add(res.data.user.id);
    }
  }
  assert.equal(ids.size, 24);
});

test('anything else is rejected, never stored and never logged', async () => {
  const MARK = 'ZzSecretNameZz';
  const b = new Browser(server.base);
  const bad: unknown[] = [
    {}, { ageRange: '20_29' }, { gender: 'male' }, { ageRange: '20-29', gender: 'male' }, { ageRange: '20_29', gender: 'x' },
    { ageRange: 25, gender: 'male' }, { ageRange: ['20_29'], gender: 'male' },
    ...['name', 'displayName', 'email', 'username', 'userId', 'id', 'birthDate', 'consent']
      .map((k) => ({ ageRange: '20_29', gender: 'male', [k]: MARK })),
    []
  ];
  for (const body of bad) {
    const res = await b.call('POST', '/auth/register', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(!res.text.includes(MARK));
  }
  await b.register();
  assert.equal((await b.call('PUT', '/profile', { ageRange: '30_39', gender: 'male', name: MARK })).status, 400);
  assert.equal((await b.call('PUT', '/preferences', { name: MARK })).status, 400);
  assert.equal((await b.call('POST', '/results', { assessmentId: 'st5', answers: ST5, name: MARK })).status, 400);
  assert.equal((await b.call('POST', '/attempts', { assessmentId: 'st5', userId: MARK })).status, 400);
  assert.equal((await b.call('PUT', '/moods/today', { mood: 1, email: MARK })).status, 400);
  assert.equal((await b.call('POST', '/visits', { name: MARK })).status, 400);

  const tables = sql(`SELECT name FROM sqlite_master WHERE type = 'table'`);
  assert.ok(!tables.map((t) => JSON.stringify(sql(`SELECT * FROM "${t.name}"`))).join('').includes(MARK));
  assert.ok(!server.output().includes(MARK));
});

test('demographics change only for the session owner', async () => {
  const a = new Browser(server.base);
  const b = new Browser(server.base);
  const ida = (await a.register('20_29', 'female')).data.user.id;
  const idb = (await b.register('40_49', 'male')).data.user.id;
  assert.equal((await a.call('PUT', '/profile', { ageRange: '60_plus', gender: 'other', userId: idb })).status, 400);
  assert.equal((await a.call('PUT', `/profile?userId=${idb}`, { ageRange: '60_plus', gender: 'other' })).data.user.id, ida);
  assert.equal((await b.call('GET', '/auth/me')).data.user.gender, 'male');
  // Registering again with a live session updates that user instead of creating another one.
  const again = await a.register('30_39', 'female');
  assert.equal(again.status, 200);
  assert.equal(again.data.user.id, ida);
});

test('session cookies are HttpOnly and SameSite; logout and expiry close access', async () => {
  const b = new Browser(server.base);
  const user = (await b.register()).data.user;
  const cookie = b.setCookies.find((c) => c.startsWith('me_session='))!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.ok(!cookie.includes('Secure'), 'Secure is off over plain HTTP; COOKIE_SECURE=true turns it on');
  assert.ok(!cookie.includes(user.id), 'the cookie is a separate random token');
  const token = b.jar.get('me_session')!;

  sql(`UPDATE sessions SET expires_at = datetime('now', '-1 minute') WHERE token_hash = ?`, createHash('sha256').update(token).digest('hex'));
  assert.equal((await b.call('GET', '/auth/me')).status, 401);
  assert.equal((await b.call('POST', '/results', { assessmentId: 'st5', answers: ST5 })).status, 401);

  const c = new Browser(server.base);
  await c.register();
  const live = c.jar.get('me_session')!;
  assert.equal((await c.call('POST', '/auth/logout', {})).status, 200);
  c.jar.set('me_session', live);
  assert.equal((await c.call('GET', '/results')).status, 401);
});

test('state-changing requests without the app header or from another site are refused', async () => {
  const b = new Browser(server.base);
  assert.equal((await b.call('POST', '/auth/register', { ageRange: '20_29', gender: 'male' }, {})).status, 403);
  await b.register();
  assert.equal((await b.call('DELETE', '/me', undefined, {})).status, 403);
  assert.equal((await b.call('POST', '/auth/logout', {}, { 'x-mindease': '1', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await b.call('GET', '/auth/me')).status, 200);
});

test('Secure is set on cookies when COOKIE_SECURE=true', async () => {
  const other = tempDir('mindease-secure-');
  const s = await startServer({ DB_PATH: join(other, 'x.db'), COOKIE_SECURE: 'true' });
  const b = new Browser(s.base);
  await b.register();
  assert.ok(b.setCookies.length > 0 && b.setCookies.every((c) => c.includes('Secure')), b.setCookies.join('\n'));
  await s.stop();
  removeDir(other);
});

test('all nine assessments submit and score exactly as the shared rules do', async () => {
  const b = new Browser(server.base);
  await b.register();
  assert.equal(ASSESSMENTS.length, 9);
  for (const a of ASSESSMENTS) {
    const answers = a.items.map((_, i) => { const o = optionsFor(a, i); return o[o.length - 1].value; });
    const attempt = await b.call('POST', '/attempts', { assessmentId: a.id });
    const res = await b.call('POST', '/results', { assessmentId: a.id, answers, attemptId: attempt.data.attemptId, ...(a.askSex ? { sex: 'female' } : {}) });
    assert.equal(res.status, 201, a.id);
    const expected = scoreAssessment(a, answers, a.askSex ? 'female' : null);
    assert.deepEqual([res.data.result.score, res.data.result.bandLabel, res.data.result.crisis], [expected.score, expected.band.label, expected.crisis], a.id);
  }
  assert.equal((await b.call('GET', '/results')).data.results.length, 9);
  assert.equal((await b.call('GET', '/stats')).data.totalResults, 9);
});

test('another registration never sees someone else\'s history', async () => {
  const first = new Browser(server.base);
  await first.register('50_59', 'female');
  const mine = await first.call('POST', '/results', { assessmentId: 'st5', answers: ST5 });
  await first.call('PUT', '/moods/today', { mood: 0 });
  const second = new Browser(server.base);
  await second.register('50_59', 'female');
  assert.deepEqual((await second.call('GET', '/results')).data.results, []);
  assert.deepEqual((await second.call('GET', '/moods')).data.moods, []);
  assert.equal((await second.call('GET', `/results/${mine.data.result.id}`)).status, 404);
  const exported = await first.call('GET', '/me/export');
  assert.equal(exported.data.results.length, 1);
  assert.ok(!/email|displayName|"name"/.test(exported.text));
});

test('visitor sessions open no dashboard data', async () => {
  const b = new Browser(server.base);
  await b.register();
  const paths = ['/admin/me', '/admin/dashboard/overview', '/admin/dashboard/users', '/admin/dashboard/assessments',
    '/admin/dashboard/visitors', '/admin/overview', '/admin/risk', '/admin/users', '/admin/assessments', '/admin/reports/risk',
    '/admin/activity', '/admin/settings'];
  for (const path of paths) assert.equal((await b.call('GET', path)).status, 401, path);
  b.jar.set('me_admin', b.jar.get('me_session')!);
  assert.equal((await b.call('GET', '/admin/dashboard/overview')).status, 401);
});

test('staff sign in with a password from the environment; the analyst only reads', async () => {
  const admin = new Browser(server.base);
  assert.equal((await admin.adminLogin('wrong-password-123')).status, 401);
  assert.equal((await admin.adminLogin()).data.staff.role, 'admin');
  const cookie = admin.setCookies.find((c) => c.startsWith('me_admin='))!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.equal((await admin.call('GET', '/admin/dashboard/overview')).status, 200);
  assert.equal((await admin.call('POST', '/results', { assessmentId: 'st5', answers: ST5 })).status, 401);
  assert.equal((await admin.call('PUT', '/admin/settings', { minGroupSize: 5 })).status, 200);
  await admin.call('POST', '/admin/logout', {});
  assert.equal((await admin.call('GET', '/admin/dashboard/overview')).status, 401);

  const analyst = new Browser(server.base);
  assert.equal((await analyst.adminLogin(ANALYST_PASSWORD)).data.staff.role, 'analyst');
  assert.equal((await analyst.call('GET', '/admin/dashboard/users')).status, 200);
  assert.equal((await analyst.call('PUT', '/admin/settings', { minGroupSize: 6 })).status, 403);
  assert.ok(!server.output().includes(ADMIN_PASSWORD) && !server.output().includes(ANALYST_PASSWORD));
});

test('a missing or short password disables staff sign-in', async () => {
  const other = tempDir('mindease-noadmin-');
  const s = await startServer({ DB_PATH: join(other, 'x.db'), ADMIN_PASSWORD: 'short' });
  const b = new Browser(s.base);
  assert.equal((await b.adminLogin('short')).status, 401);
  assert.equal((await b.adminLogin('')).status, 401);
  assert.match(s.output(), /ADMIN_PASSWORD/);
  await s.stop();
  removeDir(other);
});
