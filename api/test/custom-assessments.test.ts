import { db } from './database.ts';
// Administrator-defined assessments: validation, permissions, taking and scoring them, edit locks, audit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_PASSWORD, ANALYST_PASSWORD, Browser, startServer, type Server } from './helpers.ts';

let server: Server;
let base: string;

const good = (over: Record<string, unknown> = {}) => ({
  id: 'sleep7', code: 'SLP-7', name: 'แบบประเมินการนอนหลับ', category: 'life', icon: 'moon', minutes: 3,
  source: 'ทีมงานทดลอง', intro: 'ดูคุณภาพการนอนใน 2 สัปดาห์ที่ผ่านมา', prompt: 'ในช่วง 2 สัปดาห์ที่ผ่านมา',
  direction: 'lower-better',
  scale: [{ label: 'ไม่เลย', value: 0 }, { label: 'บางวัน', value: 1 }, { label: 'บ่อย', value: 2 }],
  items: [{ text: 'นอนหลับยาก' }, { text: 'ตื่นกลางดึก' }, { text: 'รู้สึกสดชื่นหลังตื่น', reverse: true }],
  bands: [
    { min: 0, max: 2, level: 'good', label: 'นอนหลับดี', summary: 'การนอนอยู่ในเกณฑ์ดี', advice: ['รักษาเวลานอนให้สม่ำเสมอ'] },
    { min: 3, max: 4, level: 'mild', label: 'ควรดูแล', summary: 'เริ่มมีปัญหาการนอน' },
    { min: 5, max: 6, level: 'moderate', label: 'นอนไม่ดี', summary: 'การนอนมีปัญหาชัดเจน' }
  ],
  ...over
});

before(async () => { server = await startServer({ ADMIN_PASSWORD, ANALYST_PASSWORD }); base = server.base; });
after(async () => { await server.stop(); });

const as = async (pw: string) => { const b = new Browser(base); await b.adminLogin(pw); return b; };

test('only administrators can create or edit; anyone signed in as staff can list', async () => {
  for (const [m, p] of [['GET', '/admin/custom-assessments'], ['POST', '/admin/custom-assessments'], ['PUT', '/admin/custom-assessments/sleep7']] as const) {
    assert.equal((await new Browser(base).call(m, p, m === 'GET' ? undefined : good())).status, 401, 'nobody ' + p);
    const analyst = await as(ANALYST_PASSWORD);
    assert.equal((await analyst.call(m, p, m === 'GET' ? undefined : good())).status, 403, 'analyst ' + p);
  }
});

test('invalid definitions are rejected with a reason', async () => {
  const admin = await as(ADMIN_PASSWORD);
  const bad: [string, Record<string, unknown>][] = [
    ['id clashes with a built-in', { id: 'phq9' }],
    ['bad id', { id: 'Bad Id!' }],
    ['unknown field', { extra: 1 }],
    ['no items', { items: [] }],
    ['bands start above 0', { bands: [{ min: 1, max: 6, level: 'good', label: 'a', summary: 'b' }, { min: 7, max: 8, level: 'mild', label: 'c', summary: 'd' }] }],
    ['gap between bands', { bands: [{ min: 0, max: 2, level: 'good', label: 'a', summary: 'b' }, { min: 4, max: 6, level: 'mild', label: 'c', summary: 'd' }] }],
    ['bands stop short of the maximum', { bands: [{ min: 0, max: 2, level: 'good', label: 'a', summary: 'b' }, { min: 3, max: 4, level: 'mild', label: 'c', summary: 'd' }] }],
    ['duplicate scale scores', { scale: [{ label: 'a', value: 0 }, { label: 'b', value: 0 }] }],
    ['unknown icon', { icon: 'rocket' }],
    ['unknown level', { bands: [{ min: 0, max: 3, level: 'x', label: 'a', summary: 'b' }, { min: 4, max: 6, level: 'mild', label: 'c', summary: 'd' }] }],
    ['status cannot be set', { status: 'standard' }]
  ];
  for (const [name, over] of bad) {
    const res = await admin.call('POST', '/admin/custom-assessments', good(over));
    assert.equal(res.status, 400, `${name}: ${res.status}`);
    assert.ok(typeof res.data.error === 'string' && res.data.error.length > 3, name);
  }
  assert.equal((await admin.call('POST', '/admin/custom-assessments', 'text')).status, 400);
});

