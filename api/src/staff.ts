// Creating and updating staff accounts, from environment variables or the command line.
import { db } from './db.ts';
import { hashPassword, verifyPassword } from './password.ts';
import type { StaffRole } from './auth.ts';

export const MIN_STAFF_PASSWORD = 12;

export function createStaff(email: string, password: string, role: StaffRole): void {
  const existing = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email) as
    { id: number; password_hash: string | null } | undefined;
  if (!existing) {
    db.prepare(`INSERT INTO users (email, password_hash, display_name, avatar, consent_at, role)
                VALUES (?, ?, ?, '{}', datetime('now'), ?)`)
      .run(email, hashPassword(password), role === 'admin' ? 'ผู้ดูแลระบบ' : 'ผู้วิเคราะห์ข้อมูล', role);
    return;
  }
  const samePassword = existing.password_hash !== null && verifyPassword(password, existing.password_hash);
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, existing.id);
  if (!samePassword) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), existing.id);
    // Whoever was signed in to this account before no longer is.
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    db.prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(existing.id);
  }
}

/** The administrator named by ADMIN_EMAIL / ADMIN_PASSWORD. Nothing is stored in the repository or the web app. */
export function ensureEnvAdmin(): void {
  const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? '';
  if (process.env.ADMIN_EMAILS) console.warn('ADMIN_EMAILS is no longer used. Set ADMIN_EMAIL and ADMIN_PASSWORD instead.');
  if (!email && !password) return;
  if (!email.includes('@') || password.length < MIN_STAFF_PASSWORD) {
    console.warn(`Admin not configured: ADMIN_EMAIL must be an address and ADMIN_PASSWORD at least ${MIN_STAFF_PASSWORD} characters.`);
    return;
  }
  createStaff(email, password, 'admin');
}
