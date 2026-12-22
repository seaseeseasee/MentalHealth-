// Public dashboard: anyone may read it, so it only ever returns aggregate figures.
// - no sign-in, no cookie, no tracking of the reader;
// - fixed periods only (no free date filters), so a reader cannot slice the data into tiny groups;
// - every count below the minimum group size is hidden (null), and so are shares that would reveal one;
// - nothing about a person is selected: no ids, no profile fields, no answers.
// Residual risk (documented in docs/dashboard.md): comparing two published periods can still reveal a small change.
import express from 'express';
import { db } from './db.ts';
import { countAttempt, isLimited } from './auth.ts';
import { minGroupSize, parseRange, periodExpr, periodsBetween, riskStats, suppress, thaiToday, type Granularity, type Range } from './analytics.ts';

export const publicDashboardRouter = express.Router();

const PERIODS = ['30d', '90d', '12m', 'all'] as const;
type Period = (typeof PERIODS)[number];
const MAX_REQUESTS = 240;
const CACHE_MS = 30_000;
const DAY = 86400_000;

const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

async function rangeFor(period: Period): Promise<{ range: Range; granularity: Granularity; previous: Range | null }> {
  const today = thaiToday();
  let from: string;
  if (period === '30d') from = addDays(today, -29);
  else if (period === '90d') from = addDays(today, -89);
  else if (period === '12m') {
    const d = new Date(Date.parse(today + 'T00:00:00Z'));
    from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11, 1)).toISOString().slice(0, 10);
  } else {
    const first = await db.get(`SELECT DATE_FORMAT(MIN(created_at) + INTERVAL 7 HOUR, '%Y-%m-%d') AS d FROM users WHERE legacy_staff = 0`) as { d: string | null };
    from = first.d && first.d > addDays(today, -5 * 365) ? first.d : addDays(today, -5 * 365);
    if (from < '2000-01-01') from = '2000-01-01';
  }
  const range = parseRange({ from, to: today });
  if (typeof range === 'string') throw new Error('range');
  const granularity: Granularity = period === '30d' ? 'day' : 'month';
  let previous: Range | null = null;
  if (period !== 'all') {
    const days = Math.round((Date.parse(range.to) - Date.parse(range.from)) / DAY) + 1;
    const prevTo = addDays(range.from, -1);
    const p = parseRange({ from: addDays(prevTo, -(days - 1)), to: prevTo });
    previous = typeof p === 'string' ? null : p;
  }
  return { range, granularity, previous };
}

const count = async (sql: string, ...params: (string | number)[]) => Number((await db.get(sql, ...params) as { n: number }).n);

async function figures(r: Range) {
  const row = await db.get(`SELECT
      (SELECT COUNT(*) FROM users WHERE legacy_staff = 0 AND created_at < ?) AS total_users,
      (SELECT COUNT(*) FROM users WHERE legacy_staff = 0 AND created_at >= ? AND created_at < ?) AS new_users,
      (SELECT COUNT(*) FROM results WHERE created_at < ?) AS total_assessments,
      (SELECT COUNT(*) FROM results WHERE created_at >= ? AND created_at < ?) AS assessments,
      (SELECT COUNT(DISTINCT user_id) FROM usage_events WHERE created_at >= ? AND created_at < ?) AS active_users,
      (SELECT COUNT(*) FROM assessment_attempts WHERE started_at >= ? AND started_at < ?) AS started,
      (SELECT COUNT(*) FROM assessment_attempts WHERE started_at >= ? AND started_at < ? AND completed_at IS NOT NULL) AS completed`,
    r.toUtc, r.fromUtc, r.toUtc, r.toUtc, r.fromUtc, r.toUtc, r.fromUtc, r.toUtc, r.fromUtc, r.toUtc, r.fromUtc, r.toUtc) as Record<string, number>;
  const n = (k: string) => Number(row[k]);
  return {
    totalUsers: n('total_users'), newUsers: n('new_users'), totalAssessments: n('total_assessments'), assessments: n('assessments'),
    activeUsers: n('active_users'), started: n('started'), completed: n('completed')
  };
}

const delta = (cur: number | null, prev: number | null) => (cur === null || prev === null || prev === 0 ? null : (cur - prev) / prev);

