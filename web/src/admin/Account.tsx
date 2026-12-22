// An account changes its own password here; the shared environment password is changed on the server.
import { useState, type FormEvent } from 'react';
import { useToast } from '../components/toast.tsx';
import { adminApi } from './adminApi.ts';
import { useStaff } from './staff.tsx';

export function Account() {
  const { staff } = useStaff();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await adminApi.changeMyPassword(current, next);
      toast.success('เปลี่ยนรหัสผ่านแล้ว');
      setCurrent(''); setNext('');
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  return (
    <section className="a-card" style={{ maxWidth: 520 }}>
      <div className="a-card-head"><div><h2>บัญชีของฉัน</h2>
        <div className="a-sub">{staff.username ? `ชื่อผู้ใช้: ${staff.username} · ${staff.role === 'admin' ? 'ผู้ดูแลระบบ' : 'เจ้าหน้าที่'}` : 'เข้าด้วยรหัสผ่านร่วมของระบบ'}</div></div></div>
      {staff.system ? (
        <div className="a-note">รหัสผ่านร่วมของระบบตั้งที่เซิร์ฟเวอร์ (ตัวแปร ADMIN_PASSWORD / ANALYST_PASSWORD) ไม่สามารถเปลี่ยนจากหน้านี้ ผู้ดูแลระบบสร้างบัญชีส่วนตัวได้ที่เมนู “จัดการเจ้าหน้าที่”</div>
      ) : (
        <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
          <label className="field">รหัสผ่านปัจจุบัน
            <input required type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </label>
          <label className="field">รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)
            <input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'เปลี่ยนรหัสผ่าน'}</button>
        </form>
      )}
    </section>
  );
}
