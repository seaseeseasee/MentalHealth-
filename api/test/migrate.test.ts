// Upgrading a database written by the account-based version: nothing is changed without an explicit command,
// nothing is lost, and the backup restores the original.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ADMIN, Browser, removeDir, runScript, startServer, tempDir } from './helpers.ts';
import { legacyDatabase } from './legacy-db.ts';

const read = <T>(path: string, sql: string) => {
  const db = new DatabaseSync(path, { readOnly: true });
  const rows = db.prepare(sql).all().map((r) => ({ ...r })) as T[]; // plain objects so they compare by value
  db.close();
  return rows;
};
const snapshot = (path: string) => ({
  users: read(path, 'SELECT id, email, password_hash, display_name, role FROM users ORDER BY id'),
  results: read(path, 'SELECT id, user_id, assessment_id, answers, score, band_label, created_at FROM results ORDER BY id'),
  moods: read(path, 'SELECT user_id, day, mood FROM moods ORDER BY user_id, day')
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

test('backup, migrate and restore', () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'old.db');
  legacyDatabase(DB_PATH);
  const before = snapshot(DB_PATH);

  const status = runScript('migrate.ts', ['status'], { DB_PATH });
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /ต้อง migrate/);
  assert.ok(!status.stdout.includes('@example.com'), 'status reports counts only');

  const backup = join(dir, 'manual.bak');
  assert.equal(runScript('migrate.ts', ['backup', backup], { DB_PATH }).status, 0);
  assert.deepEqual(snapshot(backup), before);
  assert.notEqual(runScript('migrate.ts', ['backup', backup], { DB_PATH }).status, 0, 'never overwrites a backup');

  const done = runScript('migrate.ts', ['migrate'], { DB_PATH });
  assert.equal(done.status, 0, done.stderr);
  assert.ok(readdirSync(dir).some((f) => f.includes('.pre-v1-')), 'an automatic backup is made');
  assert.deepEqual(snapshot(DB_PATH), before, 'accounts, results and moods are all kept');
  assert.deepEqual(read(DB_PATH, 'PRAGMA user_version'), [{ user_version: 1 }]);
  assert.deepEqual(read(DB_PATH, 'PRAGMA foreign_key_check'), []);
  // Ids of deleted accounts are never handed out again.
  const db = new DatabaseSync(DB_PATH);
  const id = db.prepare(`INSERT INTO users (avatar, consent_at) VALUES ('{}', datetime('now'))`).run().lastInsertRowid;
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  db.close();
  assert.ok(Number(id) > 3);
  assert.equal(runScript('migrate.ts', ['migrate'], { DB_PATH }).status, 0, 'running it again is harmless');

  assert.notEqual(runScript('migrate.ts', ['restore', backup], { DB_PATH }).status, 0, 'restore needs --confirm');
  const restored = runScript('migrate.ts', ['restore', backup, '--confirm'], { DB_PATH });
  assert.equal(restored.status, 0, restored.stderr);
  assert.deepEqual(snapshot(DB_PATH), before);
  assert.deepEqual(read(DB_PATH, 'PRAGMA user_version'), [{ user_version: 0 }]);
  assert.ok(readdirSync(dir).some((f) => f.includes('.before-restore-')), 'the replaced database is kept');
  removeDir(dir);
});

test('after migrating, old history stays with its owner only', async () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'old.db');
  const legacy = legacyDatabase(DB_PATH);
  assert.equal(runScript('migrate.ts', ['migrate'], { DB_PATH }).status, 0);
  const s = await startServer({ DB_PATH, ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password });

  // A new visitor who happens to share the old user's sex starts with nothing.
  const stranger = new Browser(s.base);
  await stranger.enter('20-29', 'female');
  assert.deepEqual((await stranger.call('GET', '/results')).data.results, []);

  // A browser still holding the old signed-in cookie proves ownership and keeps its history.
  const owner = new Browser(s.base);
  owner.jar.set('me_session', legacy.sessionToken);
  assert.equal((await owner.call('GET', '/session')).data.profile, null, 'must still fill in the form');
  assert.equal((await owner.call('GET', '/results')).status, 401);
  const entered = await owner.enter('20-29', 'female');
  assert.equal(entered.status, 201);
  assert.ok(!entered.text.includes('old@example.com') && !entered.text.includes('ชื่อเดิม'));
  assert.equal((await owner.call('GET', '/results')).data.results.length, 1);
  assert.ok(!(await owner.call('GET', '/me/export')).text.includes('old@example.com'));

  // A legacy staff cookie is not turned into an assessment profile.
  const staff = new Browser(s.base);
  staff.jar.set('me_session', legacy.staffToken);
  await staff.enter();
  assert.deepEqual((await staff.call('GET', '/results')).data.results, []);

  // The existing staff account still signs in with its old password.
  assert.equal((await new Browser(s.base).adminLogin('oldstaff@example.com', 'password123')).status, 200);

  await s.stop();
  assert.deepEqual(read(DB_PATH, `SELECT role FROM users WHERE email = '${ADMIN.email}'`), [{ role: 'admin' }]);
  assert.ok(existsSync(DB_PATH));
  removeDir(dir);
});

test('an empty old database is upgraded without any command', async () => {
  const dir = tempDir('mindease-mig-');
  const DB_PATH = join(dir, 'empty.db');
  legacyDatabase(DB_PATH, { empty: true });
  const s = await startServer({ DB_PATH });
  await s.stop();
  assert.deepEqual(read(DB_PATH, 'PRAGMA user_version'), [{ user_version: 1 }]);
  removeDir(dir);
});

