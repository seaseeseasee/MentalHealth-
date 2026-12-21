import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AGE_RANGES, GENDERS, type AgeRange, type Gender } from '../../../shared/profile.ts';
import { api } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Icon } from '../components/Icon.tsx';
import { Loading } from '../components/ui.tsx';
import { getName, saveName } from '../localName.ts';
import { clearAllDrafts } from './Questionnaire.tsx';

const POINTS = [
  { icon: 'tests', bg: '#1E63C4', text: 'แบบประเมิน 9 ด้าน ใช้เวลาชุดละ 1–5 นาที' },
  { icon: 'history', bg: '#7A58D6', text: 'ดูผลและแนวโน้มของคุณได้ในเบราว์เซอร์นี้' },
  { icon: 'shield', bg: '#2E9E62', text: 'ไม่ต้องใช้อีเมลหรือรหัสผ่าน' }
];

const STEPS = ['ชื่อที่ให้เรียก', 'ช่วงอายุ', 'เพศ', 'ยืนยัน'];

function Choices<T extends string>({ group, legend, options, value, onChange }: {
  group: string; legend: string; options: readonly { id: T; label: string }[]; value: T | ''; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label key={o.id} className={`answer${value === o.id ? ' selected' : ''}`}>
          <input type="radio" name={group} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
          <span className="grow">{o.label}</span>
          {value === o.id && <span className="tick" aria-hidden="true"><Icon name="check" size={14} strokeWidth={3} /></span>}
        </label>
      ))}
    </fieldset>
  );
}

/** Anonymous registration in four steps. The name stays on this device; only age range and gender are sent. */
export function Start() {
  const { profile, loading, setProfile } = useAuth();
  const location = useLocation();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(getName);
  const [ageRange, setAgeRange] = useState<AgeRange | ''>('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Where the visitor was heading. Taken from router state, never from the URL.
  const from = (location.state as { from?: string } | null)?.from ?? '/home';

  if (loading) return <Loading />;
  if (profile) return <Navigate to={from} replace />;

  const problem = [
    name.trim() ? '' : 'กรุณาบอกชื่อที่ต้องการให้เรียก',
    ageRange ? '' : 'กรุณาเลือกช่วงอายุ',
    gender ? '' : 'กรุณาเลือกเพศ',
    consent ? '' : 'กรุณาติ๊กยินยอมให้เก็บข้อมูลสุขภาพก่อนเริ่มใช้งาน'
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem[step]) return setError(problem[step]);
    setError('');
    if (step < STEPS.length - 1) return setStep(step + 1);
    setBusy(true);
    try {
      // The name is deliberately not part of this request. The server records the time of consent itself.
      const { user } = await api.register({ ageRange: ageRange as AgeRange, gender: gender as Gender });
      clearAllDrafts(user.id); // unfinished answers of whoever used this browser before
      saveName(name);
      setProfile(user);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <aside className="auth-art">
        <Link to="/welcome" className="brand auth-brand">
          <span className="brand-mark"><Icon name="sprout" size={22} /></span>
          <span><span className="brand-name">MindEase</span><span className="brand-sub">ระบบประเมินสุขภาพจิตเบื้องต้น</span></span>
        </Link>
        <div className="auth-art-copy">
          <p className="auth-art-title">ดูแลใจ…ให้แข็งแรง</p>
          <p className="auth-art-sub">เริ่มได้จากการประเมินตัวเอง</p>
        </div>
        <img src="/illustrations/wave.webp" alt="" width="465" height="496" className="auth-art-img" />
        <ul className="auth-points">
          {POINTS.map((p) => (
            <li key={p.text}><span className="icon-circle" style={{ width: 34, height: 34, background: p.bg }}><Icon name={p.icon} size={17} /></span>{p.text}</li>
          ))}
        </ul>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <Link to="/welcome" className="auth-back"><Icon name="back" size={18} />ดูหน้าแรก</Link>
          <h1 className="h1" style={{ fontSize: '1.625rem' }}>เริ่มใช้งาน</h1>
          <p className="muted small" style={{ margin: '4px 0 10px' }}>ขั้นที่ {step + 1} จาก {STEPS.length} · {STEPS[step]}</p>
          <div className="progress" role="progressbar" aria-label="ความคืบหน้า" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} style={{ marginBottom: 18 }}>
            <div style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>

          <form onSubmit={submit} className="stack" style={{ gap: 14 }} noValidate>
            {step === 0 && (
              <label className="field">ชื่อที่ต้องการให้ระบบเรียก
                {/* No `name` attribute: this value must never be able to travel in a form submission. */}
                <input id="preferred-name" autoComplete="off" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น มายด์" />
                <span className="caption muted" style={{ fontWeight: 400 }}>เก็บไว้ในเบราว์เซอร์นี้เท่านั้น ไม่ส่งไปที่เซิร์ฟเวอร์</span>
              </label>
            )}
            {step === 1 && <Choices group="age" legend="ช่วงอายุ" options={AGE_RANGES} value={ageRange} onChange={setAgeRange} />}
            {step === 2 && <Choices group="gender" legend="เพศ" options={GENDERS} value={gender} onChange={setGender} />}
            {step === 3 && (
              <>
                <dl className="card" style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', fontSize: '0.9375rem' }}>
                  <dt className="muted">ชื่อที่ให้เรียก</dt><dd style={{ margin: 0 }}>{name.trim()}</dd>
                  <dt className="muted">ช่วงอายุ</dt><dd style={{ margin: 0 }}>{AGE_RANGES.find((a) => a.id === ageRange)?.label}</dd>
                  <dt className="muted">เพศ</dt><dd style={{ margin: 0 }}>{GENDERS.find((g) => g.id === gender)?.label}</dd>
                </dl>
                <div className="auth-consent">
                  <strong className="row" style={{ gap: 8, fontFamily: 'var(--font-head)', fontWeight: 500, color: 'var(--heading)' }}><Icon name="lock" size={18} />ความเป็นส่วนตัวของคุณ (PDPA)</strong>
                  <p style={{ margin: '4px 0 10px' }}>
                    เซิร์ฟเวอร์ได้รับเฉพาะช่วงอายุและเพศ (ไม่ได้รับชื่อ) และเก็บคำตอบ ผลการประเมิน บันทึกอารมณ์ ภายใต้รหัสสุ่ม
                    เพื่อแสดงผลให้คุณและนับสถิติภาพรวม ใช้คุกกี้รหัสสุ่มประจำเบราว์เซอร์ ลบข้อมูลได้จากหน้าโปรไฟล์
                  </p>
                  <label className="row" style={{ gap: 10, cursor: 'pointer', alignItems: 'flex-start' }}>
                    <input id="consent" type="checkbox" className="switch" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
                    <span>ฉันยินยอมให้เก็บและใช้ข้อมูลสุขภาพตามที่ระบุข้างต้น</span>
                  </label>
                </div>
              </>
            )}
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <div className="row" style={{ gap: 8 }}>
              {step > 0 && <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => { setError(''); setStep(step - 1); }}>ก่อนหน้า</button>}
              <button className="btn btn-primary btn-lg" style={{ flex: 2 }} disabled={busy}>
                {step < STEPS.length - 1 ? 'ถัดไป' : busy ? 'กำลังเริ่ม…' : 'ยืนยันและเข้าใช้งาน'}
              </button>
            </div>
          </form>
          <p className="small muted" style={{ textAlign: 'center', margin: '16px 0 0' }}>
            เจ้าหน้าที่? <Link to="/admin/login" style={{ fontWeight: 600 }}>เข้าสู่ระบบแดชบอร์ด</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