test('a new assessment appears for respondents as a trial version and is scored by its own bands', async () => {
  const admin = await as(ADMIN_PASSWORD);
  const made = await admin.call('POST', '/admin/custom-assessments', good());
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.equal(made.data.assessment.status, 'draft');
  assert.equal((await admin.call('POST', '/admin/custom-assessments', good())).status, 409, 'same id twice');

  const pub = await new Browser(base).call('GET', '/assessments/custom');
  assert.equal(pub.status, 200);
  assert.ok(pub.data.assessments.some((a: any) => a.id === 'sleep7' && a.status === 'draft'));

  const user = new Browser(base); await user.register();
  const att = await user.call('POST', '/attempts', { assessmentId: 'sleep7' });
  assert.equal(att.status, 201);
  // 2 + 2 + reversed(0 -> 2) = 6 -> "นอนไม่ดี"
  const r = await user.call('POST', '/results', { assessmentId: 'sleep7', answers: [2, 2, 0], attemptId: att.data.attemptId });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.result.score, 6);
  assert.equal(r.data.result.level, 'moderate');
  assert.equal(r.data.result.bandLabel, 'นอนไม่ดี');
  assert.equal((await user.call('POST', '/results', { assessmentId: 'sleep7', answers: [2, 2] })).status, 400, 'wrong number of answers');
  assert.equal((await user.call('POST', '/results', { assessmentId: 'sleep7', answers: [2, 2, 3] })).status, 400, 'answer outside the scale');
});

test('once results exist, scoring structure is locked but wording can change', async () => {
  const admin = await as(ADMIN_PASSWORD);
  const list = await admin.call('GET', '/admin/custom-assessments');
  const item = list.data.items.find((x: any) => x.assessment.id === 'sleep7');
  assert.equal(item.results, 1);
  const wording = good({ name: 'แบบประเมินการนอน (ปรับชื่อ)', items: [{ text: 'นอนหลับยากมาก' }, { text: 'ตื่นกลางดึก' }, { text: 'รู้สึกสดชื่นหลังตื่น', reverse: true }] });
  assert.equal((await admin.call('PUT', '/admin/custom-assessments/sleep7', wording)).status, 200);
  assert.equal((await admin.call('PUT', '/admin/custom-assessments/sleep7', good({ items: [{ text: 'a' }, { text: 'b' }] , bands: [
    { min: 0, max: 1, level: 'good', label: 'a', summary: 'b' }, { min: 2, max: 4, level: 'mild', label: 'c', summary: 'd' }] }))).status, 409, 'item count change');
  assert.equal((await admin.call('PUT', '/admin/custom-assessments/sleep7', good({ direction: 'higher-better' }))).status, 409);
  assert.equal((await admin.call('PUT', '/admin/custom-assessments/sleep7', good({ id: 'other_id' }))).status, 400, 'id in body must match');
  assert.equal((await admin.call('PUT', '/admin/custom-assessments/nope', good({ id: 'nope' }))).status, 404);
  assert.equal((await admin.call('PUT', '/admin/custom-assessments/phq9', good({ id: 'phq9' }))).status, 404, 'built-in ones are not editable here');
});

test('without results the whole definition can change, and changes are audited without content', async () => {
  const admin = await as(ADMIN_PASSWORD);
  assert.equal((await admin.call('POST', '/admin/custom-assessments', good({ id: 'focus4', code: 'FOC-4', items: [{ text: 'ข้อ 1' }] , bands: [
    { min: 0, max: 1, level: 'good', label: 'ดี', summary: 's' }, { min: 2, max: 2, level: 'severe', label: 'สูง', summary: 's' }] }))).status, 201);
  const up = await admin.call('PUT', '/admin/custom-assessments/focus4', good({ id: 'focus4', code: 'FOC-4', direction: 'higher-better' }));
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const logs = (await admin.call('GET', '/admin/audit-logs?limit=100')).data.items.map((x: any) => x.action);
  assert.ok(logs.includes('assessment_create') && logs.includes('assessment_update'));
});

test('a custom assessment can be switched off like the built-in ones and shows in the admin lists', async () => {
  const admin = await as(ADMIN_PASSWORD);
  assert.equal((await admin.call('PUT', '/admin/assessment-settings/sleep7', { enabled: false })).status, 200);
  assert.ok((await new Browser(base).call('GET', '/assessments/availability')).data.disabled.includes('sleep7'));
  const settings = (await admin.call('GET', '/admin/assessment-settings')).data.assessments;
  assert.ok(settings.some((a: any) => a.id === 'sleep7'));
  const d = (await admin.call('GET', `/admin/assessments/duration`)).data;
  assert.ok(d.rows.some((r: any) => r.id === 'sleep7'), 'analytics include it');
});

test('the definitions survive a restart because they are stored in the database', async () => {
  const row = await db.get(`SELECT COUNT(*) AS n FROM custom_assessments`) as { n: number };
  assert.ok(Number(row.n) >= 2);
  await server.stop();
  server = await startServer({ ADMIN_PASSWORD, ANALYST_PASSWORD });
  base = server.base;
  assert.ok((await new Browser(base).call('GET', '/assessments/custom')).data.assessments.some((a: any) => a.id === 'sleep7'));
});
