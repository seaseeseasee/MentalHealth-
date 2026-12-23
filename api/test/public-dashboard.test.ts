import { db } from './database.ts';
// Public dashboard: readable without signing in, but only ever aggregate figures with small groups hidden.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Browser, startServer, type Server } from './helpers.ts';

let server: Server;
let base: string;

async function insertOldGroup(daysAgo: number, count: number, assessmentId: string) {
  for (let i = 0; i < count; i++) {
    const id = Number((await db.run(
      `INSERT INTO users (public_id, avatar, consent_at, age_range, gender, created_at)
       VALUES (?, '{}', UTC_TIMESTAMP() - INTERVAL ? DAY, '20_29', 'female', UTC_TIMESTAMP() - INTERVAL ? DAY)`,
      randomUUID(), daysAgo, daysAgo)).insertId);
    await db.run(
      `INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label, created_at)
       VALUES (?, ?, '[0,0,0,0,0]', 0, 15, 'good', 'ปกติ', UTC_TIMESTAMP() - INTERVAL ? DAY)`, id, assessmentId, daysAgo);
  }
}

before(async () => {
  server = await startServer({});
  base = server.base;
  // 6 people with an ST-5 result today (big enough to show), 3 with PHQ-9 (small, must be hidden).
  for (let i = 0; i < 6; i++) {
    const b = new Browser(base);
    await b.register('20_29', i % 2 ? 'male' : 'female');
    await b.call('POST', '/results', { assessmentId: 'st5', answers: [1, 1, 1, 1, 1] });
  }
  for (let i = 0; i < 3; i++) {
    const b = new Browser(base);
    await b.register('30_39', 'female');
    await b.call('POST', '/results', { assessmentId: 'phq9', answers: [0, 0, 0, 0, 0, 0, 0, 0, 0] });
  }
  // 3 people who joined 45 days ago: a small month in the history.
  await insertOldGroup(45, 3, 'st5');
});
after(async () => { await server.stop(); });

const visitor = () => new Browser(base);

test('anyone can open the dashboard endpoints without signing in', async () => {
  for (const p of ['overview', 'statistics', 'trends']) {
    const res = await visitor().call('GET', `/dashboard/${p}?period=30d`);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('set-cookie'), null, `${p} must not set a cookie or track the reader`);
  }
  // No query string means the default period.
  assert.equal((await visitor().call('GET', '/dashboard/overview')).data.period, '30d');
});

test('headline figures come from the real data', async () => {
  const o = (await visitor().call('GET', '/dashboard/overview?period=30d')).data;
  const card = (key: string) => o.cards.find((c: any) => c.key === key);
  assert.equal(card('totalUsers').value, 12, '6 + 3 today and 3 who joined earlier');
  assert.equal(card('newUsers').value, 9);
  assert.equal(card('totalAssessments').value, 12);
  assert.equal(card('assessments').value, 9);
  assert.ok(o.range.from <= o.range.to);
  assert.equal(o.minGroupSize, 5);
  assert.ok(Date.now() - Date.parse(o.generatedAt) < 60_000);
});

test('groups smaller than five are hidden, and so is anything that could reveal them', async () => {
  const s = (await visitor().call('GET', '/dashboard/statistics?period=30d')).data;
  const st5 = s.assessments.find((a: any) => a.id === 'st5');
  const phq = s.assessments.find((a: any) => a.id === 'phq9');
  assert.equal(st5.completed, 6);
  assert.equal(phq.completed, null, '3 results are not shown');
  assert.ok(phq.levels.every((l: any) => l.count === null && l.pct === null));
  assert.equal(phq.careRate, null);
  assert.equal(st5.levels.reduce((n: number, l: any) => n + (l.count ?? 0), 0) <= 6, true);

  // The three who joined 45 days ago form a small month, so a 90-day trend must not show it.
  const t = (await visitor().call('GET', '/dashboard/trends?period=90d')).data;
  assert.equal(t.granularity, 'month');
  const old = new Date(Date.now() + 7 * 3600_000 - 45 * 86400_000).toISOString().slice(0, 7);
  const thisMonth = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
  const bucket = (k: string) => t.series.find((x: any) => x.period === k);
  if (old !== thisMonth) {
    assert.equal(bucket(old).newUsers, null);
    assert.equal(bucket(old).assessments, null);
  }
  const all = (await visitor().call('GET', '/dashboard/overview?period=90d')).data;
  const total = (k: string) => all.cards.find((c: any) => c.key === k).value;
  assert.ok(total('totalUsers') === 12 && total('newUsers') === 12);
});

test('no personal or per-person data is ever returned', async () => {
  const bodies: string[] = [];
  for (const p of ['overview', 'statistics', 'trends']) {
    for (const period of ['30d', '90d', '12m', 'all']) {
      bodies.push((await visitor().call('GET', `/dashboard/${p}?period=${period}`)).text);
    }
  }
  const text = bodies.join('\n');
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text), 'no user ids');
  for (const word of ['user_id', 'userId', 'publicId', 'public_id', 'username', 'email', 'password', 'answers', 'token', 'ageRange', 'gender']) {
    assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `response mentions ${word}`);
  }
});

test('only the listed periods are accepted', async () => {
  for (const q of ['period=7d', 'period=', 'period=30d%27', 'period[]=30d', 'period=ALL', 'period=%00']) {
    const res = await visitor().call('GET', `/dashboard/overview?${q}`);
    if (q === 'period=') assert.equal(res.status, 200, 'empty means the default');
    else assert.equal(res.status, 400, q);
  }
  // Free date ranges are not offered to the public.
  const r = await visitor().call('GET', '/dashboard/overview?period=30d&from=2000-01-01&to=2000-01-02');
  assert.equal(r.status, 200);
  assert.notEqual(r.data.range.from, '2000-01-01');
});

test('the former executive sign-in and report endpoints no longer exist', async () => {
  for (const [m, p] of [['POST', '/dashboard/login'], ['GET', '/dashboard/me'], ['GET', '/dashboard/report'], ['GET', '/dashboard/export.csv'],
    ['GET', '/dashboard/users'], ['GET', '/dashboard/assessments']] as const) {
    assert.equal((await visitor().call(m, p, m === 'POST' ? {} : undefined)).status, 404, `${m} ${p}`);
  }
});

test('the dashboard is rate limited per address (last: it blocks this address)', async () => {
  const b = visitor();
  const codes: number[] = [];
  for (let i = 0; i < 260; i++) codes.push((await b.call('GET', '/dashboard/overview?period=30d')).status);
  assert.ok(codes.includes(429), 'a flood is refused');
  assert.equal(codes[0], 200);
});
