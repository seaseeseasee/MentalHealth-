// Operator commands for data-subject requests and retention. Deleting needs --confirm and cannot be undone:
// back up first (mariadb-dump).
//   node src/data.ts export-account <email>
//   node src/data.ts delete-account <email> [--confirm]
//   node src/data.ts purge-inactive --days <N> [--include-accounts] [--confirm]
import { db, transaction, closePool } from './db.ts';

const [cmd, ...args] = process.argv.slice(2);
const confirmed = args.includes('--confirm');
const MIN_DAYS = 30; // a visitor session lasts this long

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
const count = async (sql: string, ...params: number[]) => (await db.get(sql, ...params) as { n: number }).n;
const audit = async (tx: typeof db, detail: string) => tx.run(`INSERT INTO admin_audit (admin_id, action, detail) VALUES (NULL, 'data_delete_cli', ?)`, detail);

/** A former account holder. Former staff accounts are not handled here. */
async function account(raw: string | undefined) {
  const email = raw?.trim().toLowerCase() ?? '';
  const row = await db.get(`SELECT u.id, l.email, l.display_name, u.sex, u.consent_at, u.created_at
      FROM legacy_identities l JOIN users u ON u.id = l.user_id WHERE l.email = ? AND l.role = 'user'`, email) as
    { id: number; email: string; display_name: string | null; sex: string | null; consent_at: string; created_at: string } | undefined;
  return row ?? fail('ไม่พบบัญชีเดิมนี้');
}

try {
  if (cmd === 'export-account') {
    const u = await account(args[0]);
    const results = (await db.all(`SELECT assessment_id, answers, sex, score, max_score, band_label, domains, created_at
        FROM results WHERE user_id = ? ORDER BY created_at`, u.id) as Record<string, unknown>[])
      .map((r) => ({ ...r, answers: JSON.parse(r.answers as string), domains: JSON.parse(r.domains as string) }));
    const moods = await db.all('SELECT day, mood FROM moods WHERE user_id = ? ORDER BY day', u.id);
    console.log(JSON.stringify({
      account: { email: u.email, displayName: u.display_name, sex: u.sex, consentAt: u.consent_at, createdAt: u.created_at },
      results, moods
    }, null, 2));
  } else if (cmd === 'delete-account') {
    const u = await account(args[0]);
    const summary = `ผลการประเมิน ${await count('SELECT COUNT(*) AS n FROM results WHERE user_id = ?', u.id)} รายการ, บันทึกอารมณ์ ${await count('SELECT COUNT(*) AS n FROM moods WHERE user_id = ?', u.id)} รายการ`;
    if (!confirmed) {
      console.log(`จะลบบัญชีนี้พร้อม${summary} ยังไม่ได้ลบ ใส่ --confirm เพื่อลบจริง`);
    } else {
      await transaction(async (db) => {
        await db.run('DELETE FROM users WHERE id = ?', u.id);
        await audit(db, `1 บัญชี: ${summary}`);
      });
      console.log(`ลบแล้ว: ${summary}`);
    }
  } else if (cmd === 'purge-inactive') {
    const days = Number(args[args.indexOf('--days') + 1]);
    if (!args.includes('--days') || !Number.isInteger(days) || days < MIN_DAYS) fail(`ระบุ --days เป็นจำนวนเต็มตั้งแต่ ${MIN_DAYS}`);
    const includeAccounts = args.includes('--include-accounts');
    const cutoff = days;
    // Idle = created, last used, last result and last mood are all older than the cutoff, and no session is alive.
    const idle = `legacy_staff = 0 AND ${includeAccounts ? '1' : 'NOT EXISTS (SELECT 1 FROM legacy_identities l WHERE l.user_id = users.id)'}
      AND created_at < UTC_TIMESTAMP() - INTERVAL ? DAY
      AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.expires_at > UTC_TIMESTAMP())
      AND NOT EXISTS (SELECT 1 FROM usage_events a WHERE a.user_id = users.id AND a.created_at >= UTC_TIMESTAMP() - INTERVAL ? DAY)
      AND NOT EXISTS (SELECT 1 FROM results r WHERE r.user_id = users.id AND r.created_at >= UTC_TIMESTAMP() - INTERVAL ? DAY)
      AND NOT EXISTS (SELECT 1 FROM moods m WHERE m.user_id = users.id AND m.day >= UTC_DATE() - INTERVAL ? DAY)`;
    const params = [cutoff, cutoff, cutoff, cutoff];
    const n = (await db.get(`SELECT COUNT(*) AS n FROM users WHERE ${idle}`, ...params) as { n: number }).n;
    const what = `${n} โปรไฟล์ที่ไม่ใช้งานเกิน ${days} วัน${includeAccounts ? ' (รวมบัญชีเดิม)' : ''}`;
    if (!confirmed) {
      console.log(`จะลบ ${what} พร้อมผลและบันทึกอารมณ์ ยอดในรายงานย้อนหลังของโปรไฟล์เหล่านี้จะหายไปด้วย`);
      console.log('ยังไม่ได้ลบ ใส่ --confirm เพื่อลบจริง');
    } else {
      await transaction(async (db) => {
        await db.run(`DELETE FROM users WHERE ${idle}`, ...params);
        await audit(db, what);
      });
      console.log(`ลบแล้ว ${what}`);
    }
  } else {
    console.log('usage: node src/data.ts export-account <email> | delete-account <email> [--confirm] | purge-inactive --days <N> [--include-accounts] [--confirm]');
    process.exit(cmd ? 1 : 0);
  }
} catch {
  console.error('Database operation failed');
  process.exitCode = 1;
} finally {
  await closePool();
}
