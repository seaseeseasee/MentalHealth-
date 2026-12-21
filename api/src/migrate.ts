// Operational checks for the fresh MariaDB schema. Backups use mariadb-dump.
import { db, transaction, closePool } from './db.ts';

const [, , cmd, flag] = process.argv;
try {
  if (cmd === 'status') {
    console.table(await db.all('SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'));
  } else if (cmd === 'purge-identities') {
    console.log(await db.get('SELECT COUNT(*) AS identities FROM legacy_identities'));
    if (flag === '--confirm') {
      await transaction(async (tx) => {
        await tx.run('DELETE FROM legacy_identities');
        await tx.run('DELETE FROM legacy_audit_details');
      });
    } else console.log('Preview only. Use --confirm to erase legacy identities.');
  } else {
    console.error('Usage: node src/migrate.ts status | purge-identities [--confirm]');
    process.exitCode = 1;
  }
} catch {
  console.error('Database operation failed');
  process.exitCode = 1;
} finally {
  await closePool();
}
