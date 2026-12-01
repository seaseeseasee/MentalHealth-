// Database schema and migrations. Nothing here runs on import; db.ts and migrate.ts decide when.
import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export const SCHEMA_VERSION = 2;

/** Tables whose rows a migration must never lose. */
const PRESERVED = ['users', 'sessions', 'results', 'moods', 'assessment_attempts', 'usage_events'];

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

function rowCounts(db: DatabaseSync): Record<string, number> {
  return Object.fromEntries(PRESERVED.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]));
}

type OldUser = {
  id: number; email: string; password_hash: string; display_name: string; sex: string | null; avatar: string;
  notify_mood: number; consent_at: string; created_at: string; role: string;
};

/**
 * Version 2: anonymous users. `users` is rebuilt without e-mail, password, name or role; every row keeps its
 * internal id (so results, moods and sessions stay attached) and gets a random public id. The removed identity
 * columns are moved to `legacy_identities`, which the application never reads; `migrate.ts purge-identities`
 * erases them once the data owner approves. Runs in one transaction and aborts if any row count changes.
 * To go back, restore the backup.
 */
export function migrate(db: DatabaseSync): { before: Record<string, number>; after: Record<string, number> } | null {
  const version = schemaVersion(db);
  if (version >= SCHEMA_VERSION) return null;
  if (version === 1) throw new Error('This database was written by an unreleased development build; restore a backup of the released version first');
  db.exec('PRAGMA foreign_keys = OFF'); // must be off while a referenced table is rebuilt
  db.exec('BEGIN IMMEDIATE');
  try {
    applyBaseSchema(db);
    const before = rowCounts(db);
    const seq = db.prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'users'`).get() as { seq: number } | undefined;
    const old = db.prepare('SELECT * FROM users').all() as OldUser[];
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,          -- internal key, never leaves the server
        public_id TEXT NOT NULL UNIQUE,                -- random anonymous user id (UUID v4)
        age_range TEXT CHECK (age_range IN ('under_20','20_29','30_39','40_49','50_59','60_plus')),
        gender TEXT CHECK (gender IN ('male','female','other','prefer_not_to_say')),
        sex TEXT,                                      -- birth sex kept from old accounts, used only for scoring history
        avatar TEXT NOT NULL,
        notify_mood INTEGER NOT NULL DEFAULT 1,
        consent_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        legacy_staff INTEGER NOT NULL DEFAULT 0        -- former staff account: not counted as a user
      );
      CREATE TABLE legacy_identities (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        email TEXT, password_hash TEXT, display_name TEXT, role TEXT
      );
      CREATE TABLE legacy_audit_details (audit_id INTEGER PRIMARY KEY, detail TEXT);
    `);
    const addUser = db.prepare(`INSERT INTO users_new (id, public_id, sex, avatar, notify_mood, consent_at, created_at, updated_at, legacy_staff)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const addIdentity = db.prepare('INSERT INTO legacy_identities (user_id, email, password_hash, display_name, role) VALUES (?, ?, ?, ?, ?)');
    for (const u of old) {
      addUser.run(u.id, randomUUID(), u.sex, u.avatar, u.notify_mood, u.consent_at, u.created_at, u.created_at, u.role === 'user' ? 0 : 1);
    }
    db.exec(`
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
    for (const u of old) addIdentity.run(u.id, u.email, u.password_hash, u.display_name, u.role);
    db.exec(`
      -- Role changes recorded e-mail addresses; move them next to the other identities.
      INSERT INTO legacy_audit_details (audit_id, detail) SELECT id, detail FROM admin_audit WHERE detail LIKE '%@%';
      UPDATE admin_audit SET detail = NULL WHERE detail LIKE '%@%';
      DELETE FROM app_settings WHERE key = 'bootstrap_admin';

      -- Gender at the time of submission. Empty for results saved before this version.
      ALTER TABLE results ADD COLUMN profile_gender TEXT;

      -- One row per visit (ends after 30 idle minutes), registered or not. No user id, address or user agent.
      CREATE TABLE visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        visitor_hash TEXT NOT NULL,                    -- random first-party browser id, hashed
        started_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        registered INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX visits_started ON visits(started_at, visitor_hash);

      -- Monthly totals that replace visit rows older than the retention period.
      CREATE TABLE visit_monthly (
        month TEXT PRIMARY KEY, visits INTEGER NOT NULL, unique_visitors INTEGER NOT NULL,
        registered_visits INTEGER NOT NULL, registered_visitors INTEGER NOT NULL
      );

      -- Staff sign in with passwords from the environment; no staff identity is stored.
      CREATE TABLE admin_sessions (
        token_hash TEXT PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('admin','analyst')),
        expires_at TEXT NOT NULL
      );
    `);
    if (seq) {
      const changed = db.prepare(`UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = 'users'`).run(seq.seq).changes;
      if (!changed) db.prepare(`INSERT INTO sqlite_sequence (name, seq) VALUES ('users', ?)`).run(seq.seq);
    }
    db.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('stats_started_at', datetime('now'))`).run();
    const after = rowCounts(db);
    const lost = PRESERVED.filter((t) => before[t] !== after[t]);
    if (lost.length) throw new Error(`row count changed in ${lost.join(', ')}`);
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length) throw new Error(`foreign key check failed (${broken.length} rows)`);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec('COMMIT');
    return { before, after };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}
