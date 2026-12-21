import { db } from './database.ts';
// Dashboard numbers from the real database. Times are explicit; periods are Asia/Bangkok.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const { touchVisit, usersReport, assessmentsReport, visitorsReport, purgeAnalytics, suppressMatrix } = await import('../src/dashboard.ts');

const at = (iso: string) => new Date(iso);
const sqlTime = (iso: string) => at(iso).toISOString().slice(0, 19).replace('T', ' ');
const NOW = at('2027-02-15T12:00:00+07:00');
const count = async (table: string) => (await db.get(`SELECT COUNT(*) AS n FROM ${table}`) as { n: number }).n;

beforeEach(async () => {
  for (const table of ['visits', 'visit_monthly', 'results', 'users', 'usage_events']) await db.run('DELETE FROM ' + table);
  await db.run(`UPDATE app_settings SET value = '2026-10-20 00:00:00' WHERE app_settings.key = 'stats_started_at'`);
});

async function user(gender: string | null, createdIso: string): Promise<number> {
  return Number((await db.run(`INSERT INTO users (public_id, avatar, consent_at, age_range, gender, created_at, updated_at)
      VALUES (?, '{}', ?, '20_29', ?, ?, ?)`, randomUUID(), sqlTime(createdIso), gender, sqlTime(createdIso), sqlTime(createdIso))).insertId);
}
async function submit(userId: number, assessmentId: string, gender: string, iso: string) {
  await db.run(`INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label, created_at, profile_gender)
              VALUES (?, ?, '[]', 0, 15, 'good', 'x', ?, ?)`, userId, assessmentId, sqlTime(iso), gender);
}

test('users are counted by registration date, month and year, in Thai time', async () => {
  await user('male', '2025-12-31T23:59:00+07:00');
  await user('female', '2026-01-01T00:00:00+07:00'); // still 2025 in UTC
  await user('female', '2026-01-15T10:00:00+07:00');
  await user('other', '2026-02-01T00:30:00+07:00');
  await user('prefer_not_to_say', '2026-12-31T23:00:00+07:00');
  await user(null, '2026-03-01T10:00:00+07:00'); // an account from before gender was asked

  const r = await usersReport({ year: 2026 }, 0, NOW);
  assert.equal(r.total, 6);
  assert.equal(r.months.length, 12);
  assert.deepEqual(r.months[0], { month: '2026-01', future: false, byGender: { male: 0, female: 2, other: 0, prefer_not_to_say: 0, unknown: 0 }, total: 2 });
  assert.equal(r.months[1].byGender.other, 1);
  assert.equal(r.months[2].byGender.unknown, 1);
  assert.equal(r.months[11].total, 1);
  assert.equal(r.yearTotal.total, 5);
  assert.deepEqual(r.yearly, [{ year: 2025, total: 1 }, { year: 2026, total: 5 }, { year: 2027, total: 0 }]);
  assert.deepEqual(r.availableYears, [2027, 2026, 2025]);
  assert.equal((await usersReport({ year: 2027 }, 0, NOW)).months[2].future, true);

  const onlyFemale = await usersReport({ year: 2026, gender: 'female', month: 1 }, 0, NOW);
  assert.deepEqual(onlyFemale.genders.map((g) => g.id), ['female']);
  assert.equal(onlyFemale.months.length, 1);
  assert.equal(onlyFemale.yearTotal.total, 2);
});

