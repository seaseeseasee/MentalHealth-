// Two independent kinds of session: the anonymous user, and staff who typed a password from the environment.
import { timingSafeEqual } from 'node:crypto';
import { db } from './db.ts';
import { randomToken, sha256 } from './password.ts';

export const SESSION_COOKIE = 'me_session';
export const ADMIN_COOKIE = 'me_admin';
export const SESSION_DAYS = 30;
export const ADMIN_HOURS = 12;
export const MIN_STAFF_PASSWORD = 12;

export type StaffRole = 'admin' | 'analyst';

export async function createSession(userId: number, tx = db): Promise<string> {
  const token = randomToken();
  await tx.run(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY)`, sha256(token), userId, SESSION_DAYS);
  return token;
}

/** Keeps an active user signed in: expiry is counted from the last use. */
export async function renewSession(token: string): Promise<void> {
  await db.run(`UPDATE sessions SET expires_at = UTC_TIMESTAMP() + INTERVAL ? DAY WHERE token_hash = ?`, SESSION_DAYS, sha256(token));
}

export async function destroySession(token: string): Promise<void> {
  await db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

/**
 * The user behind a session. `registered` is false for a cookie issued by the account-based version: it proves
 * who owns that history, but age range and gender have not been chosen yet.
 */
export async function visitorForToken(token: string | undefined): Promise<{ id: number; registered: boolean; gender: string } | null> {
  if (!token) return null;
  const row = await db.get(`SELECT u.id, u.age_range, u.gender FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.legacy_staff = 0`, sha256(token)) as { id: number; age_range: string | null; gender: string | null } | undefined;
  return row ? { id: row.id, registered: row.age_range !== null && row.gender !== null, gender: row.gender ?? '' } : null;
}

// ---- Staff ----
// Two ways in: a shared password from the environment (a "system" sign-in, tied to no account), or a staff account.
// Account sessions are re-checked against staff_users on every request, so suspending or demoting takes effect at once.
type StaffPasswordName = 'ADMIN_PASSWORD' | 'ANALYST_PASSWORD';
const STAFF_PASSWORD_NAMES: StaffPasswordName[] = ['ADMIN_PASSWORD', 'ANALYST_PASSWORD'];

function configured(name: StaffPasswordName): string | null {
  const value = process.env[name] ?? '';
  return value.length >= MIN_STAFF_PASSWORD ? value : null;
}

/** Warns about settings that disable staff sign-in. Values are never printed. */
export function checkStaffSettings(): void {
  const values = STAFF_PASSWORD_NAMES.map(configured).filter((v): v is string => v !== null);
  if (new Set(values).size !== values.length) {
    throw new Error('Staff passwords must be distinct');
  }
  for (const name of STAFF_PASSWORD_NAMES) {
    if (process.env[name] && !configured(name)) console.warn(`${name} is ignored: it needs at least ${MIN_STAFF_PASSWORD} characters.`);
  }
  if (!configured('ADMIN_PASSWORD')) console.warn('Dashboard sign-in for administrators is disabled: set ADMIN_PASSWORD.');
}

const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));

/** The role a shared environment password grants, or null. */
export function staffRoleFor(password: unknown): StaffRole | null {
  if (typeof password !== 'string' || !password) return null;
  const admin = configured('ADMIN_PASSWORD');
  const analyst = configured('ANALYST_PASSWORD');
  if (admin && same(password, admin)) return 'admin';
  if (analyst && same(password, analyst)) return 'analyst';
  return null;
}

export async function createStaffSession(role: StaffRole, staffUserId: number | null = null): Promise<string> {
  const token = randomToken();
  await db.run(`INSERT INTO admin_sessions (token_hash, role, staff_user_id, expires_at) VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR)`,
    sha256(token), role, staffUserId, ADMIN_HOURS);
  return token;
}

export async function destroyStaffSession(token: string): Promise<void> {
  await db.run('DELETE FROM admin_sessions WHERE token_hash = ?', sha256(token));
}

/** Ends every open session of one account (after a password reset or suspension). */
export async function destroyStaffSessionsFor(staffUserId: number, tx = db): Promise<void> {
  await tx.run('DELETE FROM admin_sessions WHERE staff_user_id = ?', staffUserId);
}

export interface StaffIdentity {
  role: StaffRole;
  /** The account behind the session; null for a shared environment password. */
  userId: number | null;
  username: string | null;
}

export async function staffForToken(token: string | undefined): Promise<StaffIdentity | null> {
  if (!token) return null;
  const row = await db.get(`SELECT s.role, s.staff_user_id, u.username, u.role AS account_role, u.active
      FROM admin_sessions s LEFT JOIN staff_users u ON u.id = s.staff_user_id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()`, sha256(token)) as
    { role: StaffRole; staff_user_id: number | null; username: string | null; account_role: string | null; active: number | null } | undefined;
  if (!row) return null;
  if (row.staff_user_id === null) return { role: row.role, userId: null, username: null };
  // An account that was suspended or deleted no longer has a session; its current role wins over the one at sign-in.
  if (row.active !== 1 || row.username === null) return null;
  return { role: row.account_role === 'admin' ? 'admin' : 'analyst', userId: row.staff_user_id, username: row.username };
}

// Small in-memory limiter. Addresses are used only to slow down abuse; they are never stored or reported.
const attempts = new Map<string, { count: number; resetAt: number }>();

function entry(key: string, windowMs: number) {
  const now = Date.now();
  let e = attempts.get(key);
  if (!e || e.resetAt < now) {
    if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k);
    e = { count: 0, resetAt: now + windowMs };
    attempts.set(key, e);
  }
  return e;
}

export const isLimited = (key: string, limit: number, windowMs = 15 * 60 * 1000) => entry(key, windowMs).count >= limit;
export const countAttempt = (key: string, windowMs = 15 * 60 * 1000) => { entry(key, windowMs).count += 1; };
