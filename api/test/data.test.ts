import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers.ts';
import { db } from './database.ts';

async function setup() {
  await db.run('DELETE FROM users');
  await db.run("INSERT INTO users (id,public_id,avatar,consent_at,legacy_staff) VALUES (1,UUID(),'{}',UTC_TIMESTAMP(),0),(2,UUID(),'{}',UTC_TIMESTAMP(),1)");
  await db.run("INSERT INTO legacy_identities (user_id,email,display_name,role) VALUES (1,'old@example.com','ชื่อเดิม','user'),(2,'oldstaff@example.com',NULL,'admin')");
  await db.run("INSERT INTO results (user_id,assessment_id,answers,score,max_score,level,band_label) VALUES (1,'st5','[1,1,1,1,1]',5,15,'good','ทดสอบ')");
  await db.run("INSERT INTO moods VALUES (1,UTC_DATE(),2)");
  const count = async (table: string, where = '1') => (await db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))!.n;
  const run = (...args: string[]) => runScript('data.ts', args, {});
  return { count, run };
}

test('a former account holder can be given their data', async () => {
  const { run } = await setup();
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

});

test('deleting an account previews first, then removes everything of that person only', async () => {
  const { count, run } = await setup();
  const preview = run('delete-account', 'old@example.com');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /--confirm/);
  assert.equal(await count('legacy_identities', `email = 'old@example.com'`), 1);

  assert.equal(run('delete-account', 'old@example.com', '--confirm').status, 0);
  assert.equal(await count('legacy_identities', `email = 'old@example.com'`), 0);
  assert.equal(await count('users', 'id = 1'), 0);
  assert.equal(await count('results'), 0);
  assert.equal(await count('moods'), 0);
  assert.equal(await count('legacy_identities', `email = 'oldstaff@example.com'`), 1);
  assert.equal(await count('admin_audit', `detail LIKE '%@%'`), 0, 'the audit entry keeps no address');
  assert.notEqual(run('delete-account', 'oldstaff@example.com', '--confirm').status, 0, 'staff accounts are not deleted here');

});

test('purging inactive profiles keeps active, signed-in, staff and (by default) former accounts', async () => {
  const { count, run } = await setup();
  const profile = async (days: number) => (await db.run(`INSERT INTO users (public_id, avatar, consent_at, created_at, age_range, gender)
      VALUES (UUID(), '{}', UTC_TIMESTAMP(), UTC_TIMESTAMP() - INTERVAL ? DAY, '20_29', 'female')`, days)).insertId;
  const idle = await profile(500);
  const recentlyUsed = await profile(500);
  await db.run(`INSERT INTO usage_events (user_id, type) VALUES (${recentlyUsed}, 'visit')`);
  const signedIn = await profile(500);
  await db.run(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('h', ${signedIn}, UTC_TIMESTAMP() + INTERVAL 1 DAY)`);
  const fresh = await profile(1);
  await db.run(`UPDATE users SET created_at = UTC_TIMESTAMP() - INTERVAL 500 DAY WHERE id IN (1, 2)`);
  await db.run(`UPDATE results SET created_at = UTC_TIMESTAMP() - INTERVAL 500 DAY`);
  await db.run(`UPDATE moods SET day = UTC_DATE() - INTERVAL 500 DAY`);
  await db.run(`DELETE FROM sessions WHERE user_id IN (1, 2)`);
  const ids = async () => (await db.all('SELECT id FROM users ORDER BY id')).map((r) => r.id);
  const all = (await ids());

  for (const bad of [[], ['--days', '5'], ['--days', 'x']]) assert.notEqual(run('purge-inactive', ...bad).status, 0, bad.join(' '));
  const preview = run('purge-inactive', '--days', '365');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /1 โปรไฟล์/);
  assert.deepEqual((await ids()), all, 'a preview deletes nothing');

  assert.equal(run('purge-inactive', '--days', '365', '--confirm').status, 0);
  assert.deepEqual((await ids()), all.filter((id) => id !== idle));
  assert.ok((await ids()).includes(fresh));
  assert.equal(await count('results'), 1);

  assert.equal(run('purge-inactive', '--days', '365', '--include-accounts', '--confirm').status, 0);
  assert.ok(!(await ids()).includes(1), 'the idle former account is removed only when asked');
  assert.ok((await ids()).includes(2), 'staff stay');
  assert.equal(await count('results'), 0);

});