test('assessment figures separate unique users from attempts', async () => {
  const a = await user('female', '2026-11-01T10:00:00+07:00');
  const b = await user('male', '2026-11-01T10:00:00+07:00');
  await submit(a, 'phq9', 'female', '2026-11-02T10:00:00+07:00');
  await submit(a, 'phq9', 'female', '2026-11-03T10:00:00+07:00');
  await submit(a, 'st5', 'female', '2026-11-04T10:00:00+07:00');
  await submit(b, 'phq9', 'male', '2026-11-30T23:59:00+07:00');
  await submit(b, 'phq9', 'male', '2026-12-01T00:00:00+07:00'); // December

  const nov = await assessmentsReport({ from: '2026-11-01', to: '2026-11-30' }, 0);
  assert.equal(nov.rows.length, 9);
  const phq = nov.rows.find((x) => x.id === 'phq9')!;
  assert.deepEqual([phq.byGender.female, phq.byGender.male, phq.uniqueUsers, phq.attempts], [1, 1, 2, 3]);
  assert.deepEqual([nov.totals.uniqueUsers, nov.totals.attempts], [2, 4], 'a person doing two assessments is one unique user');

  const filtered = await assessmentsReport({ from: '2026-11-01', to: '2026-12-31', assessmentId: 'phq9', gender: 'male' }, 0);
  assert.equal(filtered.rows.length, 1);
  assert.deepEqual([filtered.rows[0].uniqueUsers, filtered.rows[0].attempts], [1, 2]);
});

test('visitors: refreshes are one visit, registration changes the status, visits and browsers differ', async () => {
  const start = at('2026-11-10T10:00:00+07:00').getTime();
  const min = (n: number) => new Date(start + n * 60_000);
  const t1 = await touchVisit({ token: undefined, visitorKey: 'v1', registered: false, now: min(0) });
  for (const n of [1, 2, 20]) assert.equal(await touchVisit({ token: t1, visitorKey: 'v1', registered: false, now: min(n) }), t1);
  const t2 = await touchVisit({ token: t1, visitorKey: 'v1', registered: false, now: min(51) }); // 31 idle minutes
  assert.notEqual(t2, t1);
  const other = await touchVisit({ token: undefined, visitorKey: 'v2', registered: false, now: min(0) });

  const nov = async () => (await visitorsReport({ from: '2026-11-01', to: '2026-11-30' }, NOW)).summary;
  assert.deepEqual(await nov(), { visits: 3, uniqueVisitors: 2, registeredVisits: 0, registeredVisitors: 0, unregisteredVisitors: 2, conversionRate: 0 });
  await touchVisit({ token: other, visitorKey: 'v2', registered: true, now: min(5) });
  assert.deepEqual(await nov(), { visits: 3, uniqueVisitors: 2, registeredVisits: 1, registeredVisitors: 1, unregisteredVisitors: 1, conversionRate: 0.5 });
});

test('visitor series is daily for short ranges, monthly for long ones, and empty before collection', async () => {
  await touchVisit({ token: undefined, visitorKey: 'v', registered: false, now: at('2026-11-30T23:50:00+07:00') });
  await touchVisit({ token: undefined, visitorKey: 'v', registered: false, now: at('2026-12-01T00:10:00+07:00') });
  const days = await visitorsReport({ from: '2026-11-29', to: '2026-12-02' }, NOW);
  assert.equal(days.granularity, 'day');
  assert.deepEqual(days.series.map((s) => s.visits), [0, 1, 1, 0]);
  assert.equal(days.summary.uniqueVisitors, 1);
  const months = await visitorsReport({ from: '2026-09-01', to: '2027-03-31' }, NOW);
  assert.equal(months.granularity, 'month');
  assert.equal(months.series[0].visits, null, 'before collection began there is no figure, not zero');
  assert.equal(months.series.find((s) => s.period === '2026-11')!.visits, 1);
  assert.equal(months.series.at(-1)!.visits, null, 'the future has no figure');
});

