import { db } from './database.ts';
// Assessment duration analytics: elapsed time between start and completion, per assessment.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ADMIN_PASSWORD, ANALYST_PASSWORD, Browser, startServer, type Server } from './helpers.ts';

let server: Server;
let base: string;
const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const range = `from=${today}&to=${today}`;

async function newUser(): Promise<number> {
  return Number((await db.run(`INSERT INTO users (public_id, avatar, consent_at, age_range, gender) VALUES (?, '{}', UTC_TIMESTAMP(), '20_29', 'female')`, randomUUID())).insertId);
}
/** An attempt that started `seconds` ago-ish and finished after `duration` seconds; null duration = never finished. */
async function attempt(assessmentId: string, duration: number | null) {
  const user = await newUser();
  if (duration === null) {
    await db.run(`INSERT INTO assessment_attempts (user_id, assessment_id, started_at) VALUES (?, ?, UTC_TIMESTAMP() - INTERVAL 60 SECOND)`, user, assessmentId);
    return;
  }
  const resultId = Number((await db.run(
    `INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label) VALUES (?, ?, '[0]', 0, 15, 'good', 'ปกติ')`, user, assessmentId)).insertId);
  await db.run(`INSERT INTO assessment_attempts (user_id, assessment_id, started_at, completed_at, result_id)
    VALUES (?, ?, UTC_TIMESTAMP() - INTERVAL ? SECOND, UTC_TIMESTAMP(), ?)`, user, assessmentId, duration + 1, resultId);
  // The row above is "started duration+1 s ago"; align completion exactly.
  await db.run(`UPDATE assessment_attempts SET started_at = completed_at - INTERVAL ? SECOND WHERE result_id = ?`, duration, resultId);
}

/** Started 20 minutes before Thai midnight and finished 10 minutes after it: it belongs to two different Thai days. */
async function overMidnight(assessmentId: string) {
  const user = await newUser();
  const resultId = Number((await db.run(
    `INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label) VALUES (?, ?, '[0]', 0, 15, 'good', 'ปกติ')`, user, assessmentId)).insertId);
  const midnight = "(TIMESTAMP(DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)) - INTERVAL 7 HOUR)";
  await db.run(`INSERT INTO assessment_attempts (user_id, assessment_id, started_at, completed_at, result_id)
    VALUES (?, ?, ${midnight} - INTERVAL 20 MINUTE, ${midnight} + INTERVAL 10 MINUTE, ?)`, user, assessmentId, resultId);
}

before(async () => {
  server = await startServer({ ADMIN_PASSWORD, ANALYST_PASSWORD });
  base = server.base;
  for (const d of [30, 60, 90, 120, 150, 180]) await attempt('st5', d); // 6 measured, mean 105
  await attempt('st5', null);          // started, never finished
  await attempt('st5', 0);             // completed without a recorded start (legacy path)
  await attempt('st5', 5 * 3600);      // away for hours: elapsed, not a real working time
  for (let i = 0; i < 5; i++) await overMidnight('rq'); // finished today, started yesterday
  await attempt('phq9', 100);          // too few to show averages
  await attempt('phq9', 200);
});
after(async () => { await server.stop(); });

const staff = async (pw = ANALYST_PASSWORD) => { const b = new Browser(base); await b.adminLogin(pw); return b; };

test('only signed-in staff can read duration data', async () => {
  for (const p of [`/admin/assessments/duration?${range}`, `/admin/assessments/st5/duration?${range}`, `/admin/dashboard/assessment-insights?${range}`]) {
    assert.equal((await new Browser(base).call('GET', p)).status, 401, p);
    const visitor = new Browser(base); await visitor.register();
    assert.equal((await visitor.call('GET', p)).status, 401, 'visitor ' + p);
    assert.equal((await (await staff()).call('GET', p)).status, 200, 'analyst ' + p);
  }
});

test('averages use only attempts that finished with a believable elapsed time', async () => {
  const d = (await (await staff()).call('GET', `/admin/assessments/duration?${range}`)).data;
  const st5 = d.rows.find((r: any) => r.id === 'st5');
  assert.equal(st5.attempts, 9);
  assert.equal(st5.completed, 8, 'the unfinished attempt is not completed');
  assert.equal(st5.measured, 6);
  assert.equal(st5.avgSeconds, 105);
  assert.equal(st5.minSeconds, 30);
  assert.equal(st5.maxSeconds, 180);
  assert.equal(st5.unmeasured, 1, 'no start time recorded');
  assert.equal(st5.abnormal, 1, 'away for hours');
  assert.ok(Math.abs(st5.completionRate - 8 / 9) < 1e-9);
  assert.equal(d.measure, 'elapsed');
});

