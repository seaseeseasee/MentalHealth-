// Staff accounts from the command line. Passwords come from the environment so they never appear in shell history.
//   STAFF_PASSWORD=... node src/cli.ts create-staff someone@example.com admin|analyst
//   node src/cli.ts set-role someone@example.com admin|analyst|user
//   node src/cli.ts list-staff
import { db } from './db.ts';
import { createStaff, MIN_STAFF_PASSWORD } from './staff.ts';

const [cmd, rawEmail, role] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase();

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
const audit = (action: string) => db.prepare(`INSERT INTO admin_audit (admin_id, action, detail) VALUES (NULL, ?, ?)`).run(action, `${email} → ${role}`);

if (cmd === 'create-staff' && email && (role === 'admin' || role === 'analyst')) {
  const password = process.env.STAFF_PASSWORD ?? '';
  if (password.length < MIN_STAFF_PASSWORD) fail(`ตั้งตัวแปร STAFF_PASSWORD อย่างน้อย ${MIN_STAFF_PASSWORD} ตัวอักษร`);
  createStaff(email, password, role);
  audit('create_staff_cli');
  console.log(`ตั้งบัญชีเจ้าหน้าที่ ${email} (${role}) แล้ว`);
} else if (cmd === 'set-role' && email && ['admin', 'analyst', 'user'].includes(role)) {
  const info = db.prepare('UPDATE users SET role = ? WHERE email = ? AND password_hash IS NOT NULL').run(role, email);
  if (info.changes === 0) fail('ไม่พบบัญชีนี้ ใช้ create-staff เพื่อสร้างบัญชีเจ้าหน้าที่');
  audit('set_role_cli');
  console.log(`ตั้งสิทธิ์ ${email} เป็น ${role} แล้ว`);
} else if (cmd === 'list-staff') {
  console.table(db.prepare(`SELECT email, role FROM users WHERE role IN ('admin','analyst')`).all());
} else {
  console.log('usage: node src/cli.ts create-staff <email> <admin|analyst>\n       node src/cli.ts set-role <email> <admin|analyst|user>\n       node src/cli.ts list-staff');
  process.exit(cmd ? 1 : 0);
}