async function overview(period: Period) {
  const min = await minGroupSize();
  const { range, previous } = await rangeFor(period);
  const cur = await figures(range);
  const old = previous ? await figures(previous) : null;
  const show = (n: number) => suppress(n, min);
  const rate = (f: { started: number; completed: number } | null) => (f && f.started >= min ? f.completed / f.started : null);
  // A completion rate rests on the attempts that were started: too few of them and it is withheld.
  const card = (key: string, label: string, value: number | null, prev: number | null, unit?: 'pct') => ({
    key, label, value, previous: prev, delta: delta(value, prev), ...(unit ? { unit } : {})
  });
  const risk = await riskStats(range, 'month');
  return {
    period, range: { from: range.from, to: range.to }, generatedAt: new Date().toISOString(), minGroupSize: min,
    cards: [
      card('totalUsers', 'ผู้ใช้งานทั้งหมด', show(cur.totalUsers), old ? show(old.totalUsers) : null),
      card('newUsers', 'ผู้ใช้งานใหม่ในช่วงนี้', show(cur.newUsers), old ? show(old.newUsers) : null),
      card('totalAssessments', 'แบบประเมินที่ทำสำเร็จทั้งหมด', show(cur.totalAssessments), old ? show(old.totalAssessments) : null),
      card('assessments', 'แบบประเมินที่ทำสำเร็จในช่วงนี้', show(cur.assessments), old ? show(old.assessments) : null),
      card('activeUsers', 'ผู้เข้าใช้งานในช่วงนี้', show(cur.activeUsers), old ? show(old.activeUsers) : null),
      card('completionRate', 'อัตราการทำแบบประเมินจนสำเร็จ', rate(cur), rate(old), 'pct')
    ],
    levels: risk.levels,
    levelTotal: risk.total
  };
}

async function statistics(period: Period) {
  const { range } = await rangeFor(period);
  const risk = await riskStats(range, 'month');
  return {
    period, range: { from: range.from, to: range.to }, generatedAt: new Date().toISOString(), minGroupSize: risk.minGroupSize,
    assessments: risk.perAssessment.map((a) => ({
      id: a.id, code: a.code, name: a.name, status: a.status,
      completed: a.n, levels: a.bands, careRate: a.careRate
    }))
  };
}

async function trends(period: Period) {
  const min = await minGroupSize();
  const { range, granularity } = await rangeFor(period);
  const p = (col: string) => periodExpr(granularity, col);
  const users = await db.all(`SELECT ${p('created_at')} AS k, COUNT(*) AS n FROM users
      WHERE legacy_staff = 0 AND created_at >= ? AND created_at < ? GROUP BY k`, range.fromUtc, range.toUtc) as { k: string; n: number }[];
  const results = await db.all(`SELECT ${p('created_at')} AS k, COUNT(*) AS n FROM results
      WHERE created_at >= ? AND created_at < ? GROUP BY k`, range.fromUtc, range.toUtc) as { k: string; n: number }[];
  const u = new Map(users.map((x) => [x.k, Number(x.n)]));
  const r = new Map(results.map((x) => [x.k, Number(x.n)]));
  return {
    period, granularity, range: { from: range.from, to: range.to }, generatedAt: new Date().toISOString(), minGroupSize: min,
    series: periodsBetween(range, granularity).map((k) => ({ period: k, newUsers: suppress(u.get(k) ?? 0, min), assessments: suppress(r.get(k) ?? 0, min) }))
  };
}

// A short cache keeps a busy public page from running the same queries for every reader.
const cache = new Map<string, { at: number; body: unknown }>();
async function cached(kind: string, period: Period, build: (p: Period) => Promise<unknown>) {
  const key = `${kind}:${period}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.body;
  const body = await build(period);
  cache.set(key, { at: Date.now(), body });
  return body;
}

function limit(req: any, res: any, next: any) {
  const key = `dashboard:${req.ip}`;
  if (isLimited(key, MAX_REQUESTS)) return res.status(429).json({ error: 'คำขอมากเกินไป ลองใหม่อีกครั้งในภายหลัง' });
  countAttempt(key);
  next();
}

/** ?period= is one of the fixed values; absent or empty means 30d. */
function period(req: any, res: any, next: any) {
  const q = req.query.period;
  if (q === undefined || q === '') req.period = '30d';
  else if (typeof q === 'string' && (PERIODS as readonly string[]).includes(q)) req.period = q;
  else return res.status(400).json({ error: 'ช่วงเวลาไม่ถูกต้อง' });
  next();
}

publicDashboardRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'public, max-age=30'); next(); });
publicDashboardRouter.get('/overview', limit, period, async (req: any, res) => res.json(await cached('overview', req.period, overview)));
publicDashboardRouter.get('/statistics', limit, period, async (req: any, res) => res.json(await cached('statistics', req.period, statistics)));
publicDashboardRouter.get('/trends', limit, period, async (req: any, res) => res.json(await cached('trends', req.period, trends)));
