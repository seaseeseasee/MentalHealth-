import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing ' + name);
  return value;
}

function positive(name: string, fallback: number) {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 65535) throw new Error('Invalid ' + name);
  return n;
}

const pool = mysql.createPool({
  host: required('DB_HOST'),
  port: positive('DB_PORT', 3306),
  user: required('DB_USER'),
  password: required('DB_PASSWORD'),
  database: required('DB_NAME'),
  connectionLimit: positive('DB_CONNECTION_LIMIT', 10),
  waitForConnections: true,
  connectTimeout: 10000,
  enableKeepAlive: true,
  charset: 'utf8mb4_bin',
  dateStrings: true,
  jsonStrings: true,
  decimalNumbers: true,
  timezone: 'Z',
  queueLimit: 500
});

type Param = string | number | null;
function queries(connection: Pool | PoolConnection) {
  async function all(sql: string, ...params: Param[]): Promise<Record<string, unknown>[]> {
    const [rows] = await connection.execute<RowDataPacket[]>(sql, params);
    return rows;
  }
  return {
    all,
    async get(sql: string, ...params: Param[]) {
      return (await all(sql, ...params))[0] as Record<string, unknown> | undefined;
    },
    async run(sql: string, ...params: Param[]) {
      const [result] = await connection.execute<ResultSetHeader>(sql, params);
      return result;
    }
  };
}
export const db = queries(pool);
export const closePool = () => pool.end();

export async function transaction<T>(work: (tx: typeof db) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(queries(conn));
    await conn.commit();
    return result;
  } catch (error) {
    try { await conn.rollback(); } catch { conn.destroy(); }
    throw error;
  } finally {
    conn.release();
  }
}
