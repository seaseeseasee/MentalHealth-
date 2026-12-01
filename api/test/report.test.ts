// The three dashboard reports. Time is passed in explicitly so month and year boundaries are exact.
// All periods are Asia/Bangkok (UTC+7) calendar months and years.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tempDir } from './helpers.ts';

process.env.DB_PATH = join(tempDir('mindease-report-'), 'report.db');
const { touchVisit, recordAccess, yearReport } = await import('../src/reporting.ts');
const { db } = await import('../src/db.ts');

const at = (iso: string) => new Date(iso); // always written with +07:00 below
const NOW = at('2027-02-15T12:00:00+07:00');

beforeEach(() => {
  db.exec('DELETE FROM access_days; DELETE FROM visit_rounds; DELETE FROM results; DELETE FROM users;');
  db.prepare(`UPDATE app_settings SET value = '2026-10-20 00:00:00' WHERE key = 'stats_started_at'`).run();
});

function newProfile(): number {
  return Number(db.prepare(`INSERT INTO users (avatar, consent_at, age_range, gender) VALUES ('{}', datetime('now'), '20-29', 'female')`).run().lastInsertRowid);
}
function submit(browserKey: string, userId: number, assessmentId: string, gender: string, iso: string) {
  db.prepare(`INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label, created_at, browser_key, profile_gender)
              VALUES (?, ?, '[]', 0, 15, 'good', 'x', ?, ?, ?)`)
    .run(userId, assessmentId, new Date(iso).toISOString().slice(0, 19).replace('T', ' '), browserKey, gender);
}
const month = (r: ReturnType<typeof yearReport>, key: string) => r.months.find((m) => m.key === key)!;

test('a browser active in two months counts once in each month and once in the year', () => {
  const u = newProfile();
  for (const iso of ['2026-11-03T09:00:00+07:00', '2026-11-20T09:00:00+07:00', '2026-12-05T09:00:00+07:00']) {
    recordAccess({ browserKey: 'b1', userId: u, gender: 'female', now: at(iso) });
  }
  const r = yearReport(2026, NOW);
  assert.equal(month(r, '2026-11').access!.total, 1);
  assert.equal(month(r, '2026-12').access!.total, 1);
  assert.equal(r.total.access!.total, 1, 'the year is counted directly, not summed from months');
  assert.deepEqual(r.total.access!.byGender, { female: 1, male: 0, diverse: 0, unspecified: 0 });
});

test('when sex changes inside a period the latest access event wins', () => {
  const u = newProfile();
  recordAccess({ browserKey: 'b1', userId: u, gender: 'female', now: at('2026-11-03T09:00:00+07:00') });
  recordAccess({ browserKey: 'b1', userId: u, gender: 'male', now: at('2026-11-03T09:05:00+07:00') });
  recordAccess({ browserKey: 'b1', userId: u, gender: 'unspecified', now: at('2026-12-01T09:00:00+07:00') });
  const r = yearReport(2026, NOW);
  assert.deepEqual(month(r, '2026-11').access!.byGender, { female: 0, male: 1, diverse: 0, unspecified: 0 });
  assert.deepEqual(r.total.access!.byGender, { female: 0, male: 0, diverse: 0, unspecified: 1 });
});

test('month and year ends follow Thai time', () => {
  const u = newProfile();
  recordAccess({ browserKey: 'late', userId: u, gender: 'female', now: at('2026-11-30T23:59:59+07:00') });
  recordAccess({ browserKey: 'early', userId: u, gender: 'male', now: at('2026-12-01T00:00:00+07:00') });
  recordAccess({ browserKey: 'newyear', userId: u, gender: 'male', now: at('2027-01-01T00:30:00+07:00') }); // still 31 Dec in UTC
  submit('late', u, 'st5', 'female', '2026-12-31T23:59:59+07:00');
  submit('newyear', u, 'st5', 'male', '2027-01-01T00:00:00+07:00');
  touchVisit({ token: undefined, entered: false, now: at('2026-12-31T23:59:00+07:00') });

  const y26 = yearReport(2026, NOW);
  const y27 = yearReport(2027, NOW);
  assert.deepEqual(month(y26, '2026-11').access!.byGender, { female: 1, male: 0, diverse: 0, unspecified: 0 });
  assert.deepEqual(month(y26, '2026-12').access!.byGender, { female: 0, male: 1, diverse: 0, unspecified: 0 });
  assert.equal(y26.total.access!.total, 2);
  assert.equal(y27.total.access!.total, 1);
  const st5 = (p: typeof y26.total) => p.assessments!.find((a) => a.id === 'st5')!.total;
  assert.equal(st5(month(y26, '2026-12')), 1);
  assert.equal(st5(month(y27, '2027-01')), 1);
  assert.equal(month(y26, '2026-12').visits!.unconverted, 1);
  assert.equal(month(y27, '2027-01').visits!.unconverted, 0);
});

test('a repeated assessment counts once per browser per period; different assessments count separately', () => {
  const u = newProfile();
  submit('b1', u, 'st5', 'female', '2026-11-02T10:00:00+07:00');
  submit('b1', u, 'st5', 'female', '2026-11-03T10:00:00+07:00');
  submit('b1', u, 'st5', 'male', '2026-12-03T10:00:00+07:00'); // latest sex for the year
  submit('b1', u, 'phq9', 'female', '2026-11-04T10:00:00+07:00');
  submit('b2', u, 'st5', 'female', '2026-11-05T10:00:00+07:00');

  const r = yearReport(2026, NOW);
  const row = (p: typeof r.total, id: string) => p.assessments!.find((a) => a.id === id)!;
  assert.equal(r.total.assessments!.length, 9, 'every assessment from shared/assessments.ts has a row');
  assert.equal(row(month(r, '2026-11'), 'st5').total, 2);
  assert.equal(row(month(r, '2026-12'), 'st5').total, 1);
  assert.deepEqual(row(r.total, 'st5').byGender, { female: 1, male: 1, diverse: 0, unspecified: 0 });
  assert.equal(row(r.total, 'phq9').total, 1);
  assert.equal(row(r.total, 'eq').total, 0);
});

