import express from 'express';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { db } from './db.ts';
import {
  SESSION_COOKIE, SESSION_DAYS, createSession, renewSession, destroySession, visitorForToken, isLimited, countAttempt, checkStaffSettings
} from './auth.ts';
import { getAssessment, validateAnswers, scoreAssessment, ASSESSMENTS } from '../../shared/assessments.ts';
import { isAgeRange, isGender } from '../../shared/profile.ts';
import { adminRouter } from './admin.ts';
import { isAssessmentEnabled, recordVisit } from './analytics.ts';
import { isOpenVisit, purgeAnalytics, touchVisit, VISIT_IDLE_MINUTES } from './dashboard.ts';
import { randomToken, sha256 } from './password.ts';

const app = express();
app.disable('x-powered-by');
app.disable('etag');
app.set('trust proxy', 1);
// Personal health data: never let the browser or a proxy serve a stale or cached copy.
app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use(cookieParser());

// CSRF: every change must carry a header only this app's own pages can set (no CORS is enabled), and the
// browser must not report it as coming from another site. Cookies are SameSite as well.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const site = req.get('sec-fetch-site');
  if (req.get('x-mindease') !== '1' || (site && site !== 'same-origin' && site !== 'none')) {
    return res.status(403).json({ error: 'คำขอไม่ถูกต้อง' });
  }
  next();
});

const AVATAR_CHOICES = {
  skin: ['#FBE0C8', '#F5C9A6', '#D9A27A', '#A86E4C'],
  hair: ['short', 'bob', 'bun', 'curly'],
  hairColor: ['#2B2220', '#4A3228', '#B9774A', '#8C7AC8'],
  outfit: ['hoodie', 'sweater', 'scrubs']
} as const;
const DEFAULT_AVATAR = { skin: '#F5C9A6', hair: 'bob', hairColor: '#4A3228', outfit: 'sweater', glasses: false };

type UserRow = {
  id: number; public_id: string; avatar: string; notify_mood: number; consent_at: string; created_at: string; updated_at: string;
  age_range: string | null; gender: string | null;
};
type ResultRow = {
  id: number; assessment_id: string; answers: string; sex: string | null; score: number; max_score: number;
  level: string; band_label: string; crisis: number; domains: string; created_at: string;
};

const toIso = (sqlDate: string) => sqlDate.replace(' ', 'T') + 'Z';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

const sexForScoring = (gender: string | null) => (gender === 'male' || gender === 'female' ? gender : null);

/** What the browser may know about its own record. The internal row id is not included. */
function publicUser(u: UserRow) {
  return {
    id: u.public_id,
    ageRange: u.age_range,
    gender: u.gender,
    sex: sexForScoring(u.gender),
    avatar: { ...DEFAULT_AVATAR, ...JSON.parse(u.avatar) },
    notifyMood: u.notify_mood === 1,
    consentAt: toIso(u.consent_at),
    createdAt: toIso(u.created_at),
    updatedAt: toIso(u.updated_at)
  };
}

function publicResult(r: ResultRow) {
  return {
    id: r.id,
    assessmentId: r.assessment_id,
    answers: JSON.parse(r.answers),
    sex: r.sex,
    score: r.score,
    max: r.max_score,
    level: r.level,
    bandLabel: r.band_label,
    crisis: r.crisis === 1,
    domains: JSON.parse(r.domains),
    createdAt: toIso(r.created_at)
  };
}

function sanitizeAvatar(input: any) {
  const out: Record<string, unknown> = { ...DEFAULT_AVATAR };
  if (input && typeof input === 'object') {
    for (const key of Object.keys(AVATAR_CHOICES) as (keyof typeof AVATAR_CHOICES)[]) {
      if ((AVATAR_CHOICES[key] as readonly string[]).includes(input[key])) out[key] = input[key];
    }
    out.glasses = input.glasses === true;
  }
  return out;
}

const BROWSER_COOKIE = 'me_browser';
const VISIT_COOKIE = 'me_visit';

