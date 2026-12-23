import { db } from './database.ts';
// Staff accounts: creation, sign-in, roles, suspension, password reset, audit trail. Every rule is enforced by the API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_PASSWORD, ANALYST_PASSWORD, Browser, startServer, type Server } from './helpers.ts';

let server: Server;
let base: string;
const PW = 'first-staff-password-1';

before(async () => {
  server = await startServer({ ADMIN_PASSWORD, ANALYST_PASSWORD });
  base = server.base;
});
after(async () => { await server.stop(); });

async function systemAdmin() {
  const b = new Browser(base);
  assert.equal((await b.adminLogin()).status, 200);
  return b;
}
const create = (b: Browser, username: string, role = 'staff', password = PW) =>
  b.call('POST', '/admin/staff-users', { username, role, password });
const login = (username: string, password: string) => new Browser(base).call('POST', '/admin/login', { username, password });

test('only administrators can reach account management, audit logs and system status', async () => {
  const paths: [string, string][] = [
    ['GET', '/admin/staff-users'], ['POST', '/admin/staff-users'], ['PUT', '/admin/staff-users/1'],
    ['PATCH', '/admin/staff-users/1/status'], ['POST', '/admin/staff-users/1/reset-password'],
    ['GET', '/admin/audit-logs'], ['GET', '/admin/system']
  ];
  const nobody = new Browser(base);
  for (const [m, p] of paths) assert.equal((await nobody.call(m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`);

  const visitor = new Browser(base);
  await visitor.register();
  for (const [m, p] of paths) assert.equal((await visitor.call(m, p, m === 'GET' ? undefined : {})).status, 401, `visitor ${m} ${p}`);

  const analyst = new Browser(base);
  assert.equal((await analyst.adminLogin(ANALYST_PASSWORD)).status, 200);
  for (const [m, p] of paths) assert.equal((await analyst.call(m, p, m === 'GET' ? undefined : {})).status, 403, `analyst ${m} ${p}`);
});

test('an administrator creates an account; the password is stored only as a hash', async () => {
  const admin = await systemAdmin();
  const made = await create(admin, 'nurse01');
  assert.equal(made.status, 201);
  assert.equal(made.data.user.username, 'nurse01');
  assert.equal(made.data.user.role, 'staff');
  assert.equal(made.data.user.active, true);
  assert.ok(!JSON.stringify(made.data).includes(PW) && !('password' in made.data.user) && !('passwordHash' in made.data.user));

  const row = await db.get(`SELECT password_hash, role FROM staff_users WHERE username = 'nurse01'`) as { password_hash: string; role: string };
  assert.match(row.password_hash, /^scrypt\$/);
  assert.ok(!row.password_hash.includes(PW));
  assert.equal(row.role, 'staff');

  assert.equal((await create(admin, 'nurse01')).status, 409, 'duplicate username');
  assert.equal((await create(admin, 'NURSE01')).status, 409, 'username is not case sensitive');
});

test('invalid account data is rejected before it reaches the database', async () => {
  const admin = await systemAdmin();
  const bad: [string, unknown][] = [
    ['short password', { username: 'okname', role: 'staff', password: 'short' }],
    ['password equal to the username', { username: 'abcdefghijklm', role: 'staff', password: 'abcdefghijklm' }],
    ['password too long', { username: 'okname2', role: 'staff', password: 'x'.repeat(200) }],
    ['username with spaces', { username: 'bad name', role: 'staff', password: PW }],
    ['username too short', { username: 'ab', role: 'staff', password: PW }],
    ['username with an e-mail address', { username: 'a@b.co', role: 'staff', password: PW }],
    ['unknown role', { username: 'okname3', role: 'root', password: PW }],
    ['no role', { username: 'okname4', password: PW }],
    ['unexpected field', { username: 'okname5', role: 'staff', password: PW, active: false, id: 9 }],
    ['not an object', 'text'],
    ['array', []]
  ];
  for (const [what, body] of bad) assert.equal((await admin.call('POST', '/admin/staff-users', body)).status, 400, what);
  assert.equal(Number((await db.get(`SELECT COUNT(*) AS n FROM staff_users WHERE username LIKE 'okname%'`) as { n: number }).n), 0);
});

test('a new account signs in with its own role; staff cannot manage anything', async () => {
  const admin = await systemAdmin();
  await create(admin, 'analyst02');
  const staff = new Browser(base);
  const res = await staff.call('POST', '/admin/login', { username: 'analyst02', password: PW });
  assert.equal(res.status, 200);
  assert.equal(res.data.staff.username, 'analyst02');
  assert.equal(res.data.staff.role, 'analyst');
  assert.equal((await staff.call('GET', '/admin/me')).data.staff.username, 'analyst02');

  assert.equal((await staff.call('GET', '/admin/overview')).status, 200, 'staff may read the analytics');
  assert.equal((await staff.call('PUT', '/admin/settings', { minGroupSize: 5 })).status, 403, 'but not change settings');
  assert.equal((await staff.call('GET', '/admin/staff-users')).status, 403);
  assert.equal((await staff.call('POST', '/admin/staff-users', { username: 'sneaky01', role: 'admin', password: PW })).status, 403);

  const row = await db.get(`SELECT last_login_at FROM staff_users WHERE username = 'analyst02'`) as { last_login_at: string | null };
  assert.ok(row.last_login_at, 'last sign-in is recorded');

  assert.equal((await login('analyst02', 'the-wrong-password-1')).status, 401);
  assert.equal((await login('no-such-user', PW)).status, 401);
  assert.equal((await login('analyst02', 'the-wrong-password-1')).data.error, (await login('no-such-user', PW)).data.error,
    'an unknown name and a wrong password look the same');
});

test('suspending an account ends its session at once and blocks sign-in until it is enabled again', async () => {
  const admin = await systemAdmin();
  const made = await create(admin, 'temp03');
  const id = made.data.user.id;
  const staff = new Browser(base);
  await staff.call('POST', '/admin/login', { username: 'temp03', password: PW });
  assert.equal((await staff.call('GET', '/admin/overview')).status, 200);

  assert.equal((await admin.call('PATCH', `/admin/staff-users/${id}/status`, { active: false })).status, 200);
  assert.equal((await staff.call('GET', '/admin/overview')).status, 401, 'the open session stops working immediately');
  assert.equal((await login('temp03', PW)).status, 401, 'sign-in is refused while suspended');

  assert.equal((await admin.call('PATCH', `/admin/staff-users/${id}/status`, { active: true })).status, 200);
  assert.equal((await login('temp03', PW)).status, 200);
  assert.equal((await admin.call('PATCH', `/admin/staff-users/${id}/status`, { active: 'no' })).status, 400);
  assert.equal((await admin.call('PATCH', '/admin/staff-users/999999/status', { active: false })).status, 404);
  assert.equal((await admin.call('PATCH', '/admin/staff-users/abc/status', { active: false })).status, 404);
});

test('changing a role applies to the open session straight away', async () => {
  const admin = await systemAdmin();
  const id = (await create(admin, 'promote04')).data.user.id;
  const user = new Browser(base);
  await user.call('POST', '/admin/login', { username: 'promote04', password: PW });
  assert.equal((await user.call('GET', '/admin/staff-users')).status, 403);

  assert.equal((await admin.call('PUT', `/admin/staff-users/${id}`, { role: 'admin' })).data.user.role, 'admin');
  assert.equal((await user.call('GET', '/admin/staff-users')).status, 200);
  assert.equal((await user.call('GET', '/admin/me')).data.staff.role, 'admin');

  await admin.call('PUT', `/admin/staff-users/${id}`, { role: 'staff' });
  assert.equal((await user.call('GET', '/admin/staff-users')).status, 403);
  assert.equal((await admin.call('PUT', `/admin/staff-users/${id}`, { role: 'owner' })).status, 400);
  assert.equal((await admin.call('PUT', `/admin/staff-users/${id}`, { role: 'staff', username: 'renamed' })).status, 400);
});

test('an administrator cannot lock themselves out or give a password to nobody', async () => {
  const system = await systemAdmin();
  const id = (await create(system, 'boss05', 'admin')).data.user.id;
  const boss = new Browser(base);
  assert.equal((await boss.call('POST', '/admin/login', { username: 'boss05', password: PW })).data.staff.role, 'admin');
  assert.equal((await boss.call('PATCH', `/admin/staff-users/${id}/status`, { active: false })).status, 409);
  assert.equal((await boss.call('PUT', `/admin/staff-users/${id}`, { role: 'staff' })).status, 409);
  assert.equal((await boss.call('GET', '/admin/me')).status, 200, 'still signed in');

  // An account administrator can manage everyone else.
  const other = (await create(boss, 'colleague06')).data.user.id;
  assert.equal((await boss.call('PATCH', `/admin/staff-users/${other}/status`, { active: false })).status, 200);
});

test('resetting a password replaces it and ends that account\'s sessions', async () => {
  const admin = await systemAdmin();
  const id = (await create(admin, 'reset07')).data.user.id;
  const user = new Browser(base);
  await user.call('POST', '/admin/login', { username: 'reset07', password: PW });

  const NEW = 'a-brand-new-password-2';
  assert.equal((await admin.call('POST', `/admin/staff-users/${id}/reset-password`, { password: 'short' })).status, 400);
  assert.equal((await admin.call('POST', `/admin/staff-users/${id}/reset-password`, { password: NEW })).status, 200);
  assert.equal((await user.call('GET', '/admin/overview')).status, 401);
  assert.equal((await login('reset07', PW)).status, 401);
  assert.equal((await login('reset07', NEW)).status, 200);
});

test('an account changes its own password only after proving the current one', async () => {
  const admin = await systemAdmin();
  await create(admin, 'self08');
  const user = new Browser(base);
  await user.call('POST', '/admin/login', { username: 'self08', password: PW });
  const NEW = 'my-own-new-password-3';
  assert.equal((await user.call('POST', '/admin/me/password', { currentPassword: 'wrong-current-pass', newPassword: NEW })).status, 401);
  assert.equal((await user.call('POST', '/admin/me/password', { currentPassword: PW, newPassword: 'short' })).status, 400);
  assert.equal((await user.call('POST', '/admin/me/password', { currentPassword: PW, newPassword: NEW })).status, 200);
  assert.equal((await login('self08', PW)).status, 401);
  assert.equal((await login('self08', NEW)).status, 200);
  // The shared environment password belongs to no account and cannot be changed here.
  assert.equal((await admin.call('POST', '/admin/me/password', { currentPassword: ADMIN_PASSWORD, newPassword: NEW })).status, 400);
});

test('the list can be searched, filtered and paged, and counts accounts', async () => {
  const admin = await systemAdmin();
  const all = await admin.call('GET', '/admin/staff-users?limit=100');
  assert.equal(all.status, 200);
  assert.ok(all.data.total >= 7);
  assert.equal(all.data.counts.total, all.data.total);
  assert.equal(all.data.counts.active + all.data.counts.disabled, all.data.counts.total);
  assert.ok(all.data.items.every((u: any) => !('passwordHash' in u) && !('password_hash' in u)));
  assert.ok(all.data.items.every((u: any) => typeof u.createdAt === 'string'));

  const found = await admin.call('GET', '/admin/staff-users?q=nurse');
  assert.deepEqual(found.data.items.map((u: any) => u.username), ['nurse01']);
  assert.equal((await admin.call('GET', '/admin/staff-users?role=admin')).data.items.every((u: any) => u.role === 'admin'), true);
  const page = await admin.call('GET', '/admin/staff-users?limit=2&page=2');
  assert.equal(page.data.items.length, 2);
  assert.equal(page.data.page, 2);
  // Search text is data, not SQL.
  assert.equal((await admin.call('GET', `/admin/staff-users?q=${encodeURIComponent("' OR 1=1 --")}`)).data.items.length, 0);
  for (const q of ['limit=0', 'limit=101', 'page=0', 'role=root', 'status=maybe', 'page=1e3']) {
    assert.equal((await admin.call('GET', `/admin/staff-users?${q}`)).status, 400, q);
  }
});

test('every change is recorded with who made it and never with a password', async () => {
  const admin = await systemAdmin();
  const logs = await admin.call('GET', '/admin/audit-logs?limit=100');
  assert.equal(logs.status, 200);
  const actions = logs.data.items.map((x: any) => x.action);
  for (const a of ['staff_create', 'staff_disable', 'staff_enable', 'staff_role', 'staff_reset_password', 'staff_change_password']) {
    assert.ok(actions.includes(a), `missing ${a} in ${actions.join(',')}`);
  }
  const text = JSON.stringify(logs.data);
  for (const secret of [PW, 'a-brand-new-password-2', 'my-own-new-password-3', ADMIN_PASSWORD]) assert.ok(!text.includes(secret));

  const byAccount = logs.data.items.find((x: any) => x.action === 'staff_create' && x.actor === 'boss05');
  assert.ok(byAccount, 'an action by an account names that account');
  assert.ok(logs.data.items.some((x: any) => x.actor === 'system'), 'the shared environment password is recorded as "system"');
  assert.match(byAccount.detail, /colleague06/);

  const only = await admin.call('GET', '/admin/audit-logs?action=staff_disable');
  assert.ok(only.data.items.length > 0 && only.data.items.every((x: any) => x.action === 'staff_disable'));
  assert.equal((await admin.call('GET', '/admin/audit-logs?action=' + encodeURIComponent("x' OR '1'='1"))).data.items.length, 0);
  assert.equal((await admin.call('GET', '/admin/audit-logs?from=2999-01-01&to=2999-01-02')).status, 400);
  assert.equal((await admin.call('GET', '/admin/audit-logs?limit=1000')).status, 400);
});

test('system status reports the API and the database without secrets', async () => {
  const admin = await systemAdmin();
  const s = await admin.call('GET', '/admin/system');
  assert.equal(s.status, 200);
  assert.equal(s.data.api.ok, true);
  assert.equal(s.data.database.ok, true);
  assert.ok(typeof s.data.database.latencyMs === 'number');
  assert.match(s.data.database.version, /MariaDB|^\d/);
  assert.ok(s.data.staff.total >= 7 && s.data.staff.active + s.data.staff.disabled === s.data.staff.total);
  assert.ok(!/password|secret|DB_|mysql:\/\//i.test(JSON.stringify(s.data)));
});

// Last: it locks sign-in for this address.
test('repeated wrong passwords for one account are slowed down', async () => {
  const admin = await systemAdmin();
  await create(admin, 'guess09');
  const codes: number[] = [];
  for (let i = 0; i < 12; i++) codes.push((await login('guess09', `wrong-guess-number-${i}`)).status);
  assert.ok(codes.includes(429), `got ${codes.join(',')}`);
  assert.equal((await login('guess09', PW)).status, 429, 'even the right password waits');
});
