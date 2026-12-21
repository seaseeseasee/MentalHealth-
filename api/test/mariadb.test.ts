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
    const body = { assessmentId: 'st5', answers, attemptId: attempts[0].data.attemptId };
    const submissions = await Promise.all(Array.from({ length: 4 }, () => browser.call('POST', '/results', body)));
    assert.deepEqual(submissions.map(s => s.status).sort(), [200, 200, 200, 201]);
    assert.equal(new Set(submissions.map(s => s.data.result.id)).size, 1);
    const result = submissions[0];
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM results'))?.n, 1);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM assessment_attempts'))?.n, 1);
    assert.equal((await browser.call('POST','/results',{ ...body, answers: [0,0,0,0,0] })).status, 409);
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

test('registration rolls back user, session and visit when usage logging fails', async () => {
  const server = await startServer({});
  try {
    // This file has its own short-lived database. Simulate a fault on the last write.
    await db.run(`CREATE TRIGGER simulate_usage_failure BEFORE INSERT ON usage_events
      FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test failure'`);
    const before = await db.get('SELECT COUNT(*) AS n FROM visits');
    const browser = new Browser(server.base);
    assert.equal((await browser.register()).status, 500);
    assert.equal(browser.jar.size, 0);
    assert.deepEqual(await db.get('SELECT COUNT(*) AS n FROM visits'), before);
    assert.equal(await db.get('SELECT 1 FROM users'), undefined);
    assert.equal(await db.get('SELECT 1 FROM sessions'), undefined);
  } finally {
    await server.stop();
  }
});
