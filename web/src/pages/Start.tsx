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

/** The "start using" form: a name that stays on this device, plus age range and sex. */
export function Start() {
  const { profile, loading, setProfile } = useAuth();
  const location = useLocation();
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('กรุณาบอกชื่อที่ต้องการให้เรียก');
    if (!ageRange) return setError('กรุณาเลือกช่วงอายุ');
    if (!gender) return setError('กรุณาเลือกเพศ');
    if (!consent) return setError('กรุณาติ๊กยินยอมให้เก็บข้อมูลสุขภาพก่อนเริ่มใช้งาน');
    setBusy(true);
    setError('');
    try {
      // The name is deliberately not part of this request. The server records the time of consent itself.
      const result = await api.startProfile({ ageRange, gender });
      clearAllDrafts(result.profile.id); // unfinished answers of whoever used this browser before
      saveName(name);
      setProfile(result.profile);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <aside className="auth-art">
        <Link to="/" className="brand auth-brand">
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
          <Link to="/" className="auth-back"><Icon name="back" size={18} />กลับหน้าแรก</Link>
          <h1 className="h1" style={{ fontSize: 26 }}>เริ่มใช้งาน</h1>
          <p className="muted small" style={{ margin: '4px 0 20px' }}>กรอก 3 ช่องและยินยอม แล้วเริ่มทำแบบประเมินได้เลย</p>

          <form onSubmit={submit} className="stack" style={{ gap: 14 }} noValidate>
            <label className="field">ชื่อที่ต้องการให้เรียก
              {/* No `name` attribute: this value must never be able to travel in a form submission. */}
              <input id="preferred-name" autoComplete="off" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น มายด์" />
              <span className="caption muted" style={{ fontWeight: 400 }}>เก็บไว้ในเบราว์เซอร์นี้เท่านั้น ไม่ส่งไปที่เซิร์ฟเวอร์</span>
            </label>
            <label className="field">ช่วงอายุ
              <select id="age-range" required value={ageRange} onChange={(e) => setAgeRange(e.target.value as AgeRange)}>
                <option value="" disabled>เลือกช่วงอายุ</option>
                {AGE_RANGES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
            <label className="field">เพศ
              <select id="gender" required value={gender} onChange={(e) => setGender(e.target.value as Gender)}>
                <option value="" disabled>เลือกเพศ</option>
                {GENDERS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
            </label>
            <div className="auth-consent">
              <strong className="row" style={{ gap: 8, fontFamily: 'var(--font-head)', fontWeight: 500, color: 'var(--heading)' }}><Icon name="lock" size={18} />ความเป็นส่วนตัวของคุณ (PDPA)</strong>
              <p style={{ margin: '4px 0 10px' }}>
                เราเก็บช่วงอายุ เพศ คำตอบ ผลการประเมิน และบันทึกอารมณ์ เพื่อแสดงผลให้คุณ
                และนับสถิติภาพรวมที่ไม่ระบุตัวบุคคล โดยใช้คุกกี้รหัสสุ่มประจำเบราว์เซอร์ ลบข้อมูลได้ทุกเมื่อจากหน้าโปรไฟล์
              </p>
              <label className="row" style={{ gap: 10, cursor: 'pointer', alignItems: 'flex-start' }}>
                <input id="consent" type="checkbox" className="switch" required checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
                <span>ฉันยินยอมให้เก็บและใช้ข้อมูลสุขภาพตามที่ระบุข้างต้น</span>
              </label>
            </div>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'กำลังเริ่ม…' : 'เริ่มใช้งาน'}</button>
          </form>
          <p className="small muted" style={{ textAlign: 'center', margin: '16px 0 0' }}>
            เจ้าหน้าที่? <Link to="/admin/login" style={{ fontWeight: 600 }}>เข้าสู่ระบบแดชบอร์ด</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
