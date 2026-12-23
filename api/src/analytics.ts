// Aggregate-only analytics for the admin dashboard.
// Every function returns counts, never rows about a single person.
// All timestamps are stored in UTC; periods are grouped in Thai time (UTC+7).
import { db, transaction } from './db.ts';
import { ASSESSMENTS, bandsFor, type Level } from '../../shared/assessments.ts';

export const LEVELS: Level[] = ['good', 'mild', 'moderate', 'severe'];
/** Levels that the interpretation bands mark as needing care (the two worst tiers). */
export const CARE_LEVELS: Level[] = ['moderate', 'severe'];

const ABANDON_HOURS = 24;

export type Granularity = 'day' | 'month' | 'year';

export interface Range {
  from: string; // YYYY-MM-DD, Thai local date, inclusive
  to: string; // YYYY-MM-DD, Thai local date, inclusive
  fromUtc: string; // DATETIME, inclusive
  toUtc: string; // DATETIME, exclusive
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const sqlDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

/** Today's date in Thailand as YYYY-MM-DD. */
export function thaiToday(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Start of a Thai local day, as a UTC DATETIME. */
function thaiDayStartUtc(date: string): string {
  return sqlDate(new Date(Date.parse(date + 'T00:00:00Z') - 7 * 3600_000));
}

/** Parses ?from=&to= (Thai dates). Defaults to the last 30 days including today. Returns an error string when invalid. */
export function parseRange(q: Record<string, unknown>): Range | string {
  const today = thaiToday();
  const from = typeof q.from === 'string' && q.from ? q.from : addDays(today, -29);
  const to = typeof q.to === 'string' && q.to ? q.to : today;
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) ||
      addDays(from, 0) !== from || addDays(to, 0) !== to) {
    return 'รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)';
  }
  // Past year 9999 date strings turn into "+010000…", which sorts before every real date and never ends a loop.
  if (from < '2000-01-01' || to > '2100-12-31') return 'วันที่ต้องอยู่ระหว่างปี 2000 ถึง 2100';
  if (from > to) return 'วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด';
  if (Date.parse(to) - Date.parse(from) > 5 * 366 * 86400_000) return 'ช่วงเวลาต้องไม่เกิน 5 ปี';
  return { from, to, fromUtc: thaiDayStartUtc(from), toUtc: thaiDayStartUtc(addDays(to, 1)) };
}

export async function minGroupSize(): Promise<number> {
  const row = await db.get(`SELECT value FROM app_settings WHERE app_settings.key = 'min_group_size'`) as { value: string } | undefined;
  const n = Number(row?.value);
  return Number.isInteger(n) && n >= 5 ? n : 5;
}

export async function trackingStartedAt(): Promise<string | null> {
  const row = await db.get(`SELECT value FROM app_settings WHERE app_settings.key = 'tracking_started_at'`) as { value: string } | undefined;
  return row ? row.value.replace(' ', 'T') + 'Z' : null;
}

/** Small-cell suppression: counts between 1 and (min-1) become null so a tiny group cannot be singled out. */
export function suppress(n: number, min: number): number | null {
  return n > 0 && n < min ? null : n;
}

/**
 * Suppresses small cells in a group whose total is shown. If only one cell were hidden, it could be recovered as
 * total − (shown cells), so the smallest other non-zero cell is hidden as well (secondary suppression).
 */
export function suppressGroup(counts: number[], min: number): (number | null)[] {
  const out = counts.map((c) => suppress(c, min));
  if (out.filter((v) => v === null).length === 1) {
    let pick = -1;
    out.forEach((v, i) => { if (v !== null && v > 0 && (pick < 0 || v < (out[pick] as number))) pick = i; });
    if (pick >= 0) out[pick] = null;
  }
  return out;
}

export function periodExpr(g: Granularity, col: string): string {
  const fmt = g === 'day' ? '%Y-%m-%d' : g === 'month' ? '%Y-%m' : '%Y';
  return `DATE_FORMAT(${col} + INTERVAL 7 HOUR, '${fmt}')`;
}

/** Every period key between from and to, so charts have no gaps. */
export function periodsBetween(r: Range, g: Granularity): string[] {
  const out: string[] = [];
  if (g === 'day') {
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d);
  } else if (g === 'month') {
    let [y, m] = r.from.slice(0, 7).split('-').map(Number);
    const end = r.to.slice(0, 7);
    for (;;) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      out.push(key);
      if (key >= end) break;
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  } else {
    for (let y = Number(r.from.slice(0, 4)); y <= Number(r.to.slice(0, 4)); y++) out.push(String(y));
  }
  return out;
}