test('old visit rows are replaced by monthly totals and old usage events are removed', async () => {
  await db.run(`UPDATE app_settings SET value = '2024-01-01 00:00:00' WHERE app_settings.key = 'stats_started_at'`);
  await touchVisit({ token: undefined, visitorKey: 'old1', registered: true, now: at('2025-01-10T10:00:00+07:00') });
  await touchVisit({ token: undefined, visitorKey: 'old1', registered: false, now: at('2025-01-20T10:00:00+07:00') });
  await touchVisit({ token: undefined, visitorKey: 'old2', registered: false, now: at('2025-01-20T10:00:00+07:00') });
  await touchVisit({ token: undefined, visitorKey: 'new', registered: false, now: at('2027-02-01T10:00:00+07:00') });
  const u = await user('male', '2025-01-10T10:00:00+07:00');
  await db.run(`INSERT INTO usage_events (user_id, type, created_at) VALUES (?, 'visit', '2025-01-10 03:00:00')`, u);

  await purgeAnalytics(400, NOW);
  assert.equal(await count('visits'), 1);
  assert.equal(await count('usage_events'), 0);
  assert.equal(await count('users'), 1, 'users and results are not analytics logs');
  const jan = await visitorsReport({ from: '2025-01-01', to: '2025-01-31' }, NOW);
  assert.deepEqual(jan.summary, { visits: 3, uniqueVisitors: 2, registeredVisits: 1, registeredVisitors: 1, unregisteredVisitors: 1, conversionRate: 0.5 });
  // Unique browsers cannot be recomputed across archived months, so they are not guessed.
  const two = (await visitorsReport({ from: '2025-01-01', to: '2025-02-28' }, NOW)).summary;
  assert.equal(two.visits, 3);
  assert.equal(two.uniqueVisitors, null);
  await purgeAnalytics(400, NOW); // running again changes nothing
  assert.equal((await visitorsReport({ from: '2025-01-01', to: '2025-01-31' }, NOW)).summary.visits, 3);
});

test('small groups are hidden and cannot be recomputed from totals', async () => {
  // rows = months, last column = row total, last row = column total
  const hidden = suppressMatrix([[10, 2, 12], [8, 9, 17], [18, 11, 29]], 5);
  assert.equal(hidden[0][1], null);
  const lines = [...hidden, ...hidden[0].map((_, c) => hidden.map((row) => row[c]))];
  for (const line of lines) assert.notEqual(line.filter((v) => v === null).length, 1, JSON.stringify(hidden));

  for (let i = 0; i < 6; i++) await user('female', '2026-11-02T10:00:00+07:00');
  await user('other', '2026-11-02T10:00:00+07:00');
  const r = await usersReport({ year: 2026 }, 5, NOW);
  assert.equal(r.months[10].byGender.other, null);
  assert.ok(Object.values(r.months[10].byGender).filter((v) => v === null).length >= 2 || r.months[10].total === null);
  assert.equal(r.yearTotal.byGender.other, null);

  const a = await user('male', '2026-11-02T10:00:00+07:00');
  await submit(a, 'eq', 'male', '2026-11-02T10:00:00+07:00');
  const row = (await assessmentsReport({ from: '2026-11-01', to: '2026-11-30' }, 5)).rows.find((x) => x.id === 'eq')!;
  assert.deepEqual([row.byGender.male, row.uniqueUsers, row.attempts], [null, null, null]);
});

test('a single hidden row cannot be recovered from the total number of attempts', async () => {
  for (let i = 0; i < 6; i++) await submit(await user('female', '2026-11-01T10:00:00+07:00'), 'st5', 'female', '2026-11-02T10:00:00+07:00');
  await submit(await user('male', '2026-11-01T10:00:00+07:00'), 'phq9', 'male', '2026-11-02T10:00:00+07:00');
  const r = await assessmentsReport({ from: '2026-11-01', to: '2026-11-30' }, 5);
  assert.equal(r.rows.find((x) => x.id === 'st5')!.attempts, 6);
  assert.equal(r.rows.find((x) => x.id === 'phq9')!.attempts, null);
  assert.equal(r.totals.attempts, null, '7 − 6 would reveal the hidden row');
  assert.equal((await assessmentsReport({ from: '2026-11-01', to: '2026-11-30' }, 0)).totals.attempts, 7);
});
