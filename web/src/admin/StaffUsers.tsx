// Staff account management (administrators only): list, search, create, change role, suspend, reset password.
import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon.tsx';
import { useToast } from '../components/toast.tsx';
import { adminApi, useAdminData, type StaffRole, type StaffUser } from './adminApi.ts';
import { AdminState, Kpi } from './AdminLayout.tsx';
import { useStaff } from './staff.tsx';

const ROLE_TH: Record<StaffRole, string> = { admin: 'ผู้ดูแลระบบ', staff: 'เจ้าหน้าที่ (ดูอย่างเดียว)' };
const dateTime = (iso: string | null) => iso
  ? new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' })
  : '—';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function StaffUsers() {
  const toast = useToast();
  const { staff } = useStaff();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<StaffUser | null>(null);
  const search = useDebounced(q.trim());

  useEffect(() => { setPage(1); }, [search, role, status]);
  const key = `${search}|${role}|${status}|${page}|${version}`;
  const { data, error, loading } = useAdminData(
    () => adminApi.staffUsers({ ...(search ? { q: search } : {}), ...(role ? { role } : {}), ...(status ? { status } : {}), page: String(page), limit: '10' }), key);
  const refresh = () => setVersion((v) => v + 1);

  async function act(work: () => Promise<unknown>, done: string) {
    try { await work(); toast.success(done); refresh(); } catch (e) { toast.error((e as Error).message); }
  }
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="a-stackv">
      {data && (
        <div className="a-kpis">
          <Kpi label="บัญชีทั้งหมด" value={data.counts.total} icon="users" />
          <Kpi label="ใช้งานอยู่" value={data.counts.active} icon="check" />
          <Kpi label="ถูกระงับ" value={data.counts.disabled} icon="lock" />
          <Kpi label="ผู้ดูแลระบบ" value={data.counts.admins} icon="shield" />
        </div>
      )}

      <section className="a-card">
        <div className="a-card-head">
          <div style={{ marginRight: 'auto' }}>
            <h2>บัญชีเจ้าหน้าที่</h2>
            <div className="a-sub">ผู้ใช้ทั่วไปไม่ต้องมีบัญชีและไม่ถูกจัดการที่นี่ · บัญชีเหล่านี้ใช้เข้าส่วนเจ้าหน้าที่เท่านั้น</div>
          </div>
          <button type="button" className="btn btn-primary" style={{ minHeight: 44, fontSize: '0.9375rem' }} onClick={() => setCreating(true)}>
            <Icon name="user" size={18} />เพิ่มบัญชี
          </button>
        </div>

        <div className="a-filter-row">
          <label className="field">ค้นหาชื่อผู้ใช้
            <input type="search" value={q} maxLength={32} placeholder="เช่น nurse01" onChange={(e) => setQ(e.target.value)} />
          </label>
          <label className="field">บทบาท
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">ทั้งหมด</option><option value="admin">ผู้ดูแลระบบ</option><option value="staff">เจ้าหน้าที่</option>
            </select>
          </label>
          <label className="field">สถานะ
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">ทั้งหมด</option><option value="active">ใช้งานอยู่</option><option value="disabled">ถูกระงับ</option>
            </select>
          </label>
        </div>

        <AdminState error={error} loading={loading} hasData={!!data} />
        {data && data.items.length === 0 && <div className="a-empty">ไม่พบบัญชีที่ตรงกับเงื่อนไข</div>}
        {data && data.items.length > 0 && (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr>
                <th scope="col">ชื่อผู้ใช้</th><th scope="col">บทบาท</th><th scope="col">สถานะ</th>
                <th scope="col">สร้างเมื่อ</th><th scope="col">เข้าสู่ระบบล่าสุด</th><th scope="col">การจัดการ</th>
              </tr></thead>
              <tbody>
                {data.items.map((u) => {
                  const me = staff.username === u.username;
                  return (
                    <tr key={u.id}>
                      <td><b>{u.username}</b>{me && <span className="pd-chip" style={{ marginLeft: 8 }}>คุณ</span>}</td>
                      <td>
                        <select aria-label={`บทบาทของ ${u.username}`} value={u.role} disabled={me}
                          onChange={(e) => act(() => adminApi.setStaffRole(u.id, e.target.value as StaffRole), `เปลี่ยนบทบาทของ ${u.username} แล้ว`)}>
                          <option value="admin">{ROLE_TH.admin}</option><option value="staff">{ROLE_TH.staff}</option>
                        </select>
                      </td>
                      <td><span className={`a-status ${u.active ? 'on' : 'off'}`}>{u.active ? 'ใช้งานอยู่' : 'ถูกระงับ'}</span></td>
                      <td>{dateTime(u.createdAt)}</td>
                      <td>{dateTime(u.lastLoginAt)}</td>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          <button type="button" className="btn btn-secondary a-sm" disabled={me && u.active}
                            onClick={() => act(() => adminApi.setStaffActive(u.id, !u.active), u.active ? `ระงับ ${u.username} แล้ว` : `เปิดใช้งาน ${u.username} แล้ว`)}>
                            {u.active ? 'ระงับ' : 'เปิดใช้งาน'}
                          </button>
                          <button type="button" className="btn btn-secondary a-sm" onClick={() => setResetting(u)}>รีเซ็ตรหัสผ่าน</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.limit && (
          <div className="a-pager">
            <button type="button" className="btn btn-secondary a-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>ก่อนหน้า</button>
            <span>หน้า {page} / {pages} · {data.total} บัญชี</span>
            <button type="button" className="btn btn-secondary a-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>ถัดไป</button>
          </div>
        )}
        <p className="a-foot">ทุกการเพิ่ม แก้ไข ระงับ และรีเซ็ตรหัสผ่านถูกบันทึกในหน้า “ประวัติการใช้งาน” · รหัสผ่านไม่ถูกเก็บเป็นข้อความธรรมดา</p>
      </section>

      {creating && <CreateDialog onClose={() => setCreating(false)} onDone={() => { setCreating(false); refresh(); }} />}
      {resetting && <ResetDialog user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="a-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="a-modal-card">
        <div className="a-card-head"><h2 style={{ marginRight: 'auto' }}>{title}</h2>
          <button type="button" className="a-link-btn" onClick={onClose} aria-label="ปิด"><Icon name="close" size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

function CreateDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<StaffRole>('staff');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await adminApi.createStaff({ username: username.trim(), password, role });
      toast.success(`สร้างบัญชี ${username.trim().toLowerCase()} แล้ว`);
      onDone();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }
  return (
    <Dialog title="เพิ่มบัญชีเจ้าหน้าที่" onClose={onClose}>
      <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
        <label className="field">ชื่อผู้ใช้ (a-z 0-9 . _ - ยาว 3–32 ตัว ห้ามใช้อีเมล)
          <input required autoFocus autoComplete="off" value={username} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field">รหัสผ่านเริ่มต้น (อย่างน้อย 12 ตัวอักษร)
          <input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="field">บทบาท
          <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
            <option value="staff">{ROLE_TH.staff}</option><option value="admin">{ROLE_TH.admin}</option>
          </select>
        </label>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'สร้างบัญชี'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function ResetDialog({ user, onClose }: { user: StaffUser; onClose: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await adminApi.resetStaffPassword(user.id, password);
      toast.success(`รีเซ็ตรหัสผ่านของ ${user.username} แล้ว และออกจากระบบทุกอุปกรณ์`);
      onClose();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }
  return (
    <Dialog title={`รีเซ็ตรหัสผ่าน: ${user.username}`} onClose={onClose}>
      <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
        <label className="field">รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)
          <input required autoFocus type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p className="muted small" style={{ margin: 0 }}>บัญชีนี้จะถูกออกจากระบบทุกอุปกรณ์ทันที แจ้งรหัสผ่านใหม่ให้เจ้าของบัญชีผ่านช่องทางที่ปลอดภัย</p>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'รีเซ็ตรหัสผ่าน'}</button>
        </div>
      </form>
    </Dialog>
  );
}