const count = async (sql: string, ...params: (string | number)[]) =>
  (await db.get(sql, ...params) as { n: number }).n;

const abandonCutoff = () => sqlDate(new Date(Date.now() - ABANDON_HOURS * 3600_000));

export async function enabledMap(): Promise<Record<string, boolean>> {
  const rows = await db.all('SELECT assessment_id, enabled FROM assessment_settings') as { assessment_id: string; enabled: number }[];
  const map: Record<string, boolean> = {};
  for (const a of ASSESSMENTS) map[a.id] = true;
  for (const r of rows) map[r.assessment_id] = r.enabled === 1;
  return map;
}

export async function isAssessmentEnabled(id: string): Promise<boolean> {
  return (await enabledMap())[id] ?? false;
}

// ---------------------------------------------------------------------------
// Overview

export async function overview(r: Range) {
  const today = thaiToday();
  const todayRange = { fromUtc: thaiDayStartUtc(today), toUtc: thaiDayStartUtc(addDays(today, 1)) };
  const monthStart = today.slice(0, 8) + '01';
  const monthRange = { fromUtc: thaiDayStartUtc(monthStart), toUtc: todayRange.toUtc };
  const cutoff = abandonCutoff();
  const enabled = await enabledMap();

  const started = await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE started_at >= ? AND started_at < ?`, r.fromUtc, r.toUtc);
  const completedAttempts = await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE started_at >= ? AND started_at < ? AND completed_at IS NOT NULL`, r.fromUtc, r.toUtc);
  const incomplete = await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE started_at >= ? AND started_at < ? AND completed_at IS NULL AND started_at < ?`, r.fromUtc, r.toUtc, cutoff);

  return {
    range: { from: r.from, to: r.to },
    trackingStartedAt: await trackingStartedAt(),
    users: {
      total: await count(`SELECT COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at < ?`, r.toUtc),
      newInRange: await count(`SELECT COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc),
      activeInRange: await count(`SELECT COUNT(DISTINCT user_id) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc),
      assessorsInRange: await count(`SELECT COUNT(DISTINCT user_id) AS n FROM results WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc)
    },
    visits: {
      inRange: await count(`SELECT COUNT(*) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc),
      today: await count(`SELECT COUNT(*) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, todayRange.fromUtc, todayRange.toUtc),
      visitorsToday: await count(`SELECT COUNT(DISTINCT user_id) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, todayRange.fromUtc, todayRange.toUtc),
      thisMonth: await count(`SELECT COUNT(*) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, monthRange.fromUtc, monthRange.toUtc),
      visitorsThisMonth: await count(`SELECT COUNT(DISTINCT user_id) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, monthRange.fromUtc, monthRange.toUtc)
    },
    assessments: {
      started,
      completed: await count(`SELECT COUNT(*) AS n FROM results WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc),
      completedOfStarted: completedAttempts,
      incomplete,
      inProgress: started - completedAttempts - incomplete,
      completionRate: started > 0 ? completedAttempts / started : null,
      enabled: Object.values(enabled).filter(Boolean).length,
      total: ASSESSMENTS.length,
      standard: ASSESSMENTS.filter((a) => a.status === 'standard').length,
      draft: ASSESSMENTS.filter((a) => a.status === 'draft').length
    }
  };
}

// ---------------------------------------------------------------------------
// Users & usage

