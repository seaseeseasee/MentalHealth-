// Admin / analyst API. Every route requires a signed-in staff account;
// routes that change anything require the 'admin' role.
import express from 'express';
import { db, transaction } from './db.ts';
import {
  ADMIN_COOKIE, ADMIN_HOURS, staffForToken, staffRoleFor, createStaffSession, destroyStaffSession, isLimited, countAttempt
} from './auth.ts';
import { assessmentsReport, overviewReport, usersReport, visitorsReport, type GenderKey } from './dashboard.ts';
import {
  activity, assessmentStats, audit, minGroupSize, overview, parseRange, riskStats, thaiToday, userStats, type Granularity, type Range
} from './analytics.ts';
import { ASSESSMENTS } from '../../shared/assessments.ts';
import { isGender } from '../../shared/profile.ts';

async function requireStaff(req: any, res: any, next: any) {
  const staff = await staffForToken(req.cookies?.[ADMIN_COOKIE]);
  if (!staff) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่' });
  req.role = staff.role;
  next();
}

function requireAdminRole(req: any, res: any, next: any) {
  if (req.role !== 'admin') return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ' });
  next();
}

function granularity(q: any, fallback: Granularity): Granularity {
  return q.granularity === 'day' || q.granularity === 'month' || q.granularity === 'year' ? q.granularity : fallback;
}

/** Picks a sensible default: daily for ranges up to ~3 months, monthly up to ~3 years, yearly beyond. */
function autoGranularity(r: Range): Granularity {
  const days = (Date.parse(r.to) - Date.parse(r.from)) / 86400_000 + 1;
  return days <= 93 ? 'day' : days <= 1100 ? 'month' : 'year';
}

function withRange(handler: (r: Range, req: any, res: any) => void) {
  return async (req: any, res: any) => {
    const r = parseRange(req.query);
    if (typeof r === 'string') return res.status(400).json({ error: r });
    await handler(r, req, res);
  };
}

// ---- CSV ----
const LEVEL_TH: Record<string, string> = { good: 'ปกติ/ดี', mild: 'ควรเฝ้าระวัง', moderate: 'ควรดูแล', severe: 'เสี่ยงสูง' };

function csvCell(v: unknown, min: number): string {
  if (v === null || v === undefined) return '<' + min;
  const s = String(v);
  // Guard against spreadsheet formula injection.
  const safe = s.length > 1 && /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const pct = (x: number | null) => (x === null ? '-' : (x * 100).toFixed(1) + '%');

async function csv(title: string, r: Range, header: string[], rows: unknown[][]) {
  const min = await minGroupSize();
  const now = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
  const lines = [
    [title],
    ['วันที่จัดทำ', `${now} (เวลาประเทศไทย)`],
    ['ช่วงเวลาที่วิเคราะห์', `${r.from} ถึง ${r.to}`],
    ['หมายเหตุ', `ข้อมูลรวม ไม่ระบุตัวบุคคล · กลุ่มที่มีน้อยกว่า ${min} แสดงเป็น <${min} · ผลประเมินเป็นการคัดกรอง ไม่ใช่การวินิจฉัย`],
    [],
    header,
    ...rows
  ];
  return '﻿' + lines.map((l) => l.map((v) => csvCell(v, min)).join(',')).join('\r\n') + '\r\n';
}

export const adminRouter = express.Router();

// ---- Staff sign-in (the only routes that do not need a staff session) ----
const MAX_FAILED_SIGN_INS = 10;
/** Time and outcome only: never the password that was typed, and no address (nginx's access log has that). */
const logSignIn = (what: string) => console.log(`${new Date().toISOString()} staff sign-in ${what}`);

const cookieOptions = () => ({
  httpOnly: true, sameSite: 'strict' as const, secure: process.env.COOKIE_SECURE === 'true', path: '/api/admin'
});

adminRouter.post('/login', async (req, res) => {
  const key = `admin:${req.ip}`;
  if (isLimited(key, MAX_FAILED_SIGN_INS)) return res.status(429).json({ error: 'ลองใหม่อีกครั้งในภายหลัง' });
  const role = staffRoleFor(req.body?.password);
  if (!role) {
    countAttempt(key);
    logSignIn('failed');
    // Written once, when the lock starts; blocked requests are not logged, so they cannot flood the log.
    if (isLimited(key, MAX_FAILED_SIGN_INS)) logSignIn('locked for 15 minutes after repeated failures');
    return res.status(401).json({ error: 'รหัสผ่านไม่ถูกต้อง' });
  }
  logSignIn(`ok role=${role}`);
  res.cookie(ADMIN_COOKIE, await createStaffSession(role), { ...cookieOptions(), maxAge: ADMIN_HOURS * 3600_000 });
  res.json({ staff: { role } });
});

adminRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[ADMIN_COOKIE];
  if (token) await destroyStaffSession(token);
  res.clearCookie(ADMIN_COOKIE, cookieOptions());
  res.json({ ok: true });
});

