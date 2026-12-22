// Random tokens and their hashes (only hashes are stored), and slow hashing for staff passwords.
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

// scrypt with Node's recommended cost. The parameters are stored with each hash, so they can be raised later.
const COST = 16384, BLOCK = 8, PARALLEL = 1, KEY_BYTES = 64;
export const MIN_PASSWORD = 12;
export const MAX_PASSWORD = 128;

const derive = (password: string, salt: Buffer, n: number, r: number, p: number, keylen: number) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keylen, { N: n, r, p }, (err, key) => (err ? reject(err) : resolve(key)));
  });

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST, BLOCK, PARALLEL, KEY_BYTES);
  return ['scrypt', COST, BLOCK, PARALLEL, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

let dummy: Promise<string> | undefined;
/** Does the same work as a real check, so an unknown user name takes as long to refuse as a wrong password. */
export async function spendPasswordTime(password: string): Promise<void> {
  dummy ??= hashPassword('not-a-real-password');
  await verifyPassword(password, await dummy);
}

/** Why a new password is unacceptable, or null when it is fine. Never echoes the password. */
export function passwordProblem(password: unknown, username?: string): string | null {
  if (typeof password !== 'string') return 'รหัสผ่านไม่ถูกต้อง';
  if (password.length < MIN_PASSWORD) return `รหัสผ่านต้องยาวอย่างน้อย ${MIN_PASSWORD} ตัวอักษร`;
  if (password.length > MAX_PASSWORD) return `รหัสผ่านต้องไม่เกิน ${MAX_PASSWORD} ตัวอักษร`;
  if (username && password.toLowerCase() === username.toLowerCase()) return 'รหัสผ่านต้องไม่เหมือนชื่อผู้ใช้';
  return null;
}
