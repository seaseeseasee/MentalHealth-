// Shared test utilities: run the real server against a throwaway database and talk to it with a cookie jar.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ADMIN_PASSWORD = 'correct-horse-battery';
export const ANALYST_PASSWORD = 'analyst-read-only-pass';

const src = (name: string) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const NODE_ARGS = ['--disable-warning=ExperimentalWarning'];

export const tempDir = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));
export const removeDir = (dir: string) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

export function runScript(script: string, args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, [...NODE_ARGS, src(script), ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
}

export interface Server {
  base: string;
  output: () => string;
  stop: () => Promise<void>;
}

export async function startServer(env: Record<string, string>): Promise<Server> {
  const port = 38000 + Math.floor(Math.random() * 2000);
  const base = `http://127.0.0.1:${port}/api`;
  let output = '';
  const child: ChildProcess = spawn(process.execPath, [...NODE_ARGS, src('server.ts')], {
    env: { ...process.env, ADMIN_PASSWORD: '', ANALYST_PASSWORD: '', ...env, PORT: String(port) },
    stdio: 'pipe'
  });
  child.stdout?.on('data', (d) => { output += d; });
  child.stderr?.on('data', (d) => { output += d; });
  const stop = () => new Promise<void>((resolve) => {
    if (child.exitCode !== null) return resolve();
    // Wait for the server to exit: on Windows the database file stays locked until it does.
    child.once('exit', () => resolve());
    child.kill();
  });
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) break;
    try { if ((await fetch(base + '/health')).ok) return { base, output: () => output, stop }; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  await stop();
  throw new Error('server did not start: ' + output);
}

/** One browser: keeps whatever cookies the server sets and sends the header the web app sends. */
export class Browser {
  jar = new Map<string, string>();
  setCookies: string[] = [];
  base: string;
  ua: string;
  constructor(base: string, ua = 'Mozilla/5.0 (X11; Linux x86_64)') {
    this.base = base;
    this.ua = ua;
  }

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-mindease': '1' }) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(this.base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie, 'user-agent': this.ua, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const line of res.headers.getSetCookie()) {
      this.setCookies.push(line);
      const [pair] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value) this.jar.set(name, value);
      else this.jar.delete(name);
    }
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* csv */ }
    return { status: res.status, data, text, headers: res.headers };
  }

  register(ageRange = '20_29', gender = 'female') {
    return this.call('POST', '/auth/register', { ageRange, gender });
  }

  visit() {
    return this.call('POST', '/visits', {});
  }

  adminLogin(password = ADMIN_PASSWORD) {
    return this.call('POST', '/admin/login', { password });
  }
}