function setCookie(res: express.Response, name: string, value: string, maxAgeMs: number) {
  res.cookie(name, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: maxAgeMs,
    path: '/'
  });
}
const setSessionCookie = (res: express.Response, token: string) => setCookie(res, SESSION_COOKIE, token, SESSION_DAYS * 86400_000);

/** A random id for this browser, used only to count it once per period. Only its hash is stored. */
function browserKey(req: express.Request, res: express.Response): string {
  let value: string = req.cookies?.[BROWSER_COOKIE] || '';
  if (!value) {
    value = randomToken();
    req.cookies[BROWSER_COOKIE] = value;
  }
  setCookie(res, BROWSER_COOKIE, value, 400 * 86400_000);
  return sha256(value);
}

// Limits on anonymous writes, per 15 minutes. Only the creation of a new visit counts, so browsing is never
// throttled; behind some Docker setups every visitor shares one address.
const NEW_VISITS_PER_ADDRESS = 300;
const RESULTS_PER_USER = 30;
const ATTEMPTS_PER_USER = 60;
const REREGISTRATIONS_PER_USER = 30;

function limitPerUser(name: string, max: number) {
  return (req: any, res: any, next: any) => {
    const key = `${name}:${req.userId}`;
    if (isLimited(key, max)) return res.status(429).json({ error: 'ลองใหม่อีกครั้งในภายหลัง' });
    countAttempt(key);
    next();
  };
}

/** Records the page view. Returns false when a new visit was refused because of the cap. */
function countVisit(req: express.Request, res: express.Response, registered: boolean): boolean {
  if (!isOpenVisit(req.cookies?.[VISIT_COOKIE])) {
    const key = `visit:${req.ip}`;
    if (isLimited(key, NEW_VISITS_PER_ADDRESS)) return false;
    countAttempt(key);
  }
  const visitorKey = browserKey(req, res);
  const token = touchVisit({ token: req.cookies?.[VISIT_COOKIE], visitorKey, registered });
  setCookie(res, VISIT_COOKIE, token, VISIT_IDLE_MINUTES * 60_000);
  return true;
}

/** Server-side gate: a valid session of a registered user. Nothing the client sends identifies the user. */
function requireProfile(req: any, res: any, next: any) {
  const visitor = visitorForToken(req.cookies?.[SESSION_COOKIE]);
  if (!visitor?.registered) return res.status(401).json({ error: 'กรุณากรอกข้อมูลก่อนเริ่มใช้งาน' });
  req.userId = visitor.id;
  req.gender = visitor.gender;
  next();
}

/** Accepts a plain object with the listed fields only. Rejected values are neither echoed nor logged. */
function only(...allowed: string[]) {
  return (req: any, res: any, next: any) => {
    const body = req.body;
    const plain = body !== null && typeof body === 'object' && !Array.isArray(body);
    if (!plain || Object.keys(body).some((k) => !allowed.includes(k))) return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
    next();
  };
}

function validProfile(req: any, res: any, next: any) {
  if (!isAgeRange(req.body.ageRange)) return res.status(400).json({ error: 'กรุณาเลือกช่วงอายุ' });
  if (!isGender(req.body.gender)) return res.status(400).json({ error: 'กรุณาเลือกเพศ' });
  next();
}

const getUser = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
const setDemographics = (id: number, ageRange: string, gender: string) =>
  db.prepare(`UPDATE users SET age_range = ?, gender = ?, updated_at = datetime('now') WHERE id = ?`).run(ageRange, gender, id);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ---- Visits (registered or not) ----
/** Called by the web app on load and on every page change. A refresh stays inside the same visit. */
app.post('/api/visits', only(), (req, res) => {
  if (!countVisit(req, res, visitorForToken(req.cookies?.[SESSION_COOKIE])?.registered === true)) {
    return res.status(429).json({ error: 'ลองใหม่อีกครั้งในภายหลัง' });
  }
  res.json({ ok: true });
});

