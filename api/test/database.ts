import { after } from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';

const port = process.env.TEST_MARIA_PORT;
const password = process.env.TEST_MARIA_SECRET;
if (!port || !password) throw new Error('Use npm test to start the isolated MariaDB container');
const database = 'test_' + randomBytes(10).toString('hex');
const host = '127.0.0.1';
const user = 'root';
const connection = await mysql.createConnection({ host, user, password, port: Number(port) });
try {
  await connection.query('CREATE DATABASE ' + database);
  await connection.query('USE ' + database);
  const schema = readFileSync(new URL('../../database/schema.sql', import.meta.url), 'utf8');
  for (const sql of schema.split(';')) if (sql.trim()) await connection.query(sql);
} finally {
  await connection.end();
}
Object.assign(process.env, { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_NAME: database, DB_PASSWORD: password, DB_CONNECTION_LIMIT: '3' });
export const { db, transaction, closePool } = await import('../src/db.ts');
after(closePool);