export async function userStats(r: Range, g: Granularity) {
  const p = periodExpr(g, 'created_at');
  const keyed = async (sql: string) => {
    const map = new Map<string, number>();
    for (const row of await db.all(sql, r.fromUtc, r.toUtc) as { k: string; n: number }[]) map.set(row.k, row.n);
    return map;
  };
  const visits = await keyed(`SELECT ${p} AS k, COUNT(*) AS n FROM usage_events WHERE created_at >= ? AND created_at < ? GROUP BY k`);
  const visitors = await keyed(`SELECT ${p} AS k, COUNT(DISTINCT user_id) AS n FROM usage_events WHERE created_at >= ? AND created_at < ? GROUP BY k`);
  const assessors = await keyed(`SELECT ${p} AS k, COUNT(DISTINCT user_id) AS n FROM results WHERE created_at >= ? AND created_at < ? GROUP BY k`);
  const newUsers = await keyed(`SELECT ${p} AS k, COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at >= ? AND created_at < ? GROUP BY k`);

  const series = periodsBetween(r, g).map((k) => ({
    period: k,
    visits: visits.get(k) ?? 0,
    visitors: visitors.get(k) ?? 0,
    assessors: assessors.get(k) ?? 0,
    newUsers: newUsers.get(k) ?? 0
  }));

  const hours = Array.from({ length: 24 }, () => 0);
  for (const row of await db.all(`SELECT CAST(DATE_FORMAT(created_at + INTERVAL 7 HOUR, '%H') AS UNSIGNED) AS h, COUNT(*) AS n
      FROM usage_events WHERE created_at >= ? AND created_at < ? GROUP BY h`, r.fromUtc, r.toUtc) as { h: number; n: number }[]) {
    hours[row.h] = row.n;
  }

  const devices: Record<string, number> = { mobile: 0, tablet: 0, desktop: 0, unknown: 0 };
  for (const row of await db.all(`SELECT COALESCE(device, 'unknown') AS d, COUNT(*) AS n FROM usage_events
      WHERE created_at >= ? AND created_at < ? GROUP BY d`, r.fromUtc, r.toUtc) as { d: string; n: number }[]) {
    devices[row.d in devices ? row.d : 'unknown'] += row.n;
  }

  // Active = at least one visit in range. Returning = visits on 2+ different Thai days in range.
  const active = await count(`SELECT COUNT(DISTINCT user_id) AS n FROM usage_events WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc);
  const returning = await count(`SELECT COUNT(*) AS n FROM (
      SELECT user_id FROM usage_events WHERE created_at >= ? AND created_at < ?
      GROUP BY user_id HAVING COUNT(DISTINCT DATE_FORMAT(created_at + INTERVAL 7 HOUR, '%Y-%m-%d')) >= 2) AS returning_users`, r.fromUtc, r.toUtc);
  const newInRange = await count(`SELECT COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc);

  const peakHour = hours.some((n) => n > 0) ? hours.indexOf(Math.max(...hours)) : null;

  return {
    range: { from: r.from, to: r.to },
    granularity: g,
    trackingStartedAt: await trackingStartedAt(),
    totals: {
      registered: await count(`SELECT COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at < ?`, r.toUtc),
      newInRange,
      active,
      returning,
      returnRate: active > 0 ? returning / active : null
    },
    series,
    hours,
    peakHour,
    devices
  };
}

// ---------------------------------------------------------------------------
// Assessment usage