test('small groups hide average, minimum and maximum, and assessments without data are listed', async () => {
  const d = (await (await staff()).call('GET', `/admin/assessments/duration?${range}`)).data;
  const phq = d.rows.find((r: any) => r.id === 'phq9');
  assert.equal(phq.measured, 2);
  assert.equal(phq.avgSeconds, null); assert.equal(phq.minSeconds, null); assert.equal(phq.maxSeconds, null);
  const none = d.rows.find((r: any) => r.id === 'who5') ?? d.rows.find((r: any) => r.attempts === 0);
  assert.ok(none && none.avgSeconds === null && none.completionRate === null);
  assert.equal(d.rows.length >= 9, true);
});

test('one assessment shows its distribution and trend', async () => {
  const d = (await (await staff()).call('GET', `/admin/assessments/st5/duration?${range}`)).data;
  assert.equal(d.assessment.id, 'st5');
  assert.equal(d.summary.avgSeconds, 105);
  assert.equal(d.histogram.reduce((n: number, b: any) => n + b.count, 0), 6, 'only measured attempts are binned');
  assert.ok(d.histogram.every((b: any) => typeof b.label === 'string'));
  assert.equal(d.trend.length >= 1, true);
  const t = d.trend.find((x: any) => x.period === today);
  assert.equal(t.measured, 6); assert.equal(t.avgSeconds, 105);
  const small = (await (await staff()).call('GET', `/admin/assessments/phq9/duration?${range}`)).data;
  assert.equal(small.histogram, null); assert.equal(small.summary.avgSeconds, null);
  assert.equal((await (await staff()).call('GET', `/admin/assessments/nope/duration?${range}`)).status, 404);
});

test('insights name the most used, best completion, worst completion and the longest and shortest', async () => {
  const i = (await (await staff()).call('GET', `/admin/dashboard/assessment-insights?${range}`)).data;
  assert.equal(i.mostUsed.id, 'st5');
  assert.equal(i.highestCompletion.id, 'st5', 'phq9 finished every attempt but has too few attempts to be ranked');
  assert.equal(i.highestIncomplete.id, 'st5');
  assert.equal(i.longest.id, 'rq', 'rq finished today after 30 minutes'); assert.equal(i.shortest.id, 'st5');
});

test('invalid ranges are refused', async () => {
  const s = await staff();
  for (const q of ['from=2026-02-30&to=2026-03-01', 'from=2026-03-02&to=2026-03-01', 'from=9999-01-01&to=9999-01-02']) {
    assert.equal((await s.call('GET', `/admin/assessments/duration?${q}`)).status, 400, q);
  }
});

test('the report and its exports include duration', async () => {
  const s = await staff();
  const p = await s.call('GET', `/admin/reports/preview?type=duration&${range}`);
  assert.equal(p.status, 200);
  assert.ok(p.data.head.includes('เวลาเฉลี่ย (วินาที)') || p.data.head.some((h: string) => h.includes('เวลาเฉลี่ย')));
  const st = p.data.rows.find((r: any[]) => r[0] === 'ST-5');
  assert.ok(st, 'ST-5 row');
  for (const f of ['csv', 'xlsx', 'pdf']) {
    const cookie = [...s.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(`${base}/admin/reports/export?format=${f}&type=duration&${range}`, { headers: { cookie } });
    assert.equal(res.status, 200, f);
  }
});

test('time figures follow the completion time, so each attempt counts once in the range where it finished', async () => {
  const b = await staff();
  const rq = async (q: string) => (await b.call('GET', `/admin/assessments/duration?${q}`)).data.rows.find((r: any) => r.id === 'rq');
  const yesterday = new Date(Date.now() + 7 * 3600_000 - 86400_000).toISOString().slice(0, 10);
  const t = await rq(range);
  assert.equal(t.measured, 5, 'finished today');
  assert.equal(t.avgSeconds, 1800, '20 + 10 minutes elapsed');
  assert.equal(t.attempts, 0, 'none of them started today');
  const y = await rq(`from=${yesterday}&to=${yesterday}`);
  assert.equal(y.attempts, 5, 'started yesterday');
  assert.equal(y.measured, 0, 'not finished yesterday, so no time figure');
  assert.equal(y.avgSeconds, null);
  const both = await rq(`from=${yesterday}&to=${today}`);
  assert.equal(both.measured, 5, 'never counted twice');
  assert.equal(both.attempts, 5);
});
