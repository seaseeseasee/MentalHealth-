import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db, transaction } from './database.ts';
import { Browser, startServer } from './helpers.ts';

test('rollback undoes the first write on FK failure and releases pool slots', async () => {
  for (let i = 0; i < 5; i++) {
    await assert.rejects(transaction(async tx => {
      await tx.run("INSERT INTO users (public_id,avatar,consent_at) VALUES ('rollback','{}',UTC_TIMESTAMP())");
      await tx.run('INSERT INTO moods VALUES (?,UTC_DATE(),2)', -1);
    }), { code: 'ER_NO_REFERENCED_ROW_2' });
    assert.equal(await db.get("SELECT id FROM users WHERE public_id='rollback'"), undefined);
  }
});

test('parallel attempts, JSON export, mood upsert and deletion cascades', async () => {
  const server = await startServer({});
  try {
    const browser = new Browser(server.base);
    assert.equal((await browser.register()).status, 201);
    await db.run('UPDATE usage_events SET created_at = UTC_TIMESTAMP() - INTERVAL 1 HOUR');
    await Promise.all(Array.from({ length: 4 }, () => browser.call('GET', '/auth/me')));
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM usage_events'))?.n, 2);
    const attempts = await Promise.all(Array.from({ length: 4 }, () => browser.call('POST','/attempts',{ assessmentId:'st5' })));
    assert.deepEqual(attempts.map(a => a.status).sort(), [200,200,200,201]);
    assert.equal(new Set(attempts.map(a => a.data.attemptId)).size, 1);
    const answers = [1,1,1,1,1];
    const result = await browser.call('POST','/results',{ assessmentId:'st5', answers, attemptId: attempts[0].data.attemptId });
    assert.equal(result.status, 201);
    for (const mood of [1,4]) assert.equal((await browser.call('PUT','/moods/today',{ mood })).status, 200);
    const exported = (await browser.call('GET','/me/export')).data;
    assert.deepEqual(exported.results[0].answers, answers);
    assert.equal(exported.moods.length, 1);
    assert.equal(exported.moods[0].mood, 4);
    assert.equal((await browser.call('GET','/stats')).data.todayMood, 4);
    await assert.rejects(db.run('INSERT INTO moods SELECT * FROM moods'), { code:'ER_DUP_ENTRY' });
    await assert.rejects(db.run('UPDATE users SET avatar = ?', 'invalid'), { errno: 4025 });
    await browser.call('DELETE','/results/' + result.data.result.id);
    assert.equal((await db.get('SELECT result_id FROM assessment_attempts'))?.result_id, null);
    await browser.call('DELETE','/me');
    for (const table of ['sessions','users','moods','results','assessment_attempts','usage_events']) {
      assert.equal(await db.get('SELECT 1 FROM ' + table), undefined);
    }
  } finally {
    await server.stop();
  }
});