// ---- Anonymous registration ----
app.get('/api/auth/me', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  const visitor = visitorForToken(token);
  if (!visitor?.registered) return res.status(401).json({ error: 'ยังไม่ได้ลงทะเบียน' });
  recordVisit(visitor.id, req.get('user-agent'), 'visit');
  renewSession(token);
  setSessionCookie(res, token);
  res.json({ user: publicUser(getUser(visitor.id)!) });
});

/** Only age range and gender ever reach the server. */
app.post('/api/auth/register', only('ageRange', 'gender'), validProfile, (req, res) => {
  const { ageRange, gender } = req.body;
  // A valid session (also one from the old sign-in) proves this browser owns that history; anyone else starts empty.
  const existing = visitorForToken(req.cookies?.[SESSION_COOKIE]);
  let userId: number;
  if (existing) {
    userId = existing.id;
    const limitKey = `restart:${userId}`;
    if (isLimited(limitKey, REREGISTRATIONS_PER_USER)) return res.status(429).json({ error: 'ลองใหม่อีกครั้งในภายหลัง' });
    countAttempt(limitKey);
    setDemographics(userId, ageRange, gender);
  } else {
    const limitKey = `start:${req.ip}`;
    if (isLimited(limitKey, 100)) return res.status(429).json({ error: 'ลองใหม่อีกครั้งในภายหลัง' });
    countAttempt(limitKey);
    userId = Number(db.prepare(`INSERT INTO users (public_id, avatar, consent_at, age_range, gender) VALUES (?, ?, datetime('now'), ?, ?)`)
      .run(randomUUID(), JSON.stringify(DEFAULT_AVATAR), ageRange, gender).lastInsertRowid);
    setSessionCookie(res, createSession(userId));
  }
  countVisit(req, res, true);
  // Sending the form again is not another sign-in: it is counted like a page view (once per 30 minutes).
  recordVisit(userId, req.get('user-agent'), existing?.registered ? 'visit' : 'login');
  res.status(existing?.registered ? 200 : 201).json({ user: publicUser(getUser(userId)!) });
});

/** Ends this browser's session. The next person to register starts with an empty history. */
app.post('/api/auth/logout', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) destroySession(token);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

// ---- Profile ----
app.put('/api/profile', requireProfile, only('ageRange', 'gender'), validProfile, (req: any, res) => {
  setDemographics(req.userId, req.body.ageRange, req.body.gender);
  res.json({ user: publicUser(getUser(req.userId)!) });
});

app.put('/api/preferences', requireProfile, only('avatar', 'notifyMood'), (req: any, res) => {
  const { avatar, notifyMood } = req.body;
  if (avatar !== undefined && (avatar === null || typeof avatar !== 'object' || Array.isArray(avatar)
      || Object.keys(avatar).some((k) => !Object.hasOwn(DEFAULT_AVATAR, k)))) {
    return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
  }
  const user = getUser(req.userId)!;
  const nextAvatar = avatar !== undefined ? JSON.stringify(sanitizeAvatar(avatar)) : user.avatar;
  const nextNotify = typeof notifyMood === 'boolean' ? (notifyMood ? 1 : 0) : user.notify_mood;
  db.prepare(`UPDATE users SET avatar = ?, notify_mood = ?, updated_at = datetime('now') WHERE id = ?`).run(nextAvatar, nextNotify, req.userId);
  res.json({ user: publicUser(getUser(req.userId)!) });
});

app.get('/api/me/export', requireProfile, (req: any, res) => {
  const user = publicUser(getUser(req.userId)!);
  const results = (db.prepare('SELECT * FROM results WHERE user_id = ? ORDER BY created_at').all(req.userId) as ResultRow[]).map(publicResult);
  const moods = db.prepare('SELECT day, mood FROM moods WHERE user_id = ? ORDER BY day').all(req.userId);
  res.setHeader('Content-Disposition', 'attachment; filename="mindease-data.json"');
  res.json({ exportedAt: new Date().toISOString(), user, results, moods });
});

