// Upgrading a database from the account-based version: nothing changes without a command, nothing is lost,
// identities are moved out of the live tables, and the backup restores the original.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ADMIN_PASSWORD, Browser, removeDir, runScript, startServer, tempDir } from './helpers.ts';
import { legacyDatabase } from './legacy-db.ts';

const read = (path: string, sql: string) => {
  const db = new DatabaseSync(path, { readOnly: true });
  const rows = db.prepare(sql).all().map((r) => ({ ...r })) as any[]; // plain objects so they compare by value
  db.close();
  return rows;
};
const history = (path: string) => ({
  results: read(path, 'SELECT id, user_id, assessment_id, answers, score, band_label, created_at FROM results ORDER BY id'),
  moods: read(path, 'SELECT user_id, day, mood FROM moods ORDER BY user_id, day')
});
const snapshot = (path: string) => ({
  users: read(path, 'SELECT id, email, password_hash, display_name, role FROM users ORDER BY id'),
  ...history(path)
});

test('the server refuses to start on an old database that holds data, and leaves it untouched', async () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'old.db');
  legacyDatabase(DB_PATH);
  const before = snapshot(DB_PATH);
  await assert.rejects(startServer({ DB_PATH }), /migrate\.ts/);
  assert.deepEqual(snapshot(DB_PATH), before);
  assert.deepEqual(read(DB_PATH, 'PRAGMA user_version'), [{ user_version: 0 }]);
  removeDir(dir);
});

test('backup, migrate, verify and restore', () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'old.db');
  legacyDatabase(DB_PATH);
  const before = snapshot(DB_PATH);
  const kept = history(DB_PATH);

  const status = runScript('migrate.ts', ['status'], { DB_PATH });
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /ต้อง migrate/);
  assert.ok(!status.stdout.includes('@example.com'));

  const backup = join(dir, 'manual.bak');
  assert.equal(runScript('migrate.ts', ['backup', backup], { DB_PATH }).status, 0);
  assert.notEqual(runScript('migrate.ts', ['backup', backup], { DB_PATH }).status, 0, 'never overwrites a backup');

  const done = runScript('migrate.ts', ['migrate'], { DB_PATH });
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /results 1 → 1/);
  assert.ok(readdirSync(dir).some((f) => f.includes('.pre-v2-')), 'an automatic backup is made');
  assert.deepEqual(history(DB_PATH), kept, 'every result and mood keeps its owner');
  assert.deepEqual(read(DB_PATH, 'PRAGMA foreign_key_check'), []);
  const columns = read(DB_PATH, 'PRAGMA table_info(users)').map((c) => c.name);
  for (const c of ['email', 'password_hash', 'display_name', 'role']) assert.ok(!columns.includes(c), c);
  assert.equal(read(DB_PATH, 'SELECT * FROM legacy_identities').length, 2);
  assert.equal(read(DB_PATH, `SELECT * FROM admin_audit WHERE detail LIKE '%@%'`).length, 0);
  assert.equal(read(DB_PATH, 'SELECT id FROM users WHERE public_id IS NULL').length, 0);
  const db = new DatabaseSync(DB_PATH);
  const id = db.prepare(`INSERT INTO users (public_id, avatar, consent_at) VALUES ('x', '{}', datetime('now'))`).run().lastInsertRowid;
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  db.close();
  assert.ok(Number(id) > 3, 'ids of deleted accounts are never handed out again');
  assert.equal(runScript('migrate.ts', ['migrate'], { DB_PATH }).status, 0, 'running it again is harmless');

  assert.notEqual(runScript('migrate.ts', ['restore', backup], { DB_PATH }).status, 0, 'restore needs --confirm');
  assert.equal(runScript('migrate.ts', ['restore', backup, '--confirm'], { DB_PATH }).status, 0);
  assert.deepEqual(snapshot(DB_PATH), before);
  assert.deepEqual(read(DB_PATH, 'PRAGMA user_version'), [{ user_version: 0 }]);
  removeDir(dir);
});

test('identities are erased only on request, keeping the assessment history', () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'old.db');
  legacyDatabase(DB_PATH);
  assert.equal(runScript('migrate.ts', ['migrate'], { DB_PATH }).status, 0);
  const kept = history(DB_PATH);

  const preview = runScript('migrate.ts', ['purge-identities'], { DB_PATH });
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /--confirm/);
  assert.equal(read(DB_PATH, 'SELECT * FROM legacy_identities').length, 2);

  assert.equal(runScript('migrate.ts', ['purge-identities', '--confirm'], { DB_PATH }).status, 0);
  assert.equal(read(DB_PATH, 'SELECT * FROM legacy_identities').length, 0);
  assert.equal(read(DB_PATH, 'SELECT * FROM legacy_audit_details').length, 0);
  assert.deepEqual(history(DB_PATH), kept);
  removeDir(dir);
});

test('after migrating, old history stays with its owner only', async () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'old.db');
  const legacy = legacyDatabase(DB_PATH);
  assert.equal(runScript('migrate.ts', ['migrate'], { DB_PATH }).status, 0);
  const s = await startServer({ DB_PATH, ADMIN_PASSWORD });

  const stranger = new Browser(s.base);
  await stranger.register('20_29', 'female');
  assert.deepEqual((await stranger.call('GET', '/results')).data.results, []);

  const owner = new Browser(s.base);
  owner.jar.set('me_session', legacy.sessionToken);
  assert.equal((await owner.call('GET', '/auth/me')).status, 401, 'must still choose age range and gender');
  const entered = await owner.register('20_29', 'female');
  assert.equal(entered.status, 201);
  assert.ok(!entered.text.includes('old@example.com') && !entered.text.includes('ชื่อเดิม'));
  assert.equal((await owner.call('GET', '/results')).data.results.length, 1);

  const staff = new Browser(s.base);
  staff.jar.set('me_session', legacy.staffToken);
  await staff.register();
  assert.deepEqual((await staff.call('GET', '/results')).data.results, []);

  await s.stop();
  // The upgraded old user and two new registrations; the old staff row is not counted as a user.
  assert.equal(read(DB_PATH, 'SELECT id FROM users WHERE legacy_staff = 0').length, 3);
  assert.equal(read(DB_PATH, 'SELECT id FROM users WHERE legacy_staff = 1').length, 1);
  removeDir(dir);
});

test('an empty old database is upgraded without any command', async () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'empty.db');
  legacyDatabase(DB_PATH, { empty: true });
  const s = await startServer({ DB_PATH });
  await s.stop();
  assert.deepEqual(read(DB_PATH, 'PRAGMA user_version'), [{ user_version: 2 }]);
  removeDir(dir);
});
