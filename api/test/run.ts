import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const secret = randomBytes(32).toString('hex');
const docker = (...args: string[]) => execFileSync('docker', args, {
  encoding: 'utf8', env: { ...process.env, MARIADB_ROOT_PASSWORD: secret }
}).trim();
const id = docker('run', '--rm', '-d', '--tmpfs', '/var/lib/mysql', '-e', 'MARIADB_ROOT_PASSWORD',
  '-p', '127.0.0.1::3306', 'mariadb:10.11.14');
try {
  const port = docker('port', id, '3306/tcp').split(':').at(-1)!;
  for (let i = 0; i < 90; i++) {
    if (spawnSync('docker', ['exec', id, 'healthcheck.sh', '--connect', '--innodb_initialized']).status === 0) break;
    if (i === 89) throw new Error('MariaDB did not start');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  process.exitCode = spawnSync(process.execPath, ['--test', '--test-concurrency=2', 'test/**/*.test.ts'], {
    env: { ...process.env, TEST_MARIA_PORT: port, TEST_MARIA_SECRET: secret }, stdio: 'inherit'
  }).status ?? 1;
} finally {
  docker('stop', id);
}
