// Form for adding or editing an administrator-defined assessment. Built-in assessments are not editable here.
import { useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon.tsx';
import { LEVEL_NAMES } from '../components/ui.tsx';
import {
  CATEGORIES, CUSTOM_ICONS, LEVELS_ORDER, validateCustomAssessment, type Assessment, type Level
} from '../../../shared/assessments.ts';
import { adminApi } from './adminApi.ts';

interface Form {
  id: string; code: string; name: string; category: string; icon: string; minutes: number; source: string;
  intro: string; prompt: string; direction: 'higher-better' | 'lower-better';
  scale: { label: string; value: number }[];
  items: { text: string; reverse: boolean }[];
  bands: { min: number; max: number; level: Level; label: string; summary: string; advice: string }[];
}

const blank = (): Form => ({
  id: '', code: '', name: '', category: 'mood', icon: 'smile', minutes: 3, source: 'ออกแบบโดยผู้ดูแลระบบ',
  intro: '', prompt: 'ในช่วง 2 สัปดาห์ที่ผ่านมา', direction: 'lower-better',
  scale: [{ label: 'ไม่เลย', value: 0 }, { label: 'บางครั้ง', value: 1 }, { label: 'บ่อย', value: 2 }],
  items: [{ text: '', reverse: false }],
  bands: [
    { min: 0, max: 0, level: 'good', label: '', summary: '', advice: '' },
    { min: 1, max: 2, level: 'mild', label: '', summary: '', advice: '' }
  ]
});

const fromAssessment = (a: Assessment): Form => ({
  id: a.id, code: a.code, name: a.name, category: a.category, icon: a.icon, minutes: a.minutes, source: a.source,
  intro: a.intro, prompt: a.prompt, direction: a.direction,
  scale: a.scale.map((o) => ({ label: o.label, value: o.value })),
  items: a.items.map((i) => ({ text: i.text, reverse: !!i.reverse })),
  bands: (a.bands ?? []).map((b) => ({ ...b, advice: b.advice.join('\n') }))
});

const toInput = (f: Form) => ({
  id: f.id.trim(), code: f.code.trim(), name: f.name.trim(), category: f.category, icon: f.icon, minutes: f.minutes,
  source: f.source.trim(), intro: f.intro.trim(), prompt: f.prompt.trim(), direction: f.direction,
  scale: f.scale.map((o) => ({ label: o.label.trim(), value: o.value })),
  items: f.items.map((i) => (i.reverse ? { text: i.text.trim(), reverse: true } : { text: i.text.trim() })),
  bands: f.bands.map((b) => ({
    min: b.min, max: b.max, level: b.level, label: b.label.trim(), summary: b.summary.trim(),
    advice: b.advice.split('\n').map((l) => l.trim()).filter(Boolean)
  }))
});

export function AssessmentEditor({ existing, results, onDone, onCancel, onError, onSaved }: {
  existing?: Assessment; results: number;
  onDone: () => void; onCancel: () => void; onError: (m: string) => void; onSaved: (m: string) => void;
}) {
  const [f, setF] = useState<Form>(() => (existing ? fromAssessment(existing) : blank()));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = !!existing && results > 0;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const maxScale = Math.max(0, ...f.scale.map((o) => o.value));
  const top = f.items.length * maxScale;
  const upd = <T,>(list: T[], i: number, patch: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...patch } : x));

  async function save(e: FormEvent) {
    e.preventDefault();
    setProblem('');
    const input = toInput(f);
    const v = validateCustomAssessment(input);
    if ('error' in v) { setProblem(v.error); return; }
    setBusy(true);
    try {
      if (existing) await adminApi.updateCustomAssessment(existing.id, input);
      else await adminApi.createCustomAssessment(input);
      onSaved(existing ? 'บันทึกการแก้ไขแล้ว' : 'สร้างแบบประเมินแล้ว (ฉบับทดลอง)');
      onDone();
    } catch (err) {
      const m = (err as Error).message;
      setProblem(m); onError(m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="a-card a-editor" onSubmit={save} noValidate>
      <div className="a-card-head"><h2>{existing ? `แก้ไขแบบประเมิน ${existing.code}` : 'สร้างแบบประเมินใหม่'}</h2></div>
      <div className="a-note"><Icon name="info" size={16} />
        แบบประเมินที่สร้างที่นี่เป็น “ฉบับทดลอง” เสมอ ควรให้ทีมคลินิกตรวจเกณฑ์ก่อนเผยแพร่เป็นวงกว้าง ผลเป็นการคัดกรองเบื้องต้น ไม่ใช่การวินิจฉัย
      </div>
      {locked && (
        <div className="a-note" role="status"><Icon name="lock" size={16} />
          มีผู้ทำแบบประเมินนี้แล้ว {results} ครั้ง จึงแก้ได้เฉพาะข้อความ ไม่สามารถเปลี่ยนจำนวนข้อ คะแนนตัวเลือก การกลับคะแนน ทิศทางคะแนน หรือช่วงคะแนนได้
        </div>
      )}

      <fieldset className="a-fs"><legend>ข้อมูลทั่วไป</legend>
        <div className="a-form">
          <label>รหัสระบบ (a-z 0-9 _ ขึ้นต้นด้วยตัวอักษร)
            <input value={f.id} disabled={!!existing} onChange={(e) => set('id', e.target.value)} maxLength={32} placeholder="เช่น sleep7" />
          </label>
          <label>รหัสย่อที่แสดง
            <input value={f.code} onChange={(e) => set('code', e.target.value)} maxLength={16} placeholder="เช่น SLP-7" />
          </label>
          <label style={{ flex: '1 1 260px' }}>ชื่อแบบประเมิน
            <input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={100} />
          </label>
          <label>หมวด
            <select value={f.category} onChange={(e) => set('category', e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label>ไอคอน
            <select value={f.icon} onChange={(e) => set('icon', e.target.value)}>
              {CUSTOM_ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </label>
          <label>เวลาโดยประมาณ (นาที)
            <input type="number" min={1} max={60} value={f.minutes} onChange={(e) => set('minutes', Number(e.target.value))} />
          </label>
          <label style={{ flex: '1 1 260px' }}>แหล่งที่มา
            <input value={f.source} onChange={(e) => set('source', e.target.value)} maxLength={100} />
          </label>
          <label>ทิศทางคะแนน
            <select value={f.direction} disabled={locked} onChange={(e) => set('direction', e.target.value as Form['direction'])}>
              <option value="lower-better">คะแนนต่ำ = ดี (เช่น อาการ ความเครียด)</option>
              <option value="higher-better">คะแนนสูง = ดี (เช่น จุดแข็ง)</option>
            </select>
          </label>
        </div>
        <div className="a-form" style={{ marginTop: 12 }}>
          <label style={{ flex: '1 1 100%' }}>คำอธิบายสั้น
            <textarea rows={2} value={f.intro} maxLength={500} onChange={(e) => set('intro', e.target.value)} />
          </label>
          <label style={{ flex: '1 1 100%' }}>ข้อความนำก่อนตอบ
            <input value={f.prompt} maxLength={200} onChange={(e) => set('prompt', e.target.value)} />
          </label>
        </div>
      </fieldset>

      <fieldset className="a-fs"><legend>ตัวเลือกคำตอบและคะแนน</legend>
        {f.scale.map((o, i) => (
          <div className="a-form a-rowform" key={i}>
            <label style={{ flex: '1 1 200px' }}>ข้อความตัวเลือก {i + 1}
              <input value={o.label} maxLength={40} onChange={(e) => set('scale', upd(f.scale, i, { label: e.target.value }))} />
            </label>
            <label>คะแนน
              <input type="number" min={0} max={10} value={o.value} disabled={locked} onChange={(e) => set('scale', upd(f.scale, i, { value: Number(e.target.value) }))} />
            </label>
            <button type="button" className="btn btn-secondary" disabled={locked || f.scale.length <= 2} onClick={() => set('scale', f.scale.filter((_, j) => j !== i))} aria-label={`ลบตัวเลือก ${i + 1}`}>ลบ</button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary" disabled={locked || f.scale.length >= 7}
          onClick={() => set('scale', [...f.scale, { label: '', value: maxScale + 1 }])}>+ เพิ่มตัวเลือก</button>
      </fieldset>

      <fieldset className="a-fs"><legend>ข้อคำถาม ({f.items.length} ข้อ)</legend>
        {f.items.map((it, i) => (
          <div className="a-form a-rowform" key={i}>
            <label style={{ flex: '1 1 320px' }}>ข้อ {i + 1}
              <input value={it.text} maxLength={300} onChange={(e) => set('items', upd(f.items, i, { text: e.target.value }))} />
            </label>
            <label className="a-check">
              <span><input type="checkbox" checked={it.reverse} disabled={locked} onChange={(e) => set('items', upd(f.items, i, { reverse: e.target.checked }))} /> กลับคะแนน</span>
            </label>
            <button type="button" className="btn btn-secondary" disabled={locked || f.items.length <= 1} onClick={() => set('items', f.items.filter((_, j) => j !== i))} aria-label={`ลบข้อ ${i + 1}`}>ลบ</button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary" disabled={locked || f.items.length >= 60}
          onClick={() => set('items', [...f.items, { text: '', reverse: false }])}>+ เพิ่มข้อคำถาม</button>
      </fieldset>

      <fieldset className="a-fs"><legend>เกณฑ์การแปลผล (คะแนนรวมสูงสุด {top})</legend>
        <p className="small a-muted" style={{ marginTop: 0 }}>ช่วงต้องเริ่มที่ 0 ต่อเนื่องกัน ไม่เว้นและไม่ซ้อน และช่วงสุดท้ายต้องจบที่ {top}</p>
        {f.bands.map((b, i) => (
          <div className="a-band-edit" key={i}>
            <div className="a-form a-rowform">
              <label>ตั้งแต่<input type="number" min={0} value={b.min} disabled={locked} onChange={(e) => set('bands', upd(f.bands, i, { min: Number(e.target.value) }))} /></label>
              <label>ถึง<input type="number" min={0} value={b.max} disabled={locked} onChange={(e) => set('bands', upd(f.bands, i, { max: Number(e.target.value) }))} /></label>
              <label>ระดับ
                <select value={b.level} disabled={locked} onChange={(e) => set('bands', upd(f.bands, i, { level: e.target.value as Level }))}>
                  {LEVELS_ORDER.map((l) => <option key={l} value={l}>{LEVEL_NAMES[l]}</option>)}
                </select>
              </label>
              <label style={{ flex: '1 1 200px' }}>ชื่อผลการประเมิน
                <input value={b.label} maxLength={40} onChange={(e) => set('bands', upd(f.bands, i, { label: e.target.value }))} />
              </label>
              <button type="button" className="btn btn-secondary" disabled={locked || f.bands.length <= 2} onClick={() => set('bands', f.bands.filter((_, j) => j !== i))} aria-label={`ลบช่วงคะแนน ${i + 1}`}>ลบ</button>
            </div>
            <div className="a-form" style={{ marginTop: 8 }}>
              <label style={{ flex: '1 1 100%' }}>คำอธิบายผล
                <textarea rows={2} value={b.summary} maxLength={300} onChange={(e) => set('bands', upd(f.bands, i, { summary: e.target.value }))} />
              </label>
              <label style={{ flex: '1 1 100%' }}>คำแนะนำ (บรรทัดละ 1 ข้อ สูงสุด 5 ข้อ)
                <textarea rows={2} value={b.advice} onChange={(e) => set('bands', upd(f.bands, i, { advice: e.target.value }))} />
              </label>
            </div>
          </div>
        ))}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" disabled={locked || f.bands.length >= 6}
            onClick={() => set('bands', [...f.bands, { min: (f.bands.at(-1)?.max ?? -1) + 1, max: top, level: 'moderate', label: '', summary: '', advice: '' }])}>+ เพิ่มช่วงคะแนน</button>
          <button type="button" className="btn btn-secondary" disabled={locked}
            onClick={() => set('bands', f.bands.map((b, i) => (i === f.bands.length - 1 ? { ...b, max: top } : b)))}>ปรับช่วงสุดท้ายให้จบที่ {top}</button>
        </div>
      </fieldset>

      {problem && <div className="a-note" role="alert" style={{ borderColor: '#E6B3B3' }}><Icon name="info" size={16} />{problem}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" style={{ minHeight: 46, fontSize: '0.9375rem' }} disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button type="button" className="btn btn-secondary" style={{ minHeight: 46, fontSize: '0.9375rem' }} onClick={onCancel}>ยกเลิก</button>
      </div>
    </form>
  );
}