export async function assessmentStats(r: Range, g: Granularity) {
  const enabled = await enabledMap();
  const cutoff = abandonCutoff();
  const rows = await Promise.all(ASSESSMENTS.map(async (a) => {
    const started = await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE assessment_id = ? AND started_at >= ? AND started_at < ?`, a.id, r.fromUtc, r.toUtc);
    const completedOfStarted = await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE assessment_id = ? AND started_at >= ? AND started_at < ? AND completed_at IS NOT NULL`, a.id, r.fromUtc, r.toUtc);
    const incomplete = await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE assessment_id = ? AND started_at >= ? AND started_at < ? AND completed_at IS NULL AND started_at < ?`, a.id, r.fromUtc, r.toUtc, cutoff);
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      status: a.status,
      enabled: enabled[a.id],
      items: a.items.length,
      minutes: a.minutes,
      started,
      completed: await count(`SELECT COUNT(*) AS n FROM results WHERE assessment_id = ? AND created_at >= ? AND created_at < ?`, a.id, r.fromUtc, r.toUtc),
      completedUsers: await count(`SELECT COUNT(DISTINCT user_id) AS n FROM results WHERE assessment_id = ? AND created_at >= ? AND created_at < ?`, a.id, r.fromUtc, r.toUtc),
      completedOfStarted,
      incomplete,
      inProgress: started - completedOfStarted - incomplete,
      completionRate: started > 0 ? completedOfStarted / started : null
    };
  }));

  const p = periodExpr(g, 'created_at');
  const trendMap = new Map<string, Record<string, number>>();
  for (const row of await db.all(`SELECT ${p} AS k, assessment_id AS id, COUNT(*) AS n FROM results
      WHERE created_at >= ? AND created_at < ? GROUP BY k, assessment_id`, r.fromUtc, r.toUtc) as { k: string; id: string; n: number }[]) {
    const m = trendMap.get(row.k) ?? {};
    m[row.id] = row.n;
    trendMap.set(row.k, m);
  }
  const trend = periodsBetween(r, g).map((k) => ({ period: k, counts: trendMap.get(k) ?? {} }));

  const used = rows.filter((x) => x.enabled);
  const byCompleted = [...used].sort((a, b) => b.completed - a.completed);
  return {
    range: { from: r.from, to: r.to },
    granularity: g,
    trackingStartedAt: await trackingStartedAt(),
    rows,
    trend,
    mostUsed: byCompleted[0]?.completed ? byCompleted[0].id : null,
    leastUsed: byCompleted.length ? byCompleted[byCompleted.length - 1].id : null
  };
}

// ---------------------------------------------------------------------------
// Risk (screening level) distribution — completed results only

interface BandSummary { label: string; level: Level; range: string; count: number | null; pct: number | null }

function bandRanges(id: string): { label: string; level: Level; range: string }[] {
  const a = ASSESSMENTS.find((x) => x.id === id)!;
  const male = bandsFor(a, 'male');
  if (!a.bandsBySex) return male.map((b) => ({ label: b.label, level: b.level, range: `${b.min}–${b.max}` }));
  const female = bandsFor(a, 'female');
  return male.map((b, i) => ({ label: b.label, level: b.level, range: `ชาย ${b.min}–${b.max} / หญิง ${female[i].min}–${female[i].max}` }));
}

export async function riskStats(r: Range, g: Granularity, assessmentId?: string) {
  const min = await minGroupSize();
  const ids = assessmentId ? [assessmentId] : ASSESSMENTS.map((a) => a.id);
  const placeholders = ids.map(() => '?').join(',');

  const perAssessment = await Promise.all(ids.map(async (id) => {
    const a = ASSESSMENTS.find((x) => x.id === id)!;
    const counts = new Map<string, number>();
    for (const row of await db.all(`SELECT band_label AS label, COUNT(*) AS n FROM results
        WHERE assessment_id = ? AND created_at >= ? AND created_at < ? GROUP BY band_label`, id, r.fromUtc, r.toUtc) as { label: string; n: number }[]) {
      counts.set(row.label, row.n);
    }
    const n = [...counts.values()].reduce((s, v) => s + v, 0);
    const hidden = n > 0 && n < min;
    const ranges = bandRanges(id);
    const raw = ranges.map((b) => counts.get(b.label) ?? 0);
    const shown = hidden ? raw.map(() => null) : suppressGroup(raw, min);
    const bands: BandSummary[] = ranges.map((b, i) => ({ ...b, count: shown[i], pct: shown[i] === null || n === 0 ? null : raw[i] / n }));
    const care = ranges.reduce((s, b, i) => s + (CARE_LEVELS.includes(b.level) ? raw[i] : 0), 0);
    // The care share would let a hidden band be recomputed, so it is withheld whenever any band is hidden.
    const anyHidden = shown.some((v) => v === null);
    return {
      id, code: a.code, name: a.name, status: a.status, direction: a.direction,
      n: hidden ? null : n,
      bands,
      careCount: anyHidden ? null : care,
      careRate: anyHidden || n === 0 ? null : care / n
    };
  }));

  const levelCounts: Record<Level, number> = { good: 0, mild: 0, moderate: 0, severe: 0 };
  for (const row of await db.all(`SELECT level, COUNT(*) AS n FROM results WHERE assessment_id IN (${placeholders})
      AND created_at >= ? AND created_at < ? GROUP BY level`, ...ids, r.fromUtc, r.toUtc) as { level: Level; n: number }[]) {
    levelCounts[row.level] = row.n;
  }
  const total = LEVELS.reduce((s, l) => s + levelCounts[l], 0);
  const levelShown = total > 0 && total < min ? LEVELS.map(() => null) : suppressGroup(LEVELS.map((l) => levelCounts[l]), min);
  const levels = LEVELS.map((l, i) => {
    const c = levelShown[i];
    return { level: l, count: c, pct: c === null || total === 0 ? null : levelCounts[l] / total };
  });

  // Trend: share of results in the care levels, per period and per assessment.
  const p = periodExpr(g, 'created_at');
  const trendRows = await db.all(`SELECT ${p} AS k, assessment_id AS id, COUNT(*) AS n,
      SUM(CASE WHEN level IN ('moderate','severe') THEN 1 ELSE 0 END) AS care
      FROM results WHERE assessment_id IN (${placeholders}) AND created_at >= ? AND created_at < ?
      GROUP BY k, assessment_id`, ...ids, r.fromUtc, r.toUtc) as { k: string; id: string; n: number; care: number }[];
  const trendMap = new Map<string, Record<string, { n: number | null; careRate: number | null }>>();
  for (const row of trendRows) {
    const m = trendMap.get(row.k) ?? {};
    // Hide the period if it has too few results, or if the care group itself is a small cell.
    const ok = row.n >= min && suppress(row.care, min) !== null && suppress(row.n - row.care, min) !== null;
    m[row.id] = { n: row.n >= min ? row.n : null, careRate: ok ? row.care / row.n : null };
    trendMap.set(row.k, m);
  }
  const trend = periodsBetween(r, g).map((k) => ({ period: k, byAssessment: trendMap.get(k) ?? {} }));

  // Ranking needs enough results to be meaningful.
  const RANK_MIN = 30;
  const ranking = perAssessment
    .filter((x) => x.n !== null && x.n >= RANK_MIN && x.careRate !== null)
    .sort((a, b) => (b.careRate ?? 0) - (a.careRate ?? 0))
    .map((x) => ({ id: x.id, code: x.code, careRate: x.careRate, n: x.n }));

  const crisis = await count(`SELECT COUNT(*) AS n FROM results WHERE crisis = 1 AND created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc);

  return {
    range: { from: r.from, to: r.to },
    granularity: g,
    minGroupSize: min,
    rankMin: RANK_MIN,
    total: suppress(total, min),
    levels,
    perAssessment,
    trend,
    ranking,
    crisis: suppress(crisis, min)
  };
}

// ---------------------------------------------------------------------------
// Recent activity (aggregate)

export async function activity() {
  const min = await minGroupSize();
  const since = (h: number) => sqlDate(new Date(Date.now() - h * 3600_000));
  // No names or addresses: role changes keep their detail in the audit table only.
  const events = await db.all(`SELECT action, CASE WHEN action IN ('set_role', 'set_role_cli', 'create_staff_cli') OR action LIKE 'staff\\_%' THEN NULL ELSE detail END AS detail,
      created_at FROM admin_audit ORDER BY created_at DESC, id DESC LIMIT 10`) as
    { action: string; detail: string | null; created_at: string }[];
  return {
    completed24h: await count(`SELECT COUNT(*) AS n FROM results WHERE created_at >= ?`, since(24)),
    started24h: await count(`SELECT COUNT(*) AS n FROM assessment_attempts WHERE started_at >= ?`, since(24)),
    newUsers24h: await count(`SELECT COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at >= ?`, since(24)),
    visits24h: await count(`SELECT COUNT(*) AS n FROM usage_events WHERE created_at >= ?`, since(24)),
    crisis7d: suppress(await count(`SELECT COUNT(*) AS n FROM results WHERE crisis = 1 AND created_at >= ?`, since(24 * 7)), min),
    adminEvents: events.map((e) => ({ action: e.action, detail: e.detail, at: e.created_at.replace(' ', 'T') + 'Z' }))
  };
}

// ---------------------------------------------------------------------------
// Event recording

export function deviceClass(userAgent: string | undefined): 'mobile' | 'tablet' | 'desktop' | null {
  if (!userAgent) return null;
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/.test(ua)) return 'mobile';
  return 'desktop';
}

/** Records a visit at most once per 30 minutes per user, so page focus/refresh does not inflate counts. */
export async function recordVisit(userId: number, userAgent: string | undefined, type: 'login' | 'visit', tx?: typeof db): Promise<void> {
  if (!tx) return transaction<void>((connection) => recordVisit(userId, userAgent, type, connection));
  await tx.get('SELECT id FROM users WHERE id = ? FOR UPDATE', userId);
  if (type === 'visit') {
    const recent = await tx.get(`SELECT 1 FROM usage_events WHERE user_id = ? AND created_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE LIMIT 1`, userId);
    if (recent) return;
  }
  await tx.run(`INSERT INTO usage_events (user_id, type, device) VALUES (?, ?, ?)`, userId, type, deviceClass(userAgent));
}

/** Records a staff action. The actor is an account name, or 'system' for the shared environment password; never a password or an address. */
export async function audit(action: string, detail?: string, tx = db, actor: string = 'system') {
  await tx.run(`INSERT INTO admin_audit (admin_id, action, detail, actor) VALUES (NULL, ?, ?, ?)`, action, detail ?? null, actor);
}
