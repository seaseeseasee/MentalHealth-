import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon.tsx';
import { adminApi } from './adminApi.ts';

export function AdminLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await adminApi.login(password, username.trim() || undefined);
      navigate((location.state as { from?: string } | null)?.from ?? '/admin', { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth-main" style={{ minHeight: '100dvh' }}>
      <div className="auth-card">
        <Link to="/welcome" className="auth-back"><Icon name="back" size={18} />กลับหน้าแรก</Link>
        <h1 className="h1" style={{ fontSize: '1.625rem' }}>เข้าสู่ระบบเจ้าหน้าที่</h1>
        <p className="muted small" style={{ margin: '4px 0 20px' }}>สำหรับเจ้าหน้าที่และผู้ดูแลระบบเท่านั้น</p>
        <form onSubmit={submit} className="stack" style={{ gap: 14 }}>
          <label className="field">ชื่อผู้ใช้ <span className="muted small">(เว้นว่างได้ หากใช้รหัสผ่านร่วมของระบบ)</span>
            <input type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32} value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label className="field">รหัสผ่าน
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
        </form>
      </div>
    </main>
  );
}
