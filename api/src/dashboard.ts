// Aggregate figures for the admin dashboard, and anonymous visit tracking.
// All periods are Asia/Bangkok (UTC+7, no daylight saving). Nothing here returns a row about one person.
import { db, transaction } from './db.ts';
import { randomToken, sha256 } from './password.ts';
import { ASSESSMENTS } from '../../shared/assessments.ts';
import { GENDERS, type Gender } from '../../shared/profile.ts';

export const VISIT_IDLE_MINUTES = 30;
const DEFAULT_RETENTION_DAYS = 400; // a little over a year, so year-on-year comparison stays possible
const MIN_RETENTION_DAYS = 90;

export function retentionDays(): number {
  const n = Number(process.env.ANALYTICS_RETENTION_DAYS);
  return Number.isInteger(n) && n >= MIN_RETENTION_DAYS ? n : DEFAULT_RETENTION_DAYS;
}

const OFFSET_MS = 7 * 3600_000;

const sqlTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const thaiDay = (d: Date) => new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 10);
const startOfDayUtc = (day: string) => sqlTime(new Date(Date.parse(day + 'T00:00:00Z') - OFFSET_MS));
const nextDay = (day: string) => new Date(Date.parse(day + 'T00:00:00Z') + 86400_000).toISOString().slice(0, 10);
const bounds = (from: string, to: string): [string, string] => [startOfDayUtc(from), startOfDayUtc(nextDay(to))];

// ---------------------------------------------------------------------------
// Small groups

/**
 * Hides cells between 1 and min−1. The last column is each row's total and the last row each column's total;
 * whenever a row or column would have exactly one hidden entry (recoverable by subtraction) another is hidden too.
 */
export function suppressMatrix(matrix: number[][], min: number): (number | null)[][] {
  const hidden = matrix.map((row) => row.map((v) => min > 0 && v > 0 && v < min));
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  const lines: [number, number][][] = [
    ...matrix.map((_, r) => Array.from({ length: cols }, (_, c) => [r, c] as [number, number])),
    ...(rows > 1 ? Array.from({ length: cols }, (_, c) => matrix.map((_, r) => [r, c] as [number, number])) : [])
  ];
  let changed = min > 0;
  while (changed) {
    changed = false;
    for (const line of lines) {
      if (line.filter(([r, c]) => hidden[r][c]).length !== 1) continue;
      const open = line.filter(([r, c]) => !hidden[r][c]);
      const parts = open.filter(([r, c]) => !(r === line.at(-1)![0] && c === line.at(-1)![1]) && matrix[r][c] > 0)
        .sort(([a, b], [x, y]) => matrix[a][b] - matrix[x][y]);
      const pick = parts[0] ?? open.at(-1);
      if (!pick) continue;
      hidden[pick[0]][pick[1]] = true;
      changed = true;
    }
  }
  return matrix.map((row, r) => row.map((v, c) => (hidden[r][c] ? null : v)));
}

const small = (n: number, min: number) => (min > 0 && n > 0 && n < min ? null : n);

// ---------------------------------------------------------------------------
// Visits

/** Whether `token` belongs to a visit that has not timed out. */
export async function isOpenVisit(token: string | undefined, now = new Date(), tx = db): Promise<boolean> {
  if (!token) return false;
  const cutoff = sqlTime(new Date(now.getTime() - VISIT_IDLE_MINUTES * 60_000));
  return await tx.get('SELECT 1 FROM visits WHERE token_hash = ? AND last_seen_at > ?', sha256(token), cutoff) !== undefined;
}

/**
 * Continues the visit behind `token`, or starts a new one when it is missing or idle for 30 minutes.
 * `registered` only ever turns on. Returns the token to keep in the visit cookie.
 */