app.delete('/api/me', requireProfile, (req: any, res) => {
  db.prepare('DELETE FROM users WHERE id = ? AND legacy_staff = 0').run(req.userId);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.clearCookie(BROWSER_COOKIE, { path: '/' });
  res.json({ ok: true });
});

// ---- Results ----
app.post('/api/results', requireProfile, limitPerUser('result', RESULTS_PER_USER), only('assessmentId', 'answers', 'sex', 'attemptId'), (req: any, res) => {
  const { assessmentId, answers, sex } = req.body ?? {};
  const assessment = typeof assessmentId === 'string' ? getAssessment(assessmentId) : undefined;
  if (!assessment) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  if (!isAssessmentEnabled(assessment.id)) return res.status(403).json({ error: 'แบบประเมินนี้ปิดให้บริการชั่วคราว' });
  const error = validateAnswers(assessment, answers, sex);
  if (error) return res.status(400).json({ error });
  const usedSex = assessment.askSex ? sex : null;
  const r = scoreAssessment(assessment, answers, usedSex);
  const info = db.prepare(
    `INSERT INTO results (user_id, assessment_id, answers, sex, score, max_score, level, band_label, crisis, domains, profile_gender)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(req.userId, assessment.id, JSON.stringify(answers), usedSex, r.score, r.max, r.band.level, r.band.label,
    r.crisis ? 1 : 0, JSON.stringify(r.domains), req.gender);
  const resultId = Number(info.lastInsertRowid);
  // Close the matching attempt. Clients that never opened one (older app versions) get a started+completed row,
  // so "completed" can never exceed "started" in the analytics.
  const attemptId = Number(req.body?.attemptId);
  const closed = Number.isInteger(attemptId) && attemptId > 0
    ? db.prepare(`UPDATE assessment_attempts SET completed_at = datetime('now'), result_id = ?
        WHERE id = ? AND user_id = ? AND assessment_id = ? AND completed_at IS NULL`).run(resultId, attemptId, req.userId, assessment.id).changes
    : 0;
  if (!closed) {
    db.prepare(`INSERT INTO assessment_attempts (user_id, assessment_id, completed_at, result_id) VALUES (?, ?, datetime('now'), ?)`)
      .run(req.userId, assessment.id, resultId);
  }
  const row = db.prepare('SELECT * FROM results WHERE id = ?').get(resultId) as ResultRow;
  res.status(201).json({ result: publicResult(row) });
});

app.get('/api/results', requireProfile, (req: any, res) => {
  const { assessmentId } = req.query;
  const rows = (typeof assessmentId === 'string'
    ? db.prepare('SELECT * FROM results WHERE user_id = ? AND assessment_id = ? ORDER BY created_at DESC, id DESC').all(req.userId, assessmentId)
    : db.prepare('SELECT * FROM results WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(req.userId)) as ResultRow[];
  res.json({ results: rows.map(publicResult) });
});

app.get('/api/results/:id', requireProfile, (req: any, res) => {
  const row = db.prepare('SELECT * FROM results WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.userId) as ResultRow | undefined;
  if (!row) return res.status(404).json({ error: 'ไม่พบผลการประเมิน' });
  res.json({ result: publicResult(row) });
});

app.delete('/api/results/:id', requireProfile, (req: any, res) => {
  db.prepare('DELETE FROM results WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.userId);
  res.json({ ok: true });
});

// ---- Attempts (start of a questionnaire; no answers are sent) ----
app.post('/api/attempts', requireProfile, limitPerUser('attempt', ATTEMPTS_PER_USER), only('assessmentId'), (req: any, res) => {
  const a = typeof req.body?.assessmentId === 'string' ? getAssessment(req.body.assessmentId) : undefined;
  if (!a) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  if (!isAssessmentEnabled(a.id)) return res.status(403).json({ error: 'แบบประเมินนี้ปิดให้บริการชั่วคราว' });
  // Re-opening the same questionnaire within 24 hours continues the same attempt instead of counting a new one.
  const open = db.prepare(`SELECT id FROM assessment_attempts WHERE user_id = ? AND assessment_id = ? AND completed_at IS NULL
      AND started_at >= datetime('now', '-24 hours') ORDER BY started_at DESC LIMIT 1`).get(req.userId, a.id) as { id: number } | undefined;
  const id = open ? open.id : Number(db.prepare('INSERT INTO assessment_attempts (user_id, assessment_id) VALUES (?, ?)').run(req.userId, a.id).lastInsertRowid);
  res.status(open ? 200 : 201).json({ attemptId: id });
});

app.get('/api/assessments/availability', (_req, res) => {
  res.json({ disabled: ASSESSMENTS.filter((a) => !isAssessmentEnabled(a.id)).map((a) => a.id) });
});

// ---- Admin (aggregate analytics; staff roles only) ----
app.use('/api/admin', adminRouter);

// ---- Mood & stats ----
app.put('/api/moods/today', requireProfile, only('mood'), (req: any, res) => {
  const mood = req.body?.mood;
  if (!Number.isInteger(mood) || mood < 0 || mood > 4) return res.status(400).json({ error: 'ค่าอารมณ์ไม่ถูกต้อง' });
  db.prepare(`INSERT INTO moods (user_id, day, mood) VALUES (?, ?, ?)
              ON CONFLICT(user_id, day) DO UPDATE SET mood = excluded.mood`).run(req.userId, today(), mood);
  res.json({ day: today(), mood });
});

app.get('/api/moods', requireProfile, (req: any, res) => {
  const rows = db.prepare('SELECT day, mood FROM moods WHERE user_id = ? ORDER BY day DESC LIMIT 60').all(req.userId);
  res.json({ moods: rows });
});

function streakFor(userId: number): number {
  const days = new Set((db.prepare('SELECT day FROM moods WHERE user_id = ? ORDER BY day DESC LIMIT 400').all(userId) as { day: string }[]).map((r) => r.day));
  const cursor = new Date(today() + 'T00:00:00Z');
  if (!days.has(today())) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

app.get('/api/stats', requireProfile, (req: any, res) => {
  const total = (db.prepare('SELECT COUNT(*) AS n FROM results WHERE user_id = ?').get(req.userId) as { n: number }).n;
  const latest = db.prepare('SELECT * FROM results WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(req.userId) as ResultRow | undefined;
  const mood = db.prepare('SELECT mood FROM moods WHERE user_id = ? AND day = ?').get(req.userId, today()) as { mood: number } | undefined;
  res.json({
    totalResults: total,
    streak: streakFor(req.userId),
    todayMood: mood ? mood.mood : null,
    latest: latest ? publicResult(latest) : null
  });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'ไม่พบ' }));

/**
 * Logs an error without anything a request carried. body-parser attaches the raw request body to its errors
 * (err.body), and JSON parse errors quote part of the input in err.message, so for client errors and any
 * SyntaxError only the status and type are written. Answers and scores must never reach the application log.
 */
function logErrorSafely(err: any) {
  const status = Number(err?.status ?? err?.statusCode ?? 500);
  const info = { status, type: err?.type, name: err?.name, code: err?.code };
  if (status < 500 || err instanceof SyntaxError) {
    console.error('request error', info);
    return;
  }
  const frames = typeof err?.stack === 'string' ? err.stack.split('\n').slice(1).join('\n') : '';
  console.error('server error', { ...info, message: err?.message }, frames);
}

app.use((err: any, _req: any, res: any, _next: any) => {
  logErrorSafely(err);
  res.status(err?.status ?? 500).json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' });
});

checkStaffSettings();
db.exec('DELETE FROM admin_sessions'); // a changed password takes effect on restart
purgeAnalytics();
setInterval(() => purgeAnalytics(), 86400_000).unref();

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`MindEase API listening on :${port}`));