adminRouter.use(requireStaff);

adminRouter.get('/me', async (req: any, res) => res.json({ staff: { role: req.role } }));

// ---- Dashboard: users, assessments, visitors ----
/** An optional whole number within bounds; null means the input is invalid. */
function whole(value: unknown, min: number, max: number): number | undefined | null {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^\d{1,4}$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

/** ?year=&month= or ?from=&to= as a Thai date range. */
function dashboardRange(q: Record<string, unknown>): { from: string; to: string } | string {
  const year = whole(q.year, 2000, 2100);
  const month = whole(q.month, 1, 12);
  if (year === null || month === null) return 'ปีหรือเดือนไม่ถูกต้อง';
  if (year !== undefined) {
    const from = `${year}-${String(month ?? 1).padStart(2, '0')}-01`;
    const to = new Date(Date.UTC(year, month ?? 12, 0)).toISOString().slice(0, 10);
    return { from, to };
  }
  const range = parseRange(q);
  return typeof range === 'string' ? range : { from: range.from, to: range.to };
}

const genderFilter = (value: unknown): GenderKey | undefined | null =>
  value === undefined || value === '' ? undefined : isGender(value) || value === 'unknown' ? value : null;

adminRouter.get('/dashboard/overview', async (_req, res) => res.json(await overviewReport(await minGroupSize())));

adminRouter.get('/dashboard/users', async (req, res) => {
  const year = whole(req.query.year, 2000, 2100);
  const month = whole(req.query.month, 1, 12);
  const gender = genderFilter(req.query.gender);
  if (year === null || month === null || gender === null) return res.status(400).json({ error: 'ตัวกรองไม่ถูกต้อง' });
  res.json(await usersReport({ year: year ?? Number(thaiToday().slice(0, 4)), month, gender }, await minGroupSize()));
});

adminRouter.get('/dashboard/assessments', async (req, res) => {
  const range = dashboardRange(req.query);
  const gender = genderFilter(req.query.gender);
  const id = req.query.assessmentId === undefined || req.query.assessmentId === '' ? undefined : req.query.assessmentId;
  if (typeof range === 'string') return res.status(400).json({ error: range });
  if (gender === null || (id !== undefined && !ASSESSMENTS.some((a) => a.id === id))) return res.status(400).json({ error: 'ตัวกรองไม่ถูกต้อง' });
  res.json(await assessmentsReport({ ...range, assessmentId: id as string | undefined, gender }, await minGroupSize()));
});

adminRouter.get('/dashboard/visitors', async (req, res) => {
  const range = dashboardRange(req.query);
  if (typeof range === 'string') return res.status(400).json({ error: range });
  res.json(await visitorsReport(range));
});

adminRouter.get('/overview', withRange(async (r, _req, res) => res.json(await overview(r))));

adminRouter.get('/users', withRange(async (r, req, res) => res.json(await userStats(r, granularity(req.query, autoGranularity(r))))));

adminRouter.get('/assessments', withRange(async (r, req, res) => res.json(await assessmentStats(r, granularity(req.query, autoGranularity(r))))));

adminRouter.get('/risk', withRange(async (r, req, res) => {
  const id = typeof req.query.assessmentId === 'string' && req.query.assessmentId ? req.query.assessmentId : undefined;
  if (id && !ASSESSMENTS.some((a) => a.id === id)) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  res.json(await riskStats(r, granularity(req.query, autoGranularity(r) === 'day' ? 'month' : autoGranularity(r)), id));
}));

adminRouter.get('/activity', async (_req, res) => res.json(await activity()));

adminRouter.get('/reports/:type', withRange(async (r, req, res) => {
  const type = String(req.params.type).replace(/\.csv$/, '');
  let body: string;
  if (type === 'usage') {
    const g = granularity(req.query, autoGranularity(r));
    const u = await userStats(r, g);
    body = await csv('รายงานการใช้งานระบบ', r, ['ช่วงเวลา', 'จำนวนการเข้าใช้', 'โปรไฟล์ที่เข้าใช้', 'โปรไฟล์ที่ทำแบบประเมิน', 'โปรไฟล์ใหม่'],
      u.series.map((s) => [s.period, s.visits, s.visitors, s.assessors, s.newUsers]));
  } else if (type === 'assessments') {
    const a = await assessmentStats(r, 'month');
    body = await csv('รายงานสถิติแบบประเมิน', r, ['รหัส', 'ชื่อแบบประเมิน', 'สถานะ', 'เริ่มทำ', 'สำเร็จ', 'โปรไฟล์ที่ทำสำเร็จ', 'ไม่สำเร็จ (เกิน 24 ชม.)', 'กำลังทำ', 'อัตราสำเร็จ'],
      a.rows.map((x) => [x.code, x.name, x.status === 'standard' ? 'มาตรฐาน' : 'ฉบับทดลอง', x.started, x.completed, x.completedUsers, x.incomplete, x.inProgress, pct(x.completionRate)]));
  } else if (type === 'risk') {
    const k = await riskStats(r, 'month');
    const rows: unknown[][] = [];
    for (const a of k.perAssessment) {
      for (const b of a.bands) rows.push([a.code, a.status === 'standard' ? 'มาตรฐาน' : 'ฉบับทดลอง', b.label, b.range, LEVEL_TH[b.level], b.count, b.count === null ? null : pct(b.pct), a.n]);
    }
    body = await csv('รายงานภาพรวมระดับผลการประเมิน (คัดกรอง)', r, ['แบบประเมิน', 'สถานะ', 'ระดับผล', 'ช่วงคะแนน', 'กลุ่มสี', 'จำนวน', 'ร้อยละ', 'จำนวนผลทั้งหมด'], rows);
  } else {
    return res.status(404).json({ error: 'ไม่พบรายงาน' });
  }
  await audit('export_csv', `${type} ${r.from}..${r.to}`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="mindease-${type}-${r.from}-${r.to}.csv"`);
  res.send(body);
}));

/** The client calls this when an admin prints a report, so printing is audited like CSV export. */
adminRouter.post('/reports/printed', async (req: any, res) => {
  const type = typeof req.body?.type === 'string' ? req.body.type.slice(0, 40) : 'unknown';
  await audit('print_report', type);
  res.json({ ok: true });
});

// ---- Assessment availability ----
adminRouter.get('/assessment-settings', async (_req, res) => {
  const rows = await db.all('SELECT assessment_id, enabled FROM assessment_settings') as { assessment_id: string; enabled: number }[];
  const map = new Map(rows.map((r) => [r.assessment_id, r.enabled === 1]));
  res.json({
    assessments: ASSESSMENTS.map((a) => ({
      id: a.id, code: a.code, name: a.name, status: a.status, source: a.source, items: a.items.length, minutes: a.minutes,
      enabled: map.get(a.id) ?? true
    }))
  });
});

adminRouter.put('/assessment-settings/:id', requireAdminRole, async (req: any, res) => {
  const a = ASSESSMENTS.find((x) => x.id === req.params.id);
  if (!a) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
  await transaction(async (db) => {
    await db.run(`INSERT INTO assessment_settings (assessment_id, enabled) VALUES (?, ?)
                ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)`, a.id, req.body.enabled ? 1 : 0);
    await audit(req.body.enabled ? 'enable_assessment' : 'disable_assessment', a.code, db);
  });
  res.json({ ok: true });
});

// ---- System settings ----
adminRouter.get('/settings', async (_req, res) => {
  res.json({ minGroupSize: await minGroupSize() });
});

adminRouter.put('/settings', requireAdminRole, async (req: any, res) => {
  const n = req.body?.minGroupSize;
  if (!Number.isInteger(n) || n < 5 || n > 50) return res.status(400).json({ error: 'ค่าต้องเป็นจำนวนเต็ม 5–50' });
  await transaction(async (db) => {
    await db.run(`INSERT INTO app_settings (\`key\`, value) VALUES ('min_group_size', ?)
                ON DUPLICATE KEY UPDATE value = VALUES(value)`, String(n));
    await audit('set_min_group_size', String(n), db);
  });
  res.json({ ok: true, minGroupSize: n });
});