export async function touchVisit({ token, visitorKey, registered, now = new Date() }:
  { token: string | undefined; visitorKey: string; registered: boolean; now?: Date }, tx = db): Promise<string> {
  if (token) {
    const cutoff = sqlTime(new Date(now.getTime() - VISIT_IDLE_MINUTES * 60_000));
    const kept = (await tx.run(`UPDATE visits SET last_seen_at = ?, registered = GREATEST(registered, ?)
        WHERE token_hash = ? AND last_seen_at > ?`, sqlTime(now), registered ? 1 : 0, sha256(token), cutoff)).affectedRows;
    if (kept) return token;
  }
  const fresh = randomToken();
  await tx.run('INSERT INTO visits (token_hash, visitor_hash, started_at, last_seen_at, registered) VALUES (?, ?, ?, ?, ?)', sha256(fresh), visitorKey, sqlTime(now), sqlTime(now), registered ? 1 : 0);
  return fresh;
}

const VISIT_TOTALS = `COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS unique_visitors,
  COALESCE(SUM(registered), 0) AS registered_visits,
  COUNT(DISTINCT CASE WHEN registered = 1 THEN visitor_hash END) AS registered_visitors`;
type Totals = { visits: number; unique_visitors: number; registered_visits: number; registered_visitors: number };

/** Replaces visit rows older than the retention period by monthly totals, and drops old usage events. */
export async function purgeAnalytics(days = retentionDays(), now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - days * 86400_000);
  const firstKept = thaiDay(cutoff).slice(0, 7); // whole months before this one are archived
  const month = `DATE_FORMAT(started_at + INTERVAL 7 HOUR, '%Y-%m')`;
  await transaction(async (db) => {
    await db.run(`INSERT INTO visit_monthly (month, visits, unique_visitors, registered_visits, registered_visitors)
        SELECT ${month} AS m, ${VISIT_TOTALS} FROM visits WHERE ${month} < ? GROUP BY m ON DUPLICATE KEY UPDATE visits = visit_monthly.visits`, firstKept);
    await db.run(`DELETE FROM visits WHERE ${month} < ?`, firstKept);
    await db.run('DELETE FROM usage_events WHERE created_at < ?', sqlTime(cutoff));
  });
}

function summarize(t: Totals | null) {
  if (!t) return { visits: null, uniqueVisitors: null, registeredVisits: null, registeredVisitors: null, unregisteredVisitors: null, conversionRate: null };
  return {
    visits: t.visits,
    uniqueVisitors: t.unique_visitors,
    registeredVisits: t.registered_visits,
    registeredVisitors: t.registered_visitors,
    unregisteredVisitors: t.unique_visitors - t.registered_visitors,
    conversionRate: t.unique_visitors ? t.registered_visitors / t.unique_visitors : null
  };
}

const rawTotals = async (from: string, to: string) =>
  await db.get(`SELECT ${VISIT_TOTALS} FROM visits WHERE started_at >= ? AND started_at < ?`, ...bounds(from, to)) as Totals;

function periodList(from: string, to: string, granularity: 'day' | 'month'): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = nextDay(d)) {
    const key = granularity === 'day' ? d : d.slice(0, 7);
    if (out.at(-1) !== key) out.push(key);
  }
  return out;
}

const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

