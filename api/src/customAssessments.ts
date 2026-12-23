// Assessments defined by administrators. Stored as JSON in custom_assessments and loaded into the shared list,
// so scoring, availability and analytics treat them like the built-in ones. Always trial versions.
import express from 'express';
import { db, transaction } from './db.ts';
import { audit } from './analytics.ts';
import { ASSESSMENTS, isBuiltinId, isCustomId, setCustomAssessments, validateCustomAssessment, type Assessment } from '../../shared/assessments.ts';

/** Reads every stored definition into the shared list. A definition that no longer validates is skipped, not trusted. */
export async function loadCustomAssessments(): Promise<void> {
  const rows = await db.all('SELECT id, definition FROM custom_assessments ORDER BY created_at, id') as { id: string; definition: string }[];
  const list: Assessment[] = [];
  for (const r of rows) {
    try {
      const { status: _s, ...def } = JSON.parse(r.definition);
      const v = validateCustomAssessment(def);
      if ('value' in v) list.push(v.value); else console.warn(`custom assessment ${r.id} skipped: ${v.error}`);
    } catch { console.warn(`custom assessment ${r.id} skipped: unreadable`); }
  }
  setCustomAssessments(list);
}

/** What decides the meaning of a score. It cannot change while results exist, or old results would be re-interpreted. */
const structure = (a: Assessment) => JSON.stringify({
  d: a.direction, s: a.scale.map((o) => o.value), i: a.items.map((x) => !!x.reverse),
  b: (a.bands ?? []).map((b) => [b.min, b.max, b.level])
});

const resultCount = async (id: string) => Number((await db.get('SELECT COUNT(*) AS n FROM results WHERE assessment_id = ?', id) as { n: number }).n);

/** Respondents need the definitions to take the assessment; they hold nothing private. */
export const publicCustomRouter = express.Router();
publicCustomRouter.get('/custom', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ assessments: ASSESSMENTS.filter((a) => isCustomId(a.id)) });
});

/** Mounted inside the admin router after the staff check; administrators only. */
export const customAdminRouter = express.Router();

customAdminRouter.use('/custom-assessments', (req: any, res, next) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ' });
  next();
});

customAdminRouter.get('/custom-assessments', async (_req, res) => {
  const counts = await db.all('SELECT assessment_id AS id, COUNT(*) AS n FROM results GROUP BY assessment_id') as { id: string; n: number }[];
  const by = new Map(counts.map((c) => [c.id, Number(c.n)]));
  res.json({ items: ASSESSMENTS.filter((a) => isCustomId(a.id)).map((a) => ({ assessment: a, results: by.get(a.id) ?? 0 })) });
});

customAdminRouter.post('/custom-assessments', async (req: any, res) => {
  const v = validateCustomAssessment(req.body);
  if ('error' in v) return res.status(400).json({ error: v.error });
  const a = v.value;
  if (isBuiltinId(a.id)) return res.status(400).json({ error: 'รหัสระบบนี้ใช้กับแบบประเมินมาตรฐานแล้ว' });
  try {
    await transaction(async (tx) => {
      await tx.run('INSERT INTO custom_assessments (id, definition, created_by) VALUES (?, ?, ?)', a.id, JSON.stringify(a), req.actor);
      await audit('assessment_create', `${a.code} (${a.id})`, tx, req.actor);
    });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'รหัสระบบนี้ถูกใช้แล้ว' });
    throw e;
  }
  await loadCustomAssessments();
  res.status(201).json({ assessment: a });
});

customAdminRouter.put('/custom-assessments/:id', async (req: any, res) => {
  const id = String(req.params.id);
  const current = isCustomId(id) ? ASSESSMENTS.find((x) => x.id === id) : undefined;
  if (!current) return res.status(404).json({ error: 'ไม่พบแบบประเมิน' });
  const v = validateCustomAssessment(req.body);
  if ('error' in v) return res.status(400).json({ error: v.error });
  if (v.value.id !== id) return res.status(400).json({ error: 'ไม่สามารถเปลี่ยนรหัสระบบได้' });
  if (structure(v.value) !== structure(current) && (await resultCount(id)) > 0) {
    return res.status(409).json({ error: 'มีผู้ทำแบบประเมินนี้แล้ว จึงเปลี่ยนจำนวนข้อ ตัวเลือกคะแนน การกลับคะแนน หรือเกณฑ์คะแนนไม่ได้ (แก้ข้อความได้) หากต้องการเกณฑ์ใหม่ให้สร้างแบบประเมินใหม่' });
  }
  await transaction(async (tx) => {
    await tx.run('UPDATE custom_assessments SET definition = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', JSON.stringify(v.value), id);
    await audit('assessment_update', `${v.value.code} (${id})`, tx, req.actor);
  });
  await loadCustomAssessments();
  res.json({ assessment: v.value });
});
