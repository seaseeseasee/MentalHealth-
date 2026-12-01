// A database as the account-based version (main, commit 5aafc57) wrote it. The schema is copied verbatim.
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/** Password hashing as the account-based version did it. */
function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    sex TEXT,
    avatar TEXT NOT NULL,
    notify_mood INTEGER NOT NULL DEFAULT 1,
    consent_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assessment_id TEXT NOT NULL,
    answers TEXT NOT NULL,
    sex TEXT,
    score INTEGER NOT NULL,
    max_score INTEGER NOT NULL,
    level TEXT NOT NULL,
    band_label TEXT NOT NULL,
    crisis INTEGER NOT NULL DEFAULT 0,
    domains TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS results_user ON results(user_id, created_at);

  CREATE TABLE IF NOT EXISTS moods (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    mood INTEGER NOT NULL,
    PRIMARY KEY (user_id, day)
  );

  -- One row per time a user opens a questionnaire. completed_at is set when the result is submitted.
  -- No answers are stored here.
  CREATE TABLE IF NOT EXISTS assessment_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assessment_id TEXT NOT NULL,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT,
    result_id INTEGER REFERENCES results(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS attempts_started ON assessment_attempts(started_at, assessment_id);
  CREATE INDEX IF NOT EXISTS attempts_user ON assessment_attempts(user_id, assessment_id, completed_at);

  -- Minimal usage log: no IP address and no raw user agent, only a device class.
  CREATE TABLE IF NOT EXISTS usage_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    device TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS usage_created ON usage_events(created_at, type);
  CREATE INDEX IF NOT EXISTS usage_user ON usage_events(user_id, created_at);

  CREATE INDEX IF NOT EXISTS results_created ON results(created_at, assessment_id);

  CREATE TABLE IF NOT EXISTS assessment_settings (
    assessment_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
`;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export function legacyDatabase(path: string, { empty = false } = {}) {
  const sessionToken = 'legacy-user-session-token';
  const staffToken = 'legacy-staff-session-token';
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  if (!empty) {
    const user = db.prepare(`INSERT INTO users (email, password_hash, display_name, sex, avatar, consent_at, role)
                             VALUES (?, ?, ?, 'female', '{}', datetime('now'), ?)`);
    user.run('old@example.com', hashPassword('password123'), 'ชื่อเดิม', 'user');
    user.run('oldstaff@example.com', hashPassword('password123'), 'staff', 'admin');
    user.run('gone@example.com', 'x', 'gone', 'user');
    db.exec(`DELETE FROM users WHERE email = 'gone@example.com'`); // leaves a hole at the top of the id sequence
    db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+10 days'))`).run(sha256(sessionToken), 1);
    db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+10 days'))`).run(sha256(staffToken), 2);
    db.exec(`INSERT INTO results (user_id, assessment_id, answers, score, max_score, level, band_label, created_at)
             VALUES (1, 'st5', '[1,1,1,1,1]', 5, 15, 'mild', 'เครียดปานกลาง', '2026-10-01 03:00:00');
             INSERT INTO moods (user_id, day, mood) VALUES (1, '2026-10-01', 3);`);
  }
  db.close();
  return { sessionToken, staffToken };
}