export async function visitorsReport({ from, to }: { from: string; to: string }, now = new Date()) {
  const startedAt = (await db.get(`SELECT value FROM app_settings WHERE app_settings.key = 'stats_started_at'`) as { value: string }).value.replace(' ', 'T') + 'Z';
  const firstDay = thaiDay(new Date(startedAt));
  const today = thaiDay(now);
  const granularity: 'day' | 'month' = (Date.parse(to) - Date.parse(from)) / 86400_000 < 62 ? 'day' : 'month';
  const archive = new Map((await db.all('SELECT * FROM visit_monthly WHERE month >= ? AND month <= ?', from.slice(0, 7), to.slice(0, 7)) as
    (Totals & { month: string })[]).map((r) => [r.month, r]));

  const format = granularity === 'day' ? '%Y-%m-%d' : '%Y-%m';
  const grouped = await db.all(`SELECT DATE_FORMAT(started_at + INTERVAL 7 HOUR, '${format}') AS period,
    ${VISIT_TOTALS} FROM visits WHERE started_at >= ? AND started_at < ? GROUP BY period`,
    ...bounds(from, to)) as (Totals & { period: string })[];
  const live = new Map(grouped.map(row => [row.period, row]));
  const series = periodList(from, to, granularity).map((period) => {
    const outside = granularity === 'day'
      ? period < firstDay || period > today
      : period < firstDay.slice(0, 7) || period > today.slice(0, 7);
    let totals: Totals | null = null;
    if (granularity === 'month' && archive.has(period)) totals = archive.get(period)!;
    else if (!outside && !archive.has(period.slice(0, 7))) {
      totals = live.get(period) ?? { visits: 0, unique_visitors: 0, registered_visits: 0, registered_visitors: 0 };
    }
    const s = summarize(totals);
    return { period, visits: s.visits, uniqueVisitors: s.uniqueVisitors, registeredVisitors: s.registeredVisitors, unregisteredVisitors: s.unregisteredVisitors };
  });

  let summary: Record<keyof ReturnType<typeof summarize>, number | null>;
  if (!archive.size) {
    summary = summarize(to < firstDay || from > today ? null : await rawTotals(from, to));
  } else {
    // Archived months exist only as totals: they can be added up, but distinct browsers across months cannot.
    const raw = await rawTotals(from, to);
    const whole = [...archive.keys()].every((m) => from <= m + '-01' && to >= monthEnd(m));
    const single = archive.size === 1 && from.slice(0, 7) === to.slice(0, 7) && raw.visits === 0;
    if (!whole) summary = summarize(null);
    else if (single) summary = summarize([...archive.values()][0]);
    else {
      const sum = (key: 'visits' | 'registered_visits') => [...archive.values()].reduce((s, r) => s + r[key], raw[key]);
      summary = { ...summarize(null), visits: sum('visits'), registeredVisits: sum('registered_visits') };
    }
  }

  return { range: { from, to }, granularity, startedAt, retentionDays: retentionDays(), archived: archive.size > 0, summary, series };
}

// ---------------------------------------------------------------------------
// Registered users

export type GenderKey = Gender | 'unknown';
const GENDER_COLUMNS: { id: GenderKey; label: string }[] = [...GENDERS, { id: 'unknown', label: 'ไม่มีข้อมูล (บัญชีเดิม)' }];
type ByGender = Partial<Record<GenderKey, number | null>>;

export async function usersReport({ year, month, gender }: { year: number; month?: number; gender?: GenderKey }, min: number, now = new Date()) {
  const genders = gender ? GENDER_COLUMNS.filter((g) => g.id === gender) : GENDER_COLUMNS;
  const rows = (await db.all(`SELECT DATE_FORMAT(created_at + INTERVAL 7 HOUR, '%Y-%m') AS ym, COALESCE(gender, 'unknown') AS g, COUNT(*) AS n
      FROM users WHERE legacy_staff = 0 GROUP BY ym, g`) as { ym: string; g: GenderKey; n: number }[])
    .filter((r) => genders.some((c) => c.id === r.g));
  const add = (match: (r: { ym: string; g: GenderKey }) => boolean) => rows.reduce((s, r) => (match(r) ? s + r.n : s), 0);

  const keys = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const matrix = keys.map((ym) => [...genders.map((g) => add((r) => r.ym === ym && r.g === g.id)), add((r) => r.ym === ym)]);
  matrix.push(matrix[0].map((_, c) => matrix.reduce((s, row) => s + row[c], 0)));
  const shown = suppressMatrix(matrix, min);
  const byGender = (row: (number | null)[]) => Object.fromEntries(genders.map((g, i) => [g.id, row[i]])) as ByGender;
  const thisMonth = thaiDay(now).slice(0, 7);
  const months = keys.map((ym, i) => ({ month: ym, future: ym > thisMonth, byGender: byGender(shown[i]), total: shown[i].at(-1)! }));

  const years = rows.map((r) => Number(r.ym.slice(0, 4)));
  const current = Number(thisMonth.slice(0, 4));
  const first = Math.min(current, ...years);
  const last = Math.max(current, ...years);
  const allYears = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const yearCounts = allYears.map((y) => add((r) => r.ym.startsWith(String(y))));
  const total = add(() => true);
  const yearShown = suppressMatrix([[...yearCounts, total]], min)[0];

  return {
    year,
    availableYears: [...allYears].reverse(),
    genders,
    minGroupSize: min,
    total: yearShown.at(-1)!,
    months: month ? [months[month - 1]] : months,
    yearTotal: { byGender: byGender(shown[12]), total: shown[12].at(-1)! },
    yearly: allYears.map((y, i) => ({ year: y, total: yearShown[i] }))
  };
}

