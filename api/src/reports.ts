// Report builder shared by the admin preview and the CSV, Excel and PDF exports.
// Business logic is kept separate from HTTP handling; every query uses parameters and returns counts only.
// All timestamps are stored in UTC; Thai local periods are UTC+7.
import { db } from './db.ts';
import {
  assessmentStats, periodExpr, periodsBetween, riskStats, thaiToday, userStats,
  type Granularity, type Range
} from './analytics.ts';
import { type Level } from '../../shared/assessments.ts';
import { durationRows } from './duration.ts';

const OFFSET_MS = 7 * 3600_000;
const sqlDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const startUtc = (day: string) => sqlDate(new Date(Date.parse(day + 'T00:00:00Z') - OFFSET_MS));
const addDays = (day: string, n: number) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const LEVEL_TH: Record<string, string> = { good: 'ปกติ/ดี', mild: 'ควรเฝ้าระวัง', moderate: 'ควรดูแล', severe: 'เสี่ยงสูง' };

const count = async (sql: string, ...params: (string | number)[]) =>
  (await db.get(sql, ...params) as { n: number }).n;

export async function assessmentsAnalytics(r: Range, g: Granularity, assessmentId?: string) {
  const [usage, risk] = await Promise.all([assessmentStats(r, g), riskStats(r, g, assessmentId)]);
  const where = assessmentId ? 'AND assessment_id = ?' : '';
  const params = assessmentId ? [r.fromUtc, r.toUtc, assessmentId] : [r.fromUtc, r.toUtc];

  const [assessors, repeatAssessors, totalResults, repeatByAssessmentRows] = await Promise.all([
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM results WHERE created_at >= ? AND created_at < ? ${where}`, ...params),
    count(`SELECT COUNT(*) AS n FROM (SELECT user_id FROM results WHERE created_at >= ? AND created_at < ? ${where}
      GROUP BY user_id HAVING COUNT(*) >= 2) AS repeat_users`, ...params),
    count(`SELECT COUNT(*) AS n FROM results WHERE created_at >= ? AND created_at < ? ${where}`, ...params),
    db.all(`SELECT assessment_id AS id, COUNT(*) AS n FROM (SELECT user_id, assessment_id FROM results
      WHERE created_at >= ? AND created_at < ? GROUP BY user_id, assessment_id HAVING COUNT(*) >= 2) AS repeats
      GROUP BY assessment_id`, r.fromUtc, r.toUtc).then((rows) => rows as { id: string; n: number }[])
  ]);
  const repeatByAssessment = new Map(repeatByAssessmentRows.map((x) => [x.id, x.n]));

  const p = periodExpr(g, 'started_at');
  const startedRows = await db.all(`SELECT ${p} AS k, COUNT(*) AS n FROM assessment_attempts
      WHERE started_at >= ? AND started_at < ? ${where} GROUP BY k`, ...params) as { k: string; n: number }[];
  const startedMap = new Map(startedRows.map((x) => [x.k, x.n]));

  const rows = usage.rows.filter((row) => !assessmentId || row.id === assessmentId).map((row) => {
    const repeatUsers = repeatByAssessment.get(row.id) ?? 0;
    const levels = risk.perAssessment.find((x) => x.id === row.id);
    return {
      ...row,
      repeatUsers,
      repeatRate: row.completedUsers > 0 ? repeatUsers / row.completedUsers : null,
      levels: levels?.bands ?? [],
      n: levels?.n ?? null,
      careRate: levels?.careRate ?? null
    };
  });

  const byAssessment = risk.perAssessment;
  return {
    range: { from: r.from, to: r.to },
    granularity: g,
    minGroupSize: risk.minGroupSize,
    assessmentId: assessmentId ?? null,
    rows,
    trend: usage.trend.map((t) => {
      const completed = assessmentId
        ? t.counts[assessmentId] ?? 0
        : Object.values(t.counts).reduce((s, n) => s + n, 0);
      return { period: t.period, started: startedMap.get(t.period) ?? 0, completed, byAssessment: t.counts };
    }),
    levels: risk.levels,
    levelTotal: risk.total,
    ranking: risk.ranking,
    crisis: risk.crisis,
    repeat: {
      assessors,
      repeatAssessors,
      repeatRate: assessors > 0 ? repeatAssessors / assessors : null,
      totalResults,
      resultsPerAssessor: assessors > 0 ? totalResults / assessors : null
    }
  };
}

/** New/cumulative users by period plus usage statistics (all from aggregate queries). */
export async function usersSeries(r: Range, g: Granularity) {
  const [stats, before, newRows] = await Promise.all([
    userStats(r, g),
    count(`SELECT COUNT(*) AS n FROM users WHERE legacy_staff = 0 AND created_at < ?`, r.fromUtc),
    db.all(`SELECT ${periodExpr(g, 'created_at')} AS k, COUNT(*) AS n FROM users
      WHERE legacy_staff = 0 AND created_at >= ? AND created_at < ? GROUP BY k`, r.fromUtc, r.toUtc).then((rows) => rows as { k: string; n: number }[])
  ]);
  const newMap = new Map(newRows.map((x) => [x.k, x.n]));
  let cumulative = before;
  const series = stats.series.map((s) => {
    cumulative += newMap.get(s.period) ?? 0;
    return {
      period: s.period,
      newUsers: newMap.get(s.period) ?? 0,
      cumulativeUsers: cumulative,
      activeUsers: s.visitors,
      assessors: s.assessors,
      visits: s.visits
    };
  });

  const [assessors, assessments] = await Promise.all([
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM results WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc),
    count(`SELECT COUNT(*) AS n FROM results WHERE created_at >= ? AND created_at < ?`, r.fromUtc, r.toUtc)
  ]);
  return {
    range: { from: r.from, to: r.to },
    granularity: g,
    trackingStartedAt: stats.trackingStartedAt,
    totals: {
      ...stats.totals,
      assessorsInRange: assessors,
      assessmentsInRange: assessments,
      assessmentsPerAssessor: assessors > 0 ? assessments / assessors : null
    },
    series,
    usage: { hours: stats.hours, peakHour: stats.peakHour, devices: stats.devices }
  };
}

export type ReportType = 'usage' | 'assessments' | 'risk' | 'duration';
const pct = (n: number | null) => n === null ? null : `${(n * 100).toFixed(1)}%`;
const levelLabel = (level: Level) => LEVEL_TH[level] ?? level;

/** Report summary and paginated table rows; the CSV, Excel and PDF exports use the same builder. */
export async function buildReport(r: Range, g: Granularity, type: ReportType, assessmentId: string | undefined,
  page = 1, limit = 50, all = false) {
  let head: string[];
  let allRows: (string | number | null)[][];
  let summary: Record<string, string | number | null>;

  if (type === 'usage') {
    const u = await usersSeries(r, g);
    head = ['ช่วงเวลา', 'การเข้าใช้ (ครั้ง)', 'โปรไฟล์ที่เข้าใช้', 'โปรไฟล์ที่ทำแบบประเมิน', 'โปรไฟล์ใหม่', 'ผู้ใช้งานสะสม'];
    allRows = u.series.map((s) => [s.period, s.visits, s.activeUsers, s.assessors, s.newUsers, s.cumulativeUsers]);
    summary = {
      ประเภทรายงาน: 'การใช้งานระบบ',
      ผู้ใช้งานสะสม: u.totals.registered,
      ผู้ใช้งานใหม่: u.totals.newInRange,
      ผู้เข้าใช้: u.totals.active,
      การเข้าใช้: u.series.reduce((s, x) => s + x.visits, 0),
      ทำแบบประเมิน: u.totals.assessmentsInRange
    };
  } else if (type === 'assessments') {
    const a = await assessmentsAnalytics(r, g, assessmentId);
    head = ['รหัส', 'ชื่อแบบประเมิน', 'สถานะ', 'เริ่มทำ', 'สำเร็จ', 'ผู้ทำไม่ซ้ำ', 'ผู้ทำซ้ำ', 'อัตราทำซ้ำ', 'อัตราสำเร็จ'];
    allRows = a.rows.map((x) => [x.code, x.name, x.status === 'standard' ? 'มาตรฐาน' : 'ฉบับทดลอง',
      x.started, x.completed, x.completedUsers, x.repeatUsers, pct(x.repeatRate), pct(x.completionRate)]);
    summary = {
      ประเภทรายงาน: 'สถิติแบบประเมิน',
      เริ่มทำ: a.rows.reduce((s, x) => s + x.started, 0),
      สำเร็จ: a.rows.reduce((s, x) => s + x.completed, 0),
      ผู้ทำไม่ซ้ำ: a.repeat.assessors,
      ผู้ทำซ้ำ: a.repeat.repeatAssessors,
      อัตราทำซ้ำ: pct(a.repeat.repeatRate)
    };
  } else if (type === 'duration') {
    let rows = await durationRows(r);
    if (assessmentId) rows = rows.filter((x) => x.id === assessmentId);
    head = ['รหัส', 'ชื่อแบบประเมิน', 'จำนวนครั้งที่ทำ', 'สำเร็จ', 'อัตราสำเร็จ', 'วัดเวลาได้ (ครั้ง)', 'เวลาเฉลี่ย (วินาที)', 'เวลาต่ำสุด (วินาที)', 'เวลาสูงสุด (วินาที)'];
    allRows = rows.map((x) => [x.code, x.name, x.attempts, x.completed, pct(x.completionRate), x.measured, x.avgSeconds, x.minSeconds, x.maxSeconds]);
    summary = {
      ประเภทรายงาน: 'ระยะเวลาการทำแบบประเมิน (Elapsed Duration)',
      ครั้งที่ทำ: rows.reduce((s, x) => s + x.attempts, 0),
      สำเร็จ: rows.reduce((s, x) => s + x.completed, 0),
      วัดเวลาได้: rows.reduce((s, x) => s + x.measured, 0),
      หมายเหตุ: 'เวลาที่ผ่านไปตั้งแต่เริ่มจนส่งคำตอบ ไม่ใช่เวลาที่ใช้งานจริง · ไม่นับครั้งที่ไม่สำเร็จ ไม่มีเวลาเริ่ม หรือเกิน 2 ชั่วโมง'
    };
  } else {
    const k = await assessmentsAnalytics(r, g, assessmentId);
    head = ['แบบประเมิน', 'สถานะ', 'ระดับผล', 'ช่วงคะแนน', 'กลุ่มสี', 'จำนวน', 'ร้อยละ', 'จำนวนผลทั้งหมด'];
    allRows = [];
    for (const a of k.rows) {
      for (const b of a.levels) {
        allRows.push([a.code, a.status === 'standard' ? 'มาตรฐาน' : 'ฉบับทดลอง', b.label, b.range,
          levelLabel(b.level), b.count, b.count === null ? null : pct(b.pct), a.n]);
      }
    }
    summary = {
      ประเภทรายงาน: 'ภาพรวมระดับผลการประเมิน (คัดกรอง)',
      ผลทั้งหมด: k.levelTotal,
      ระดับ: k.levels.map((l) => `${levelLabel(l.level)} ${l.count === null ? '<5' : l.count}`).join(', '),
      หมายเหตุ: 'ข้อมูลคัดกรองตามเกณฑ์ของแบบประเมิน ไม่ใช่การวินิจฉัยโรค'
    };
  }

  const total = allRows.length;
  const size = Math.min(100, Math.max(1, limit));
  const pageNo = Math.max(1, page);
  return {
    type,
    range: { from: r.from, to: r.to },
    granularity: g,
    assessmentId: assessmentId ?? null,
    summary,
    total,
    page: pageNo,
    limit: size,
    head,
    rows: all ? allRows : allRows.slice((pageNo - 1) * size, pageNo * size)
  };
}

/** UTF-8 BOM CSV with safe cell escaping so Excel opens Thai text correctly. */
export function toCsv(head: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return '<5';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
