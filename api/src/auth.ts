// Two independent kinds of session: the visitor who filled in the form, and staff who signed in.
import { db } from './db.ts';
import { randomToken, sha256 } from './password.ts';

export const SESSION_COOKIE = 'me_session';
export const ADMIN_COOKIE = 'me_admin';
export const SESSION_DAYS = 30;
export const ADMIN_HOURS = 12;

export type StaffRole = 'admin' | 'analyst';

export function createSession(userId: number): string {
  const token = randomToken();
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
    .run(sha256(token), userId, `+${SESSION_DAYS} days`);
  return token;
}

/** Keeps an active visitor signed in: expiry is counted from the last use. */
export function renewSession(token: string): void {
  db.prepare(`UPDATE sessions SET expires_at = datetime('now', ?) WHERE token_hash = ?`).run(`+${SESSION_DAYS} days`, sha256(token));
}

export function destroySession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/**
 * The non-staff row behind a visitor session. `entered` is false for a cookie issued by the account-based
 * version: it proves who owns that history, but the form has not been filled in yet.
 */
export function visitorForToken(token: string | undefined): { id: number; entered: boolean; gender: string } | null {
  if (!token) return null;
  const row = db.prepare(`SELECT u.id, u.age_range, u.gender FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.role = 'user'`)
    .get(sha256(token)) as { id: number; age_range: string | null; gender: string | null } | undefined;
  return row ? { id: row.id, entered: row.age_range !== null && row.gender !== null, gender: row.gender ?? '' } : null;
}

export function createStaffSession(userId: number): string {
  const token = randomToken();
  db.prepare(`INSERT INTO admin_sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
    .run(sha256(token), userId, `+${ADMIN_HOURS} hours`);
  return token;
}

export function destroyStaffSession(token: string): void {
  db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha256(token));
}

export function staffForToken(token: string | undefined): { id: number; role: StaffRole; email: string; displayName: string } | null {
  if (!token) return null;
  const row = db.prepare(`SELECT u.id, u.role, u.email, u.display_name FROM admin_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.role IN ('admin', 'analyst')`)
    .get(sha256(token)) as { id: number; role: StaffRole; email: string; display_name: string | null } | undefined;
  return row ? { id: row.id, role: row.role, email: row.email, displayName: row.display_name ?? row.role } : null;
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
