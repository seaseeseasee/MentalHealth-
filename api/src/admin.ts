// Admin / analyst API. Every route requires a signed-in staff account;
// routes that change anything require the 'admin' role.
import express from 'express';
import { db, transaction } from './db.ts';
import {
  ADMIN_COOKIE, ADMIN_HOURS, staffForToken, staffRoleFor, createStaffSession, destroyStaffSession, isLimited, countAttempt
} from './auth.ts';
import { spendPasswordTime, verifyPassword } from './password.ts';
import { staffRouter } from './staff.ts';
import { customAdminRouter } from './customAssessments.ts';
import { buildReport, LEVEL_TH, toCsv, type ReportType } from './reports.ts';
import { buildXlsx } from './xlsx.ts';
import { assessmentInsights, durationDetail, durationOverview } from './duration.ts';
import { buildPdf } from './pdf.ts';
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
  req.staffUserId = staff.userId;
  // Who is acting, for the audit log: an account name, or 'system' for the shared environment password.
  req.actor = staff.username ?? 'system';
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
export { LEVEL_TH };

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
/** Time and outcome only: never the password that was typed, and no address. */
const logSignIn = (what: string) => console.log(`${new Date().toISOString()} staff sign-in ${what}`);

const cookieOptions = () => ({
  httpOnly: true, sameSite: 'strict' as const, secure: process.env.COOKIE_SECURE === 'true', path: '/api/admin'
});

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const SIGN_IN_FAILED = { error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };

adminRouter.post('/login', async (req, res) => {
  const ipKey = `admin:${req.ip}`;
  const body = req.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
  const password = body.password;
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const nameKey = username ? `admin-user:${username}` : null;
  // Per address and per account: guessing one account from many addresses is slowed down too.
  if (isLimited(ipKey, MAX_FAILED_SIGN_INS) || (nameKey && isLimited(nameKey, MAX_FAILED_SIGN_INS))) {
    return res.status(429).json({ error: 'ลองใหม่อีกครั้งในภายหลัง' });
  }
  const fail = () => {
    countAttempt(ipKey);
    if (nameKey) countAttempt(nameKey);
    logSignIn('failed');
    // Written once, when the lock starts; blocked requests are not logged, so they cannot flood the log.
    if (isLimited(ipKey, MAX_FAILED_SIGN_INS) || (nameKey && isLimited(nameKey, MAX_FAILED_SIGN_INS))) logSignIn('locked for 15 minutes after repeated failures');
    return res.status(401).json(SIGN_IN_FAILED);
  };
  const cookie = (token: string) => res.cookie(ADMIN_COOKIE, token, { ...cookieOptions(), maxAge: ADMIN_HOURS * 3600_000 });

  if (typeof password !== 'string' || password.length > 256) return fail();

  if (username) {
    const user = USERNAME_RE.test(username)
      ? await db.get('SELECT id, username, password_hash, role, active FROM staff_users WHERE username = ?', username) as
        { id: number; username: string; password_hash: string; role: 'admin' | 'staff'; active: number } | undefined
      : undefined;
    // Same work whether or not the account exists, so timing does not reveal account names.
    const ok = user ? await verifyPassword(password, user.password_hash) : (await spendPasswordTime(password), false);
    if (!user || !ok || user.active !== 1) return fail();
    await db.run('UPDATE staff_users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', user.id);
    const role = user.role === 'admin' ? 'admin' : 'analyst';
    logSignIn(`ok role=${role} account`);
    cookie(await createStaffSession(role, user.id));
    return res.json({ staff: { role, username: user.username, system: false } });
  }

  const role = staffRoleFor(password);
  if (!role) return fail();
  logSignIn(`ok role=${role}`);
  cookie(await createStaffSession(role));
  res.json({ staff: { role, username: null, system: true } });
});

adminRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[ADMIN_COOKIE];
  if (token) await destroyStaffSession(token);
  res.clearCookie(ADMIN_COOKIE, cookieOptions());
  res.json({ ok: true });
});

adminRouter.use(requireStaff);

adminRouter.get('/me', async (req: any, res) => res.json({ staff: { role: req.role, username: req.actor === 'system' ? null : req.actor, system: req.staffUserId === null } }));

// Accounts, audit log, system status, own password.
adminRouter.use(staffRouter);
adminRouter.use(customAdminRouter);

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

adminRouter.get('/assessments/duration', withRange(async (r, _req, res) => res.json(await durationOverview(r))));

adminRouter.get('/assessments/:id/duration', withRange(async (r, req, res) => {
  const d = await durationDetail(r, String(req.params.id), autoGranularity(r));
  if (!d) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  res.json(d);
}));

adminRouter.get('/dashboard/assessment-insights', withRange(async (r, _req, res) => res.json(await assessmentInsights(r))));

adminRouter.get('/risk', withRange(async (r, req, res) => {
  const id = typeof req.query.assessmentId === 'string' && req.query.assessmentId ? req.query.assessmentId : undefined;
  if (id && !ASSESSMENTS.some((a) => a.id === id)) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  res.json(await riskStats(r, granularity(req.query, autoGranularity(r) === 'day' ? 'month' : autoGranularity(r)), id));
}));

