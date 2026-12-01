// Operator commands for data-subject requests and retention. Nothing is deleted without --confirm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { removeDir, runScript, tempDir } from './helpers.ts';
import { legacyDatabase } from './legacy-db.ts';

function setup() {
  const dir = tempDir('mindease-data-');
  const DB_PATH = join(dir, 'd.db');
  legacyDatabase(DB_PATH); // user 1 old@example.com (1 result, 1 mood), user 2 is staff
  assert.equal(runScript('migrate.ts', ['migrate'], { DB_PATH }).status, 0);
  const sql = <T = { n: number }>(q: string) => {
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA foreign_keys = ON');
    const rows = db.prepare(q).all().map((r) => ({ ...r })) as T[];
    db.close();
    return rows;
  };
  const count = (table: string, where = '1') => sql(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0].n;
  const run = (...args: string[]) => runScript('data.ts', args, { DB_PATH });
  return { dir, sql, count, run };
}

test('a former account holder can be given their data', () => {
  const { dir, run } = setup();
  const out = run('export-account', 'OLD@example.com');
  assert.equal(out.status, 0, out.stderr);
  const data = JSON.parse(out.stdout);
  assert.equal(data.account.email, 'old@example.com');
  assert.equal(data.account.displayName, 'ชื่อเดิม');
  assert.equal(data.results.length, 1);
  assert.deepEqual(data.results[0].answers, [1, 1, 1, 1, 1]);
  assert.equal(data.moods.length, 1);
  assert.ok(!out.stdout.includes('password'), 'the password hash is not part of the export');
  assert.notEqual(run('export-account', 'nobody@example.com').status, 0);
  removeDir(dir);
});

test('deleting an account previews first, then removes everything of that person only', () => {
  const { dir, count, run } = setup();
  const preview = run('delete-account', 'old@example.com');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /--confirm/);
  assert.equal(count('legacy_identities', `email = 'old@example.com'`), 1);

  assert.equal(run('delete-account', 'old@example.com', '--confirm').status, 0);
  assert.equal(count('legacy_identities', `email = 'old@example.com'`), 0);
  assert.equal(count('users', 'id = 1'), 0);
  assert.equal(count('results'), 0);
  assert.equal(count('moods'), 0);
  assert.equal(count('legacy_identities', `email = 'oldstaff@example.com'`), 1);
  assert.equal(count('admin_audit', `detail LIKE '%@%'`), 0, 'the audit entry keeps no address');
  assert.notEqual(run('delete-account', 'oldstaff@example.com', '--confirm').status, 0, 'staff accounts are not deleted here');
  removeDir(dir);
});

test('purging inactive profiles keeps active, signed-in, staff and (by default) former accounts', () => {
  const { dir, sql, count, run } = setup();
  const profile = (created: string) => sql<{ id: number }>(`INSERT INTO users (public_id, avatar, consent_at, created_at, age_range, gender)
      VALUES (hex(randomblob(16)), '{}', datetime('now'), datetime('now', '${created}'), '20_29', 'female') RETURNING id`)[0].id;
  const idle = profile('-500 days');
  const recentlyUsed = profile('-500 days');
  sql(`INSERT INTO usage_events (user_id, type) VALUES (${recentlyUsed}, 'visit')`);
  const signedIn = profile('-500 days');
  sql(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('h', ${signedIn}, datetime('now', '+1 day'))`);
  const fresh = profile('-1 days');
  sql(`UPDATE users SET created_at = datetime('now', '-500 days') WHERE id IN (1, 2)`);
  sql(`UPDATE results SET created_at = datetime('now', '-500 days')`);
  sql(`UPDATE moods SET day = date('now', '-500 days')`);
  sql(`DELETE FROM sessions WHERE user_id IN (1, 2)`);
  const ids = () => sql<{ id: number }>('SELECT id FROM users ORDER BY id').map((r) => r.id);
  const all = ids();

  for (const bad of [[], ['--days', '5'], ['--days', 'x']]) assert.notEqual(run('purge-inactive', ...bad).status, 0, bad.join(' '));
  const preview = run('purge-inactive', '--days', '365');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /1 โปรไฟล์/);
  assert.deepEqual(ids(), all, 'a preview deletes nothing');

  assert.equal(run('purge-inactive', '--days', '365', '--confirm').status, 0);
  assert.deepEqual(ids(), all.filter((id) => id !== idle));
  assert.ok(ids().includes(fresh));
  assert.equal(count('results'), 1);

  assert.equal(run('purge-inactive', '--days', '365', '--include-accounts', '--confirm').status, 0);
  assert.ok(!ids().includes(1), 'the idle former account is removed only when asked');
  assert.ok(ids().includes(2), 'staff stay');
  assert.equal(count('results'), 0);
  removeDir(dir);
});
