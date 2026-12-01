// Random tokens and their hashes. Only hashes are stored.
import { randomBytes, createHash } from 'node:crypto';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
