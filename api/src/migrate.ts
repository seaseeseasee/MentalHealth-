// Database upgrade, backup and restore. Stop the API before `migrate` or `restore`.
//   node src/migrate.ts status
//   node src/migrate.ts backup [file]
//   node src/migrate.ts migrate
//   node src/migrate.ts restore <backup file> --confirm
//   node src/migrate.ts purge-identities [--confirm]     erase the e-mails and names kept from old accounts
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { migrate, schemaVersion, SCHEMA_VERSION } from './schema.ts';

const dbPath = process.env.DB_PATH ?? './data/mindease.db';
const [cmd, arg, flag] = process.argv.slice(2);
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** A consistent copy, including changes still in the write-ahead log. Never overwrites. */
function backup(from: string, to: string): void {
  if (existsSync(to)) fail(`มีไฟล์ ${to} อยู่แล้ว ไม่เขียนทับ`);
  const db = new DatabaseSync(from);
  db.prepare('VACUUM INTO ?').run(to);
  db.close();
  console.log(`สำรองข้อมูลไว้ที่ ${to}`);
}

if (!['status', 'backup', 'migrate', 'restore', 'purge-identities'].includes(cmd)) {
  fail('usage: node src/migrate.ts status | backup [file] | migrate | restore <file> --confirm | purge-identities [--confirm]');
}
if (cmd !== 'restore' && !existsSync(dbPath)) fail(`ไม่พบฐานข้อมูล ${dbPath}`);

if (cmd === 'status') {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const version = schemaVersion(db);
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  console.log(`ฐานข้อมูล: ${dbPath}`);
  console.log(version >= SCHEMA_VERSION ? `เวอร์ชัน ${version}: เป็นปัจจุบันแล้ว` : `เวอร์ชัน ${version}: ต้อง migrate`);
  // Counts only: no e-mail address, name or answer is ever printed.
  const identities = version >= SCHEMA_VERSION ? 'legacy_identities' : 'users';
  console.log(`บัญชีที่มีอีเมล ${n(`SELECT COUNT(*) AS n FROM ${identities} WHERE email IS NOT NULL`)}`);
  console.log(`บัญชีที่มีชื่อที่ใช้แสดง ${n(`SELECT COUNT(*) AS n FROM ${identities} WHERE display_name IS NOT NULL`)}`);
  console.log(`ผู้ใช้ (แถวในตาราง users) ${n('SELECT COUNT(*) AS n FROM users')}`);
  console.log(`ผลการประเมิน ${n('SELECT COUNT(*) AS n FROM results')}`);
  console.log(`บันทึกอารมณ์ ${n('SELECT COUNT(*) AS n FROM moods')}`);
  db.close();
} else if (cmd === 'backup') {
  backup(dbPath, arg ?? `${dbPath}.${stamp()}.bak`);
} else if (cmd === 'migrate') {
  const db = new DatabaseSync(dbPath);
  const current = schemaVersion(db) >= SCHEMA_VERSION;
  db.close();
  if (current) {
    console.log('เป็นเวอร์ชันปัจจุบันแล้ว ไม่มีการเปลี่ยนแปลง');
  } else {
    backup(dbPath, `${dbPath}.pre-v${SCHEMA_VERSION}-${stamp()}.bak`);
    const target = new DatabaseSync(dbPath);
    target.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    const counts = migrate(target)!;
    target.close();
    for (const [table, count] of Object.entries(counts.before)) console.log(`  ${table} ${count} → ${counts.after[table]}`);
    console.log('migrate สำเร็จ จำนวนแถวเท่าเดิมทุกตาราง');
  }
} else if (cmd === 'purge-identities') {
  const db = new DatabaseSync(dbPath);
  if (schemaVersion(db) < SCHEMA_VERSION) fail('ต้อง migrate ก่อน');
  const n = (db.prepare('SELECT COUNT(*) AS n FROM legacy_identities').get() as { n: number }).n;
  if (arg !== '--confirm') {
    console.log(`จะลบอีเมล ชื่อ และรหัสผ่านของบัญชีเดิม ${n} บัญชีอย่างถาวร ผลประเมินยังอยู่ ยังไม่ได้ลบ ใส่ --confirm เพื่อลบจริง`);
  } else {
    db.exec('PRAGMA secure_delete = ON; DELETE FROM legacy_identities; DELETE FROM legacy_audit_details;');
    db.exec('VACUUM');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    console.log(`ลบข้อมูลระบุตัวตนของ ${n} บัญชีแล้ว ไฟล์สำรองเก่ายังมีข้อมูลนี้อยู่ ให้จัดการแยกต่างหาก`);
  }
  db.close();
} else {
  if (!arg || !existsSync(arg)) fail('ระบุไฟล์สำรองที่มีอยู่จริง');
  if (flag !== '--confirm') fail('การกู้คืนจะแทนที่ฐานข้อมูลปัจจุบัน ใส่ --confirm เพื่อยืนยัน (หยุด API ก่อน)');
  const source = new DatabaseSync(arg, { readOnly: true });
  const check = source.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  source.close();
  if (check.integrity_check !== 'ok') fail('ไฟล์สำรองเสียหาย');
  if (existsSync(dbPath)) backup(dbPath, `${dbPath}.before-restore-${stamp()}.bak`);
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) rmSync(f, { force: true });
  copyFileSync(arg, dbPath);
  console.log(`กู้คืนจาก ${arg} แล้ว`);
}