adminRouter.get('/activity', async (_req, res) => res.json(await activity()));

// ---- Reports: preview and Excel / PDF / CSV export from one builder ----
const REPORT_TYPES: ReportType[] = ['usage', 'assessments', 'risk', 'duration'];

/** Validates ?type= ?assessmentId= and the date range; answers 400 itself and returns null when invalid. */
function reportParams(req: any, res: any): { r: Range; type: ReportType; assessmentId?: string } | null {
  const q = req.query;
  const r = parseRange(q);
  if (typeof r === 'string') { res.status(400).json({ error: r }); return null; }
  const type = q.type;
  if (typeof type !== 'string' || !REPORT_TYPES.includes(type as ReportType)) { res.status(400).json({ error: 'ประเภทรายงานไม่ถูกต้อง' }); return null; }
  let assessmentId: string | undefined;
  if (q.assessmentId !== undefined && q.assessmentId !== '') {
    if (typeof q.assessmentId !== 'string' || !ASSESSMENTS.some((a) => a.id === q.assessmentId)) {
      res.status(400).json({ error: 'ไม่พบแบบประเมิน' }); return null;
    }
    assessmentId = q.assessmentId;
  }
  return { r, type: type as ReportType, assessmentId };
}

const REPORT_TITLE: Record<ReportType, string> = {
  usage: 'รายงานการใช้งานระบบ', assessments: 'รายงานสถิติแบบประเมิน', risk: 'รายงานภาพรวมระดับผลการประเมิน (คัดกรอง)',
  duration: 'รายงานระยะเวลาการทำแบบประเมิน (Elapsed)'
};
const reportGranularity = (r: Range, type: ReportType): Granularity => {
  const g = autoGranularity(r);
  return g === 'day' && type !== 'usage' ? 'month' : g;
};

adminRouter.get('/reports/preview', async (req: any, res) => {
  const p = reportParams(req, res);
  if (!p) return;
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 50);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
  }
  res.json(await buildReport(p.r, reportGranularity(p.r, p.type), p.type, p.assessmentId, page, limit));
});

adminRouter.get('/reports/export', async (req: any, res) => {
  const format = req.query.format;
  if (format !== 'csv' && format !== 'xlsx' && format !== 'pdf') return res.status(400).json({ error: 'รูปแบบไฟล์ไม่ถูกต้อง' });
  const p = reportParams(req, res);
  if (!p) return;
  const report = await buildReport(p.r, reportGranularity(p.r, p.type), p.type, p.assessmentId, 1, 100, true);
  const min = await minGroupSize();
  const title = REPORT_TITLE[p.type];
  const generatedAt = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
  const note = `ข้อมูลรวม ไม่ระบุตัวบุคคล · กลุ่มที่มีน้อยกว่า ${min} แสดงเป็น <${min} · ผลประเมินเป็นการคัดกรอง ไม่ใช่การวินิจฉัย`;
  const assessment = p.assessmentId ? ASSESSMENTS.find((a) => a.id === p.assessmentId)?.name ?? null : null;
  let body: Buffer | string;
  let type: string;
  if (format === 'xlsx') {
    body = buildXlsx(title, [
      { cells: [title], style: 'header' },
      { cells: ['วันที่จัดทำ', `${generatedAt} (เวลาประเทศไทย)`] },
      { cells: ['ช่วงเวลาที่วิเคราะห์', `${p.r.from} ถึง ${p.r.to}`] },
      ...(assessment ? [{ cells: ['แบบประเมิน', assessment] }] : []),
      { cells: ['หมายเหตุ', note] },
      { cells: [] },
      ...Object.entries(report.summary).map(([k, v]) => ({ cells: [k, v] })),
      { cells: [] },
      { cells: report.head, style: 'header' as const },
      ...report.rows.map((cells) => ({ cells }))
    ], min);
    type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else if (format === 'pdf') {
    body = await buildPdf({ title, from: p.r.from, to: p.r.to, generatedAt, assessment, note, min }, report.summary, report.head, report.rows);
    type = 'application/pdf';
  } else {
    body = toCsv(report.head, report.rows);
    type = 'text/csv; charset=utf-8';
  }
  await audit(`export_${format}`, `${p.type} ${p.r.from}..${p.r.to}`, db, req.actor);
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="mindease-${p.type}-${p.r.from}-${p.r.to}.${format}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
});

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
  await audit('export_csv', `${type} ${r.from}..${r.to}`, db, req.actor);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="mindease-${type}-${r.from}-${r.to}.csv"`);
  res.send(body);
}));

/** The client calls this when an admin prints a report, so printing is audited like CSV export. */
adminRouter.post('/reports/printed', async (req: any, res) => {
  const type = typeof req.body?.type === 'string' ? req.body.type.slice(0, 40) : 'unknown';
  await audit('print_report', type, db, req.actor);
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
    await audit(req.body.enabled ? 'enable_assessment' : 'disable_assessment', a.code, db, req.actor);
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
    await audit('set_min_group_size', String(n), db, req.actor);
  });
  res.json({ ok: true, minGroupSize: n });
});
