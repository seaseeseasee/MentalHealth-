// Database schema and migrations. Nothing here runs on import; db.ts and migrate.ts decide when.
import type { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 1;

/** Tables as the account-based version created them. Additive and safe to run repeatedly. */
function applyBaseSchema(db: DatabaseSync): void {
  db.exec(`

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
  `);
  if (!hasColumn(db, 'users', 'role')) {
    // 'user' | 'analyst' (read-only dashboard) | 'admin'
    db.exec(`ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'`);
  }
  // Remember when attempt/usage tracking began, so the dashboard can say data before this date does not exist.
  db.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('tracking_started_at', datetime('now'))`).run();
  db.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('min_group_size', '5')`).run();
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
}

export function schemaVersion(db: DatabaseSync): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

/** True for a database from the account-based version that holds data: changing it needs an explicit command. */
export function needsApproval(db: DatabaseSync): boolean {
  if (schemaVersion(db) >= SCHEMA_VERSION) return false;
  if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'`).get()) return false;
  return db.prepare('SELECT 1 FROM users LIMIT 1').get() !== undefined;
}

/**
 * Version 1: anonymous profiles instead of accounts, and the new statistics.
 * `users` is rebuilt so e-mail, password and display name may be empty; every existing row is copied unchanged
 * and keeps its id. Not reversible in place: restore the backup to go back.
 */
export function migrate(db: DatabaseSync): void {
  if (schemaVersion(db) >= SCHEMA_VERSION) return;
  db.exec('PRAGMA foreign_keys = OFF'); // must be off while a referenced table is rebuilt
  db.exec('BEGIN IMMEDIATE');
  try {
    applyBaseSchema(db);
    const seq = db.prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'users'`).get() as { seq: number } | undefined;
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE,
        password_hash TEXT,
        display_name TEXT,
        sex TEXT,
        avatar TEXT NOT NULL,
        notify_mood INTEGER NOT NULL DEFAULT 1,
        consent_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        role TEXT NOT NULL DEFAULT 'user',
        age_range TEXT CHECK (age_range IN ('under20','20-29','30-39','40-49','50-59','60plus')),
        gender TEXT CHECK (gender IN ('female','male','diverse','unspecified'))
      );
      INSERT INTO users_new (id, email, password_hash, display_name, sex, avatar, notify_mood, consent_at, created_at, role)
        SELECT id, email, password_hash, display_name, sex, avatar, notify_mood, consent_at, created_at, role FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;

      -- Which browser and profile sex a result was submitted with. Empty for results saved before version 1.
      ALTER TABLE results ADD COLUMN browser_key TEXT;
      ALTER TABLE results ADD COLUMN profile_gender TEXT;

      -- One row per browser, profile and Thai day on which it used the app after completing the form.
      CREATE TABLE access_days (
        browser_key TEXT NOT NULL,
        day TEXT NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        gender TEXT NOT NULL,
        last_at TEXT NOT NULL,
        PRIMARY KEY (browser_key, day, user_id)
      );
      CREATE INDEX access_day ON access_days(day);

      -- One row per visit (ends after 30 idle minutes). entered = the form was completed or already valid.
      CREATE TABLE visit_rounds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        started_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        entered INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX visit_started ON visit_rounds(started_at, entered);

      -- Staff sign-in is separate from the visitor session.
      CREATE TABLE admin_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL
      );
    `);
    if (seq) {
      const changed = db.prepare(`UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = 'users'`).run(seq.seq).changes;
      if (!changed) db.prepare(`INSERT INTO sqlite_sequence (name, seq) VALUES ('users', ?)`).run(seq.seq);
    }
    db.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('stats_started_at', datetime('now'))`).run();
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length) throw new Error(`foreign key check failed (${broken.length} rows)`);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}
