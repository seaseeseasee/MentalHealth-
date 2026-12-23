// Assessment duration analytics.
// Duration = completed_at - started_at of an attempt. This is ELAPSED time (the page can sit open or be left and
// resumed within 24 hours), not active time, and it is always labelled that way.
// Only attempts that really finished count. An attempt is "measured" when the elapsed time is believable:
//  - under MIN_SECONDS the start was not recorded (results sent without an attempt are stored as started = completed)
//  - over MAX_SECONDS the page was left open or resumed much later, so the figure says nothing about the questionnaire
import { db } from './db.ts';
import { assessmentStats, minGroupSize, periodExpr, periodsBetween, suppress, type Granularity, type Range } from './analytics.ts';
import { ASSESSMENTS } from '../../shared/assessments.ts';

export const MIN_SECONDS = 3;
export const MAX_SECONDS = 2 * 3600;

/** Upper edges in seconds; the last bucket runs to MAX_SECONDS. */
const EDGES = [30, 60, 120, 180, 300, 600, 1800, MAX_SECONDS];
/** Short labels: they sit under chart columns. 30 -> "30 วิ", 120 -> "2 น." */
const unit = (sec: number) => (sec < 60 ? `${sec} วิ` : sec < 3600 ? `${sec / 60} น.` : `${sec / 3600} ชม.`);
export const BINS = EDGES.map((to, i) => {
  const from = i === 0 ? MIN_SECONDS : EDGES[i - 1];
  return { from, to, label: i === 0 ? `≤${unit(to)}` : i === EDGES.length - 1 ? `>${unit(from)}` : `${unit(from)}–${unit(to)}` };
});

const D = 'TIMESTAMPDIFF(SECOND, started_at, completed_at)';
const MEASURED = `completed_at IS NOT NULL AND result_id IS NOT NULL AND ${D} BETWEEN ${MIN_SECONDS} AND ${MAX_SECONDS}`;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const round = (v: number | null) => (v === null ? null : Math.round(v));

export async function durationRows(r: Range) {
  const min = await minGroupSize();
  // Attempts and the completion rate follow the start time. Time figures follow the completion time, so each
  // completed attempt is counted once, in the range where it finished.
  const S = 'started_at >= ? AND started_at < ?';
  const C = 'completed_at >= ? AND completed_at < ?';
  const M = `${MEASURED} AND ${C}`;
  const db_rows = await db.all(`SELECT assessment_id AS id,
      SUM(${S}) AS attempts,
      SUM(${S} AND completed_at IS NOT NULL) AS completed,
      SUM(${M}) AS measured,
      AVG(CASE WHEN ${M} THEN ${D} END) AS avg_s,
      MIN(CASE WHEN ${M} THEN ${D} END) AS min_s,
      MAX(CASE WHEN ${M} THEN ${D} END) AS max_s,
      SUM(completed_at IS NOT NULL AND ${C} AND ${D} < ${MIN_SECONDS}) AS unmeasured,
      SUM(completed_at IS NOT NULL AND ${C} AND ${D} > ${MAX_SECONDS}) AS abnormal
    FROM assessment_attempts WHERE (${S}) OR (${C}) GROUP BY assessment_id`,
    ...Array(10).fill([r.fromUtc, r.toUtc]).flat()) as Record<string, unknown>[];
  const by = new Map(db_rows.map((x) => [String(x.id), x]));
  return ASSESSMENTS.map((a) => {
    const x = by.get(a.id);
    const attempts = Number(x?.attempts ?? 0);
    const completed = Number(x?.completed ?? 0);
    const measured = Number(x?.measured ?? 0);
    const show = measured >= min;
    return {
      id: a.id, code: a.code, name: a.name, status: a.status,
      attempts, completed, completionRate: attempts > 0 ? completed / attempts : null,
      measured,
      avgSeconds: show ? round(n(x?.avg_s)) : null,
      minSeconds: show ? n(x?.min_s) : null,
      maxSeconds: show ? n(x?.max_s) : null,
      unmeasured: Number(x?.unmeasured ?? 0), abnormal: Number(x?.abnormal ?? 0)
    };
  });
}

export async function durationOverview(r: Range) {
  return {
    range: { from: r.from, to: r.to }, minGroupSize: await minGroupSize(), measure: 'elapsed' as const,
    note: 'เวลาที่ใช้ = เวลาที่ผ่านไปตั้งแต่เปิดแบบประเมินจนส่งคำตอบ (Elapsed) ไม่ใช่เวลาที่ใช้งานจริง · นับเฉพาะครั้งที่ทำสำเร็จและมีเวลาเริ่มบันทึกไว้ ไม่เกิน 2 ชั่วโมง',
    rows: await durationRows(r)
  };
}

