// Operational checks for the fresh MariaDB schema. Backups use mariadb-dump.
import { db, transaction, closePool } from './db.ts';

const [, , cmd, flag] = process.argv;
try {
  if (cmd === 'status') {
    console.table(await db.all('SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'));
  } else if (cmd === 'add-staff-accounts') {
    // Additive and repeatable: creates staff_users and adds the columns the staff accounts need. Nothing is dropped
    // or rewritten. It needs a database user with DDL rights (the application user normally has none), so run it
    // with DB_USER / DB_PASSWORD set to an administrative account for this one command.
    await db.run(`CREATE TABLE IF NOT EXISTS staff_users (
      id INT PRIMARY KEY AUTO_INCREMENT,
      username VARCHAR(32) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(16) NOT NULL CHECK (role IN ('admin','staff')),
      active TINYINT NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
      created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
      updated_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
      last_login_at DATETIME,
      created_by VARCHAR(40),
      INDEX (role, active), INDEX (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await db.run('ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS staff_user_id INT NULL');
    const fk = await db.get(`SELECT 1 AS ok FROM information_schema.key_column_usage WHERE table_schema = DATABASE()
        AND table_name = 'admin_sessions' AND column_name = 'staff_user_id' AND referenced_table_name = 'staff_users' LIMIT 1`);
    if (!fk) {
      await db.run(`ALTER TABLE admin_sessions ADD CONSTRAINT admin_sessions_staff_user
          FOREIGN KEY (staff_user_id) REFERENCES staff_users(id) ON DELETE CASCADE ON UPDATE CASCADE`);
    }
    await db.run('ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS actor VARCHAR(40) NULL');
    await db.run('ALTER TABLE admin_audit ADD INDEX IF NOT EXISTS audit_action (action, created_at)');
    console.log('staff accounts are ready');
  } else if (cmd === 'add-custom-assessments') {
    // Additive and repeatable: one new table for administrator-defined assessments. Needs DDL rights, like add-staff-accounts.
    await db.run(`CREATE TABLE IF NOT EXISTS custom_assessments (
      id VARCHAR(32) PRIMARY KEY,
      definition LONGTEXT NOT NULL,
      created_by VARCHAR(40),
      created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
      updated_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP())
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    console.log('custom assessments are ready');
  } else if (cmd === 'purge-identities') {
    console.log(await db.get('SELECT COUNT(*) AS identities FROM legacy_identities'));
    if (flag === '--confirm') {
      await transaction(async (tx) => {
        await tx.run('DELETE FROM legacy_identities');
        await tx.run('DELETE FROM legacy_audit_details');
      });
    } else console.log('Preview only. Use --confirm to erase legacy identities.');
  } else {
    console.error('Usage: node src/migrate.ts status | add-staff-accounts | add-custom-assessments | purge-identities [--confirm]');
    process.exitCode = 1;
  }
} catch {
  console.error('Database operation failed');
  process.exitCode = 1;
} finally {
  await closePool();
}