// ---------------------------------------------------------------------------
// Assessments: unique users and attempts (completed submissions)

export async function assessmentsReport({ from, to, assessmentId, gender }:
  { from: string; to: string; assessmentId?: string; gender?: GenderKey }, min: number) {
  const genders = gender ? GENDER_COLUMNS.filter((g) => g.id === gender) : GENDER_COLUMNS;
  const [fromUtc, toUtc] = bounds(from, to);
  // One row per user and assessment in the period, with the gender of that user's latest submission of it.
  const perUser = await db.all(`SELECT assessment_id AS id, user_id AS user, gender, attempts FROM (
      SELECT r.assessment_id, r.user_id, COALESCE(r.profile_gender, u.gender, 'unknown') AS gender,
        ROW_NUMBER() OVER (PARTITION BY r.assessment_id, r.user_id ORDER BY r.created_at DESC, r.id DESC) AS rn,
        COUNT(*) OVER (PARTITION BY r.assessment_id, r.user_id) AS attempts
      FROM results r JOIN users u ON u.id = r.user_id WHERE r.created_at >= ? AND r.created_at < ?
    ) AS ranked WHERE rn = 1`, fromUtc, toUtc) as { id: string; user: number; gender: GenderKey; attempts: number }[];
  const used = perUser.filter((r) => genders.some((g) => g.id === r.gender) && (!assessmentId || r.id === assessmentId));
  const attemptsOf = (list: typeof used) => list.reduce((s, r) => s + r.attempts, 0);

  const rows = ASSESSMENTS.filter((a) => !assessmentId || a.id === assessmentId).map((a) => {
    const mine = used.filter((r) => r.id === a.id);
    const counts = genders.map((g) => mine.filter((r) => r.gender === g.id).length);
    const shown = suppressMatrix([[...counts, mine.length]], min)[0];
    const uniqueUsers = shown.at(-1)!;
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      byGender: Object.fromEntries(genders.map((g, i) => [g.id, shown[i]])) as ByGender,
      uniqueUsers,
      attempts: uniqueUsers === null ? null : attemptsOf(mine)
    };
  });
  const people = new Set(used.map((r) => r.user)).size;
  // With exactly one row hidden, total − shown rows would give its attempts back.
  const oneHidden = rows.filter((r) => r.attempts === null).length === 1;
  return {
    range: { from, to },
    genders,
    minGroupSize: min,
    rows,
    totals: { uniqueUsers: small(people, min), attempts: small(people, min) === null || oneHidden ? null : attemptsOf(used) }
  };
}

// ---------------------------------------------------------------------------

export async function overviewReport(min: number, now = new Date()) {
  const today = thaiDay(now);
  const users = await usersReport({ year: Number(today.slice(0, 4)) }, min, now);
  const assessments = await assessmentsReport({ from: '2000-01-01', to: today }, min);
  const from = thaiDay(new Date(now.getTime() - 29 * 86400_000));
  return {
    minGroupSize: min,
    users: { total: users.total, thisYear: users.yearTotal.total, thisMonth: users.months[Number(today.slice(5, 7)) - 1].total },
    assessments: assessments.totals,
    visitorsRange: { from, to: today },
    visitors: (await visitorsReport({ from, to: today }, now)).summary
  };
}
