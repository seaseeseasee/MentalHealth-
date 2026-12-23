// Staff account management, audit log and system status. Mounted inside the admin router after the
// staff session check; every route here also requires the 'admin' role.
import express from 'express';
import { db, transaction } from './db.ts';
import { destroyStaffSessionsFor } from './auth.ts';
import { audit, parseRange } from './analytics.ts';
import { hashPassword, passwordProblem, verifyPassword } from './password.ts';

export const staffRouter = express.Router();

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const ROLES = ['admin', 'staff'] as const;
type Role = (typeof ROLES)[number];
const startedAt = new Date();

const bad = (res: any, message = 'ข้อมูลไม่ถูกต้อง') => res.status(400).json({ error: message });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** True when the body has no key outside the allowed list: unknown fields are rejected, not ignored. */
const onlyKeys = (body: Record<string, unknown>, keys: string[]) => Object.keys(body).every((k) => keys.includes(k));
const iso = (s: string | null) => (s ? s.replace(' ', 'T') + 'Z' : null);
const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);

interface Row {
  id: number; username: string; role: Role; active: number;
  created_at: string; updated_at: string; last_login_at: string | null; created_by: string | null;
}
const COLUMNS = 'id, username, role, active, created_at, updated_at, last_login_at, created_by';
// The password hash never leaves the database layer.
const present = (r: Row) => ({
  id: r.id, username: r.username, role: r.role, active: r.active === 1,
  createdAt: iso(r.created_at), updatedAt: iso(r.updated_at), lastLoginAt: iso(r.last_login_at), createdBy: r.created_by
});

