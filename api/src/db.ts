import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { migrate, needsApproval } from './schema.ts';

export const dbPath = process.env.DB_PATH ?? './data/mindease.db';
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 5000');

// An existing database with data is never changed on start-up: the operator backs it up and migrates it.
if (needsApproval(db)) {
  db.close();
  throw new Error('The database is from the previous version. Back it up and run: node src/migrate.ts migrate (see README)');
}

db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
migrate(db); // new or empty database; a no-op when already current

db.exec(`DELETE FROM sessions WHERE expires_at < datetime('now'); DELETE FROM admin_sessions WHERE expires_at < datetime('now')`);
