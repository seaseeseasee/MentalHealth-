// The three dashboard reports and the events behind them. Periods are Asia/Bangkok (UTC+7, no DST)
// calendar months and years. Only random keys, times, sex and assessment ids are involved.
import { db } from './db.ts';
import { randomToken, sha256 } from './password.ts';
import { ASSESSMENTS } from '../../shared/assessments.ts';
import { suppressGroup } from './analytics.ts';
import { GENDERS, type Gender } from '../../shared/profile.ts';

export const VISIT_IDLE_MINUTES = 30;
const OFFSET_MS = 7 * 3600_000;

/** UTC, with milliseconds, in SQLite's text form. */
const sqlTime = (d: Date) => d.toISOString().slice(0, 23).replace('T', ' ');
const thaiDay = (d: Date) => new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 10);
const idleCutoff = (now: Date) => sqlTime(new Date(now.getTime() - VISIT_IDLE_MINUTES * 60_000));

/** Continues the visit behind `token`, or starts a new one. Returns the token to keep in the cookie. */
export function touchVisit({ token, entered, now = new Date() }: { token: string | undefined; entered: boolean; now?: Date }): string {
  if (token) {
    const kept = db.prepare(`UPDATE visit_rounds SET last_seen_at = ?, entered = max(entered, ?)
        WHERE token_hash = ? AND last_seen_at > ?`).run(sqlTime(now), entered ? 1 : 0, sha256(token), idleCutoff(now)).changes;
    if (kept) return token;
  }
  const fresh = randomToken();
  db.prepare('INSERT INTO visit_rounds (token_hash, started_at, last_seen_at, entered) VALUES (?, ?, ?, ?)')
    .run(sha256(fresh), sqlTime(now), sqlTime(now), entered ? 1 : 0);
  return fresh;
}

/** A successful use of the app: one row per browser, profile and day, keeping the latest sex. */
export function recordAccess({ browserKey, userId, gender, now = new Date() }: { browserKey: string; userId: number; gender: string; now?: Date }): void {
  db.prepare(`INSERT INTO access_days (browser_key, day, user_id, gender, last_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(browser_key, day, user_id) DO UPDATE SET gender = excluded.gender, last_at = excluded.last_at`)
    .run(browserKey, thaiDay(now), userId, gender, sqlTime(now));
}

type Counts = Record<Gender, number>;
const emptyCounts = () => Object.fromEntries(GENDERS.map((g) => [g.id, 0])) as Counts;
const sum = (c: Counts) => Object.values(c).reduce((s, n) => s + n, 0);

type ShownCounts = Record<Gender, number | null>;

/**
 * Hides small cells (null) in one assessment's row, so "one person of this sex took this assessment" cannot be
 * read off. min = 0 means no hiding.
 */
function protect(counts: Counts, min: number): { byGender: ShownCounts; total: number | null } {
  const total = sum(counts);
  if (min <= 0) return { byGender: counts, total };
  const hideAll = total > 0 && total < min;
  const shown = suppressGroup(GENDERS.map((g) => counts[g.id]), min);
  return {
    byGender: Object.fromEntries(GENDERS.map((g, i) => [g.id, hideAll ? null : shown[i]])) as ShownCounts,
    total: hideAll ? null : total
  };
}

export type Coverage = 'none' | 'partial' | 'full' | 'future';

export interface PeriodReport {
  key: string; // 'YYYY-MM' or 'YYYY'
  coverage: Coverage; // none = before collection began; partial = collection began during the period
  ongoing: boolean;
  access: { byGender: Counts; total: number } | null;
  assessments: { id: string; code: string; name: string; byGender: ShownCounts; total: number | null }[] | null;
  visits: { unconverted: number; stillOpen: number } | null;
}

function periodReport(key: string, firstDay: Date, nextDay: Date, startedAt: Date, now: Date, min: number): PeriodReport {
  const from = new Date(firstDay.getTime() - OFFSET_MS);
  const to = new Date(nextDay.getTime() - OFFSET_MS);
  const coverage: Coverage = to <= startedAt ? 'none' : from > now ? 'future' : from < startedAt ? 'partial' : 'full';
  const base = { key, coverage, ongoing: from <= now && now < to };
  if (coverage === 'none' || coverage === 'future') return { ...base, access: null, assessments: null, visits: null };

  // Each browser once per period, with the sex of its latest access in that period.
  const accessBy = emptyCounts();
  for (const row of db.prepare(`SELECT gender, COUNT(*) AS n FROM (
        SELECT gender, ROW_NUMBER() OVER (PARTITION BY browser_key ORDER BY last_at DESC, rowid DESC) AS rn
        FROM access_days WHERE day >= ? AND day < ?
      ) WHERE rn = 1 GROUP BY gender`).all(firstDay.toISOString().slice(0, 10), nextDay.toISOString().slice(0, 10)) as { gender: Gender; n: number }[]) {
    accessBy[row.gender] = row.n;
  }

  // Each browser once per assessment per period, with the sex at its latest successful submission of it.
  const bounds = [from, to].map((d) => sqlTime(d).slice(0, 19));
  const byAssessment = new Map(ASSESSMENTS.map((a) => [a.id, emptyCounts()]));
  for (const row of db.prepare(`SELECT assessment_id AS id, profile_gender AS gender, COUNT(*) AS n FROM (
        SELECT assessment_id, profile_gender,
          ROW_NUMBER() OVER (PARTITION BY browser_key, assessment_id ORDER BY created_at DESC, id DESC) AS rn
        FROM results WHERE browser_key IS NOT NULL AND created_at >= ? AND created_at < ?
      ) WHERE rn = 1 GROUP BY assessment_id, profile_gender`).all(...bounds) as { id: string; gender: Gender; n: number }[]) {
    const counts = byAssessment.get(row.id);
    if (counts) counts[row.gender] = row.n;
  }

  // Visits are filed under the period they started in; ones still open can yet complete the form.
  const visits = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(last_seen_at > ?), 0) AS open
      FROM visit_rounds WHERE entered = 0 AND started_at >= ? AND started_at < ?`)
    .get(idleCutoff(now), ...bounds) as { n: number; open: number };

  return {
    ...base,
    access: { byGender: accessBy, total: sum(accessBy) },
    assessments: ASSESSMENTS.map((a) => ({ id: a.id, code: a.code, name: a.name, ...protect(byAssessment.get(a.id)!, min) })),
    visits: { unconverted: visits.n, stillOpen: visits.open }
  };
}

/** Every month of a year plus the year itself, each counted directly from the events. */
export function yearReport(year: number, now = new Date(), minGroup = 0) {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = 'stats_started_at'`).get() as { value: string };
  const statsStartedAt = row.value.replace(' ', 'T') + 'Z';
  const startedAt = new Date(statsStartedAt);
  const day = (m: number) => new Date(Date.UTC(year, m, 1));
  return {
    year,
    statsStartedAt,
    genders: GENDERS,
    minGroupSize: minGroup,
    months: Array.from({ length: 12 }, (_, m) =>
      periodReport(`${year}-${String(m + 1).padStart(2, '0')}`, day(m), day(m + 1), startedAt, now, minGroup)),
    total: periodReport(String(year), day(0), day(12), startedAt, now, minGroup)
  };
}