/** A positive integer id from the URL, or null. */
function idParam(value: unknown): number | null {
  return typeof value === 'string' && /^\d{1,9}$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

/** Whole number from a query string within bounds; undefined when absent; null when invalid. */
function whole(value: unknown, min: number, max: number, fallback: number): number | null {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || !/^\d{1,4}$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export function requireAccountAdmin(req: any, res: any, next: any) {
  if (req.role !== 'admin') return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ' });
  next();
}

// Changing your own password needs no admin role, only an account session.
staffRouter.post('/me/password', async (req: any, res) => {
  if (req.staffUserId === null) return bad(res, 'รหัสผ่านร่วมของระบบเปลี่ยนที่การตั้งค่าเซิร์ฟเวอร์ ไม่ใช่ที่นี่');
  const body = req.body;
  if (!isObject(body) || !onlyKeys(body, ['currentPassword', 'newPassword']) ||
      typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') return bad(res);
  const problem = passwordProblem(body.newPassword, req.actor);
  if (problem) return bad(res, problem);
  const row = await db.get('SELECT password_hash FROM staff_users WHERE id = ? AND active = 1', req.staffUserId) as { password_hash: string } | undefined;
  if (!row || !(await verifyPassword(body.currentPassword, row.password_hash))) {
    return res.status(401).json({ error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
  }
  const hash = await hashPassword(body.newPassword);
  await transaction(async (tx) => {
    await tx.run('UPDATE staff_users SET password_hash = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', hash, req.staffUserId);
    await audit('staff_change_password', req.actor, tx, req.actor);
  });
  res.json({ ok: true });
});

// Only these paths: a router mounted at the root would otherwise gate every admin route behind the admin role.
staffRouter.use(['/staff-users', '/audit-logs', '/system'], requireAccountAdmin);

// ---- Accounts ----
staffRouter.get('/staff-users', async (req, res) => {
  const { q, role, status } = req.query;
  const page = whole(req.query.page, 1, 1000, 1);
  const limit = whole(req.query.limit, 1, 100, 20);
  if (page === null || limit === null) return bad(res);
  if (q !== undefined && (typeof q !== 'string' || q.length > 32)) return bad(res);
  if (role !== undefined && role !== '' && !isRole(role)) return bad(res);
  if (status !== undefined && status !== '' && status !== 'active' && status !== 'disabled') return bad(res);

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (typeof q === 'string' && q.trim()) { where.push(`username LIKE ? ESCAPE '\\\\'`); params.push(`%${likeEscape(q.trim().toLowerCase())}%`); }
  if (role) { where.push('role = ?'); params.push(role as string); }
  if (status) { where.push('active = ?'); params.push(status === 'active' ? 1 : 0); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = (await db.get(`SELECT COUNT(*) AS n FROM staff_users ${clause}`, ...params) as { n: number }).n;
  const items = await db.all(`SELECT ${COLUMNS} FROM staff_users ${clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    ...params, limit, (page - 1) * limit) as unknown as Row[];
  const c = await db.get(`SELECT COUNT(*) AS total, COALESCE(SUM(active = 1), 0) AS active, COALESCE(SUM(active = 0), 0) AS disabled,
      COALESCE(SUM(role = 'admin'), 0) AS admins, COALESCE(SUM(role = 'staff'), 0) AS staff FROM staff_users`) as
    { total: number; active: number; disabled: number; admins: number; staff: number };
  res.json({
    items: items.map(present), total, page, limit,
    counts: { total: Number(c.total), active: Number(c.active), disabled: Number(c.disabled), admins: Number(c.admins), staff: Number(c.staff) }
  });
});

staffRouter.post('/staff-users', async (req: any, res) => {
  const body = req.body;
  if (!isObject(body) || !onlyKeys(body, ['username', 'password', 'role'])) return bad(res);
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  if (!USERNAME_RE.test(username)) return bad(res, 'ชื่อผู้ใช้ต้องเป็น a-z 0-9 . _ - ยาว 3–32 ตัว และไม่ใช่อีเมล');
  if (!isRole(body.role)) return bad(res, 'บทบาทไม่ถูกต้อง');
  if (typeof body.password !== 'string') return bad(res);
  const problem = passwordProblem(body.password, username);
  if (problem) return bad(res, problem);

  const hash = await hashPassword(body.password);
  try {
    const row = await transaction(async (tx) => {
      const r = await tx.run(`INSERT INTO staff_users (username, password_hash, role, active, created_by) VALUES (?, ?, ?, 1, ?)`,
        username, hash, body.role as Role, req.actor);
      await audit('staff_create', `${username} (${body.role})`, tx, req.actor);
      return await tx.get(`SELECT ${COLUMNS} FROM staff_users WHERE id = ?`, r.insertId) as unknown as Row;
    });
    res.status(201).json({ user: present(row) });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว' });
    throw e;
  }
});

/** Loads the target account or answers 404. */
async function target(req: any, res: any): Promise<Row | null> {
  const id = idParam(req.params.id);
  const row = id === null ? undefined : await db.get(`SELECT ${COLUMNS} FROM staff_users WHERE id = ?`, id) as unknown as Row | undefined;
  if (!row) { res.status(404).json({ error: 'ไม่พบบัญชี' }); return null; }
  return row;
}

staffRouter.put('/staff-users/:id', async (req: any, res) => {
  const row = await target(req, res);
  if (!row) return;
  const body = req.body;
  if (!isObject(body) || !onlyKeys(body, ['role']) || !isRole(body.role)) return bad(res, 'บทบาทไม่ถูกต้อง');
  if (row.id === req.staffUserId && body.role !== row.role) return res.status(409).json({ error: 'ไม่สามารถเปลี่ยนบทบาทของบัญชีตัวเองได้' });
  if (body.role !== row.role) {
    await transaction(async (tx) => {
      await tx.run('UPDATE staff_users SET role = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', body.role as Role, row.id);
      await audit('staff_role', `${row.username}: ${row.role} -> ${body.role}`, tx, req.actor);
    });
  }
  res.json({ user: present(await db.get(`SELECT ${COLUMNS} FROM staff_users WHERE id = ?`, row.id) as unknown as Row) });
});

staffRouter.patch('/staff-users/:id/status', async (req: any, res) => {
  const row = await target(req, res);
  if (!row) return;
  const body = req.body;
  if (!isObject(body) || !onlyKeys(body, ['active']) || typeof body.active !== 'boolean') return bad(res);
  if (row.id === req.staffUserId && !body.active) return res.status(409).json({ error: 'ไม่สามารถระงับบัญชีตัวเองได้' });
  if ((row.active === 1) !== body.active) {
    await transaction(async (tx) => {
      await tx.run('UPDATE staff_users SET active = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', body.active ? 1 : 0, row.id);
      if (!body.active) await destroyStaffSessionsFor(row.id, tx);
      await audit(body.active ? 'staff_enable' : 'staff_disable', row.username, tx, req.actor);
    });
  }
  res.json({ user: present(await db.get(`SELECT ${COLUMNS} FROM staff_users WHERE id = ?`, row.id) as unknown as Row) });
});

staffRouter.post('/staff-users/:id/reset-password', async (req: any, res) => {
  const row = await target(req, res);
  if (!row) return;
  const body = req.body;
  if (!isObject(body) || !onlyKeys(body, ['password']) || typeof body.password !== 'string') return bad(res);
  const problem = passwordProblem(body.password, row.username);
  if (problem) return bad(res, problem);
  const hash = await hashPassword(body.password);
  await transaction(async (tx) => {
    await tx.run('UPDATE staff_users SET password_hash = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', hash, row.id);
    await destroyStaffSessionsFor(row.id, tx);
    await audit('staff_reset_password', row.username, tx, req.actor);
  });
  res.json({ ok: true });
});

// ---- Audit log ----
staffRouter.get('/audit-logs', async (req, res) => {
  const limit = whole(req.query.limit, 1, 100, 50);
  const page = whole(req.query.page, 1, 1000, 1);
  if (limit === null || page === null) return bad(res);
  const { action, actor } = req.query;
  if ((action !== undefined && (typeof action !== 'string' || action.length > 64)) ||
      (actor !== undefined && (typeof actor !== 'string' || actor.length > 40))) return bad(res);
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (req.query.from !== undefined || req.query.to !== undefined) {
    const r = parseRange(req.query);
    if (typeof r === 'string') return bad(res, r);
    where.push('created_at >= ? AND created_at < ?');
    params.push(r.fromUtc, r.toUtc);
  }
  if (action) { where.push('action = ?'); params.push(action as string); }
  if (actor) { where.push('actor = ?'); params.push(actor as string); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.get(`SELECT COUNT(*) AS n FROM admin_audit ${clause}`, ...params) as { n: number }).n;
  // Details written by the legacy admin tooling can name accounts of the old system: never shown here.
  const rows = await db.all(`SELECT id, action, detail, actor, created_at FROM admin_audit ${clause}
      ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, ...params, limit, (page - 1) * limit) as
    { id: number; action: string; detail: string | null; actor: string | null; created_at: string }[];
  res.json({
    items: rows.map((r) => ({
      id: r.id, action: r.action,
      detail: ['set_role', 'set_role_cli', 'create_staff_cli'].includes(r.action) ? null : r.detail,
      actor: r.actor, createdAt: iso(r.created_at)
    })),
    total, page, limit
  });
});

// ---- System status ----
staffRouter.get('/system', async (_req, res) => {
  let database: { ok: boolean; latencyMs: number | null; version: string | null } = { ok: false, latencyMs: null, version: null };
  try {
    const t = process.hrtime.bigint();
    const v = await db.get('SELECT VERSION() AS v') as { v: string };
    database = { ok: true, latencyMs: Math.round(Number(process.hrtime.bigint() - t) / 1e6), version: v.v };
  } catch { /* reported as not ok */ }
  const staff = await db.get(`SELECT COUNT(*) AS total, COALESCE(SUM(active = 1), 0) AS active, COALESCE(SUM(active = 0), 0) AS disabled FROM staff_users`).catch(() => null) as
    { total: number; active: number; disabled: number } | null;
  const data = database.ok
    ? await db.get(`SELECT (SELECT COUNT(*) FROM users WHERE legacy_staff = 0) AS respondents, (SELECT COUNT(*) FROM results) AS results`) as { respondents: number; results: number }
    : null;
  res.json({
    api: { ok: true, startedAt: startedAt.toISOString(), uptimeSeconds: Math.round(process.uptime()), node: process.version },
    database,
    staff: { total: Number(staff?.total ?? 0), active: Number(staff?.active ?? 0), disabled: Number(staff?.disabled ?? 0) },
    data: data ? { respondents: Number(data.respondents), results: Number(data.results) } : null
  });
});