test('refreshing inside one visit counts once; 30 idle minutes starts a new visit', () => {
  const start = at('2026-11-10T10:00:00+07:00').getTime();
  const min = (n: number) => new Date(start + n * 60_000);
  const first = touchVisit({ token: undefined, entered: false, now: min(0) });
  for (const n of [1, 5, 29, 55, 84]) { // each gap is under 30 minutes, so the visit keeps sliding
    assert.equal(touchVisit({ token: first, entered: false, now: min(n) }), first);
  }
  assert.equal(month(yearReport(2026, NOW), '2026-11').visits!.unconverted, 1);
  const second = touchVisit({ token: first, entered: false, now: min(84 + 31) });
  assert.notEqual(second, first);
  assert.equal(month(yearReport(2026, NOW), '2026-11').visits!.unconverted, 2);
});

test('a visit leaves the count once the form is completed in it, and a returning session never enters it', () => {
  const t = (iso: string) => at(iso);
  const v = touchVisit({ token: undefined, entered: false, now: t('2026-11-10T10:00:00+07:00') });
  assert.equal(month(yearReport(2026, NOW), '2026-11').visits!.unconverted, 1);
  touchVisit({ token: v, entered: true, now: t('2026-11-10T10:02:00+07:00') });
  assert.equal(month(yearReport(2026, NOW), '2026-11').visits!.unconverted, 0);
  // Ending the session later in the same visit does not put it back.
  touchVisit({ token: v, entered: false, now: t('2026-11-10T10:03:00+07:00') });
  touchVisit({ token: undefined, entered: true, now: t('2026-11-11T10:00:00+07:00') });
  assert.equal(month(yearReport(2026, NOW), '2026-11').visits!.unconverted, 0);
});

test('a visit is filed under the month it started in', () => {
  const v = touchVisit({ token: undefined, entered: false, now: at('2026-11-30T23:50:00+07:00') });
  touchVisit({ token: v, entered: false, now: at('2026-12-01T00:10:00+07:00') });
  const r = yearReport(2026, NOW);
  assert.equal(month(r, '2026-11').visits!.unconverted, 1);
  assert.equal(month(r, '2026-12').visits!.unconverted, 0);
});

test('periods before collection began or in the future carry no numbers instead of zero', () => {
  const r = yearReport(2026, at('2026-11-15T12:00:00+07:00'));
  assert.equal(r.statsStartedAt, '2026-10-20T00:00:00Z');
  assert.deepEqual(
    [month(r, '2026-09').coverage, month(r, '2026-10').coverage, month(r, '2026-11').coverage, month(r, '2026-12').coverage],
    ['none', 'partial', 'full', 'future']
  );
  assert.equal(month(r, '2026-09').access, null);
  assert.equal(month(r, '2026-09').assessments, null);
  assert.equal(month(r, '2026-09').visits, null);
  assert.equal(month(r, '2026-11').access!.total, 0);
  assert.equal(r.total.coverage, 'partial');
  assert.equal(yearReport(2025, NOW).total.coverage, 'none');
  assert.equal(yearReport(2025, NOW).total.access, null);
});

test('results saved before the new statistics began are not counted', () => {
  const u = newProfile();
  db.prepare(`INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label, created_at)
              VALUES (?, 'st5', '[]', 0, 15, 'good', 'x', '2026-11-05 00:00:00')`).run(u);
  assert.equal(yearReport(2026, NOW).total.assessments!.find((a) => a.id === 'st5')!.total, 0);
});

test('deleting a profile removes it from the report', () => {
  const u = newProfile();
  recordAccess({ browserKey: 'b1', userId: u, gender: 'female', now: at('2026-11-03T09:00:00+07:00') });
  submit('b1', u, 'st5', 'female', '2026-11-03T09:00:00+07:00');
  db.prepare('DELETE FROM users WHERE id = ?').run(u);
  const r = yearReport(2026, NOW);
  assert.equal(r.total.access!.total, 0);
  assert.equal(r.total.assessments!.find((a) => a.id === 'st5')!.total, 0);
});

test('small groups in the assessment table are hidden so no one can be singled out', () => {
  const u = newProfile();
  const many = (assessment: string, gender: string, n: number) => {
    for (let i = 0; i < n; i++) submit(`${assessment}-${gender}-${i}`, u, assessment, gender, '2026-11-02T10:00:00+07:00');
  };
  many('st5', 'female', 9);
  many('st5', 'male', 6);
  many('st5', 'diverse', 1); // would be 16 − 15 if hidden alone
  many('phq9', 'male', 3); // the whole row is below the minimum

  const r = yearReport(2026, NOW, 5);
  assert.equal(r.minGroupSize, 5);
  const row = (id: string) => r.total.assessments!.find((a) => a.id === id)!;
  assert.deepEqual(row('st5').byGender, { female: 9, male: null, diverse: null, unspecified: 0 });
  assert.equal(row('st5').total, 16);
  assert.deepEqual(row('phq9').byGender, { female: null, male: null, diverse: null, unspecified: null });
  assert.equal(row('phq9').total, null);
  assert.equal(row('eq').total, 0, 'nobody at all is shown as 0, not hidden');
});