export async function durationDetail(r: Range, id: string, g: Granularity) {
  const a = ASSESSMENTS.find((x) => x.id === id);
  if (!a) return null;
  const min = await minGroupSize();
  const row = (await durationRows(r)).find((x) => x.id === id)!;
  const show = row.measured >= min;

  let histogram: { label: string; from: number; to: number; count: number }[] | null = null;
  if (show) {
    const cases = BINS.map((b, i) => `SUM(CASE WHEN ${D} ${i === 0 ? '>=' : '>'} ${b.from} AND ${D} <= ${b.to} THEN 1 ELSE 0 END) AS b${i}`).join(', ');
    const h = await db.get(`SELECT ${cases} FROM assessment_attempts WHERE assessment_id = ? AND completed_at >= ? AND completed_at < ? AND ${MEASURED}`,
      id, r.fromUtc, r.toUtc) as Record<string, unknown>;
    histogram = BINS.map((b, i) => ({ ...b, count: Number(h[`b${i}`] ?? 0) }));
  }

  const t = await db.all(`SELECT ${periodExpr(g, 'started_at')} AS k, COUNT(*) AS attempts, SUM(completed_at IS NOT NULL) AS completed
    FROM assessment_attempts WHERE assessment_id = ? AND started_at >= ? AND started_at < ? GROUP BY k`, id, r.fromUtc, r.toUtc) as Record<string, unknown>[];
  const tc = await db.all(`SELECT ${periodExpr(g, 'completed_at')} AS k, COUNT(*) AS measured, AVG(${D}) AS avg_s
    FROM assessment_attempts WHERE assessment_id = ? AND completed_at >= ? AND completed_at < ? AND ${MEASURED} GROUP BY k`, id, r.fromUtc, r.toUtc) as Record<string, unknown>[];
  const tm = new Map(t.map((x) => [String(x.k), x]));
  const tcm = new Map(tc.map((x) => [String(x.k), x]));
  // A period with too few measured attempts shows no average, like the table.
  const trend = periodsBetween(r, g).map((period) => {
    const x = tm.get(period);
    const y = tcm.get(period);
    const measured = Number(y?.measured ?? 0);
    return {
      period, attempts: Number(x?.attempts ?? 0), completed: Number(x?.completed ?? 0), measured,
      avgSeconds: measured >= min ? round(n(y?.avg_s)) : null
    };
  });

  return {
    range: { from: r.from, to: r.to }, granularity: g, minGroupSize: min, measure: 'elapsed' as const,
    assessment: { id: a.id, code: a.code, name: a.name, status: a.status },
    summary: row, histogram, trend
  };
}

/** Which assessments stand out in the range. Needs a fair number of attempts so one run cannot decide it. */
export async function assessmentInsights(r: Range) {
  const [rows, usage] = await Promise.all([durationRows(r), assessmentStats(r, 'month')]);
  const min = await minGroupSize();
  const pick = <T,>(items: T[], score: (x: T) => number | null, dir: 'max' | 'min') => {
    let best: T | null = null; let bestScore = 0;
    for (const x of items) {
      const s = score(x);
      if (s === null) continue;
      if (best === null || (dir === 'max' ? s > bestScore : s < bestScore)) { best = x; bestScore = s; }
    }
    return best === null ? null : { ...best, value: bestScore };
  };
  const slim = (x: { id: string; code: string; name: string }) => ({ id: x.id, code: x.code, name: x.name });
  const eligible = rows.filter((x) => x.attempts >= min);
  const w = (x: ReturnType<typeof pick>) => (x ? { ...slim(x as never), value: x.value } : null);
  return {
    range: { from: r.from, to: r.to }, minGroupSize: min,
    mostUsed: w(pick(usage.rows, (x) => (x.completed > 0 ? x.completed : null), 'max')),
    highestCompletion: w(pick(eligible, (x) => x.completionRate, 'max')),
    highestIncomplete: w(pick(eligible, (x) => (x.completionRate === null ? null : 1 - x.completionRate), 'max')),
    longest: w(pick(rows, (x) => x.avgSeconds, 'max')),
    shortest: w(pick(rows, (x) => x.avgSeconds, 'min')),
    durations: rows.filter((x) => x.avgSeconds !== null).map((x) => ({ id: x.id, code: x.code, name: x.name, avgSeconds: x.avgSeconds }))
  };
}

export { suppress };
