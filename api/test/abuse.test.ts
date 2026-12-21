import { db } from './database.ts';
// Limits on anonymous writes, so a script cannot inflate the statistics or fill the disk.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser, startServer, type Server } from './helpers.ts';

let server: Server;

before(async () => {
  server = await startServer({ });
});
after(async () => {
  await server.stop();
});

const count = async (table: string) => {
  const n = (await db.get(`SELECT COUNT(*) AS n FROM ${table}`) as { n: number }).n;
  return n;
};
const ST5 = [0, 0, 0, 0, 0];

test('one session cannot submit or open questionnaires without end', async () => {
  const greedy = new Browser(server.base);
  await greedy.register();
  const results: number[] = [];
  for (let i = 0; i < 35; i++) results.push((await greedy.call('POST', '/results', { assessmentId: 'st5', answers: ST5 })).status);
  assert.deepEqual(results, [...Array(30).fill(201), ...Array(5).fill(429)]);
  assert.equal(await count('results'), 30);

  const attempts: number[] = [];
  for (let i = 0; i < 65; i++) attempts.push((await greedy.call('POST', '/attempts', { assessmentId: 'phq9' })).status);
  assert.equal(attempts.filter((s) => s === 429).length, 5);

  // Someone else is not affected.
  const other = new Browser(server.base);
  await other.register();
  assert.equal((await other.call('POST', '/results', { assessmentId: 'st5', answers: ST5 })).status, 201);
});

test('new visits from one address are capped, while visits already open keep working', async () => {
  const regular = new Browser(server.base);
  assert.equal((await regular.visit()).status, 200);
  const before = await count('visits');

  const statuses: number[] = [];
  for (let i = 0; i < 350; i++) statuses.push((await new Browser(server.base).visit()).status); // never keeps a cookie
  assert.ok(statuses.includes(429), 'the flood is refused');
  assert.ok(await count('visits') <= 300, `at most 300 visit rows, got ${await count('visits')}`);
  assert.ok(await count('visits') > before);

  const rows = await count('visits');
  for (let i = 0; i < 20; i++) assert.equal((await regular.visit()).status, 200);
  assert.equal(await count('visits'), rows);
  // Registering still works when the cap is reached; it just does not add a visit row.
  assert.equal((await new Browser(server.base).register()).status, 201);
  assert.equal(await count('visits'), rows);
});
