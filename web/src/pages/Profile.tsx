import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AGE_RANGES, GENDERS, type AgeRange, type Gender } from '../../../shared/profile.ts';
import { bangkokClock, api, thaiDate, useLiveData, type Stats } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Avatar, DEFAULT_AVATAR, type AvatarConfig } from '../components/Avatar.tsx';
import { Icon } from '../components/Icon.tsx';
import { saveName, useLocalName } from '../localName.ts';

type Part = 'skin' | 'hair' | 'hairColor' | 'outfit';

const PARTS: { id: Part; label: string; swatch: boolean; options: [string, string][] }[] = [
  { id: 'skin', label: 'สีผิว', swatch: true, options: [['#FBE0C8', 'ขาวอมชมพู'], ['#F5C9A6', 'น้ำผึ้งอ่อน'], ['#D9A27A', 'แทน'], ['#A86E4C', 'คล้ำ']] },
  { id: 'hair', label: 'ทรงผม', swatch: false, options: [['short', 'สั้น'], ['bob', 'บ๊อบ'], ['bun', 'มวยผม'], ['curly', 'หยิก']] },
  { id: 'hairColor', label: 'สีผม', swatch: true, options: [['#2B2220', 'ดำ'], ['#4A3228', 'น้ำตาลเข้ม'], ['#B9774A', 'น้ำตาลทอง'], ['#8C7AC8', 'ลาเวนเดอร์']] },
  { id: 'outfit', label: 'ชุด', swatch: false, options: [['hoodie', 'ฮู้ดดี้'], ['sweater', 'สเวตเตอร์'], ['scrubs', 'ชุดสครับ']] }
];

export function Profile() {
  const { profile: user, setProfile, endSession, deleteData } = useAuth();
  const navigate = useNavigate();
  const name = useLocalName();

  const [draftName, setDraftName] = useState(name);
  const [avatar, setAvatar] = useState<AvatarConfig>(user?.avatar ?? DEFAULT_AVATAR);
  const [part, setPart] = useState<Part>('skin');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'end' | 'delete' | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  useLiveData(() => {
    api.stats().then(setStats).catch(() => undefined);
  });

  if (!user) return null;
  const dirty = JSON.stringify(avatar) !== JSON.stringify(user.avatar);
  const current = PARTS.find((p) => p.id === part)!;

  async function save(request: () => ReturnType<typeof api.updateProfile>, note: string) {
    setSaving(true);
    setMessage('');
    try {
      const { user: updated } = await request();
      setProfile(updated);
      setMessage(note);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const saveDetails = (ageRange: AgeRange, gender: Gender) => save(() => api.updateProfile({ ageRange, gender }), 'บันทึกข้อมูลแล้ว');

  async function leave(action: () => Promise<void>) {
    try {
      await action();
      navigate('/', { replace: true });
    } catch (e) {
      setMessage((e as Error).message);
      setConfirm(null);
    }
  }

  const selectStyle = { minHeight: 42, borderRadius: 12, border: '1px solid var(--line)', background: '#fff', padding: '0 10px', maxWidth: '100%' };

  return (
    <main className="screen wide profile">
      <h1 className="h1">โปรไฟล์</h1>

      <div className="profile-grid">
        <aside className="profile-side">
          <section className="profile-card">
            <div className="profile-avatar"><Avatar config={avatar} size={128} bg="#fff" label="อวตารของคุณ" /></div>
            <div style={{ fontFamily: 'var(--font-head)', fontSize: '1.375rem', color: 'var(--heading)', marginTop: 10 }}>{name ? `คุณ${name}` : 'ยังไม่ได้ตั้งชื่อ'}</div>
            <div className="profile-stats">
              <div><b>{stats?.totalResults ?? '–'}</b><span>ครั้งที่ประเมิน</span></div>
              <div><b>{stats?.streak ?? '–'}</b><span>วันบันทึกต่อเนื่อง</span></div>
              <div><b>{thaiDate(user.createdAt, false)}</b><span>เริ่มใช้เมื่อ {bangkokClock(user.createdAt).getUTCFullYear() + 543}</span></div>
            </div>
          </section>
        </aside>

        <div className="stack" style={{ gap: 14, minWidth: 0 }}>
          <section className="card" aria-labelledby="custom-h">
            <div className="row" style={{ marginBottom: 12 }}>
              <span className="icon-circle" style={{ width: 38, height: 38, background: '#D04F7B' }}><Icon name="star" size={18} /></span>
              <div className="grow">
                <h2 id="custom-h" className="h2">แต่งตัวให้เพื่อนคู่ใจ</h2>
                <div className="caption muted">ดูตัวอย่างได้ทันทีที่การ์ดโปรไฟล์ กดบันทึกเมื่อพอใจ</div>
              </div>
            </div>
            <div className="segmented" role="tablist" aria-label="ส่วนที่ปรับแต่ง">
              {PARTS.map((p) => (
                <button key={p.id} type="button" role="tab" aria-selected={part === p.id} onClick={() => setPart(p.id)} style={{ fontSize: '0.8125rem' }}>{p.label}</button>
              ))}
            </div>
            <div role="tabpanel" className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              {current.options.map(([value, label]) => {
                const on = avatar[part] === value;
                return (
                  <button key={value} type="button" aria-pressed={on} onClick={() => setAvatar({ ...avatar, [part]: value })}
                    className="row"
                    style={{ gap: 8, minHeight: 44, padding: current.swatch ? '0 14px 0 6px' : '0 16px', borderRadius: 999, border: `2px solid ${on ? 'var(--lav-600)' : 'var(--line)'}`, background: on ? 'var(--lav-50)' : '#fff', fontSize: '0.875rem', cursor: 'pointer' }}>
                    {current.swatch && <span style={{ width: 28, height: 28, borderRadius: '50%', background: value, border: '2px solid #fff', boxShadow: '0 0 0 1px var(--line)' }} />}
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
              <label className="row grow small" style={{ justifyContent: 'space-between', minHeight: 44, cursor: 'pointer', minWidth: 160 }}>
                ใส่แว่นตา
                <input type="checkbox" className="switch" checked={avatar.glasses} onChange={(e) => setAvatar({ ...avatar, glasses: e.target.checked })} />
              </label>
              <button type="button" className="btn btn-primary" style={{ minHeight: 44, fontSize: '0.9375rem' }} disabled={!dirty || saving}
                onClick={() => save(() => api.updatePreferences({ avatar }), 'บันทึกอวตารแล้ว')}>
                บันทึกอวตาร
              </button>
            </div>
          </section>

          {message && <div className="note-info" role="status"><Icon name="check" size={18} />{message}</div>}

          <section className="card" aria-labelledby="name-h">
            <h2 id="name-h" className="h2">ชื่อที่ต้องการให้เรียก</h2>
            <p className="caption muted" style={{ margin: '2px 0 10px' }}>เก็บไว้ในเบราว์เซอร์นี้เท่านั้น ไม่ส่งไปที่เซิร์ฟเวอร์</p>
            <form className="row" style={{ flexWrap: 'wrap', gap: 8 }} onSubmit={(e) => { e.preventDefault(); saveName(draftName); setDraftName(draftName.trim()); setMessage('บันทึกชื่อแล้ว'); }}>
              <label className="field grow" style={{ minWidth: 180 }}>
                <span className="sr-only">ชื่อที่ต้องการให้เรียก</span>
                <input id="preferred-name" autoComplete="off" maxLength={40} value={draftName} onChange={(e) => setDraftName(e.target.value)} />
              </label>
              <button className="btn btn-primary" style={{ minHeight: 44, fontSize: '0.9375rem' }} disabled={!draftName.trim() || draftName.trim() === name}>บันทึกชื่อ</button>
              <button type="button" className="btn btn-secondary" style={{ minHeight: 44, fontSize: '0.9375rem' }} disabled={!name}
                onClick={() => { saveName(''); setDraftName(''); setMessage('ล้างชื่อที่บันทึกไว้แล้ว'); }}>ล้างชื่อ</button>
            </form>
          </section>

          <section className="card" aria-labelledby="settings-h" style={{ padding: '14px 16px 4px' }}>
            <h2 id="settings-h" className="h2" style={{ marginBottom: 4 }}>ข้อมูลและการตั้งค่า</h2>
            <label className="settings-row">
              <span className="icon-circle" style={{ width: 38, height: 38, background: '#1E63C4' }}><Icon name="calendar" size={18} /></span>
              <span className="grow" style={{ fontSize: '0.9375rem' }}>ช่วงอายุ</span>
              <select value={user.ageRange} disabled={saving} onChange={(e) => saveDetails(e.target.value as AgeRange, user.gender)} style={selectStyle}>
                {AGE_RANGES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
            <label className="settings-row">
              <span className="icon-circle" style={{ width: 38, height: 38, background: '#B98600' }}><Icon name="user" size={18} /></span>
              <span className="grow" style={{ fontSize: '0.9375rem' }}>เพศ<span className="caption muted" style={{ display: 'block' }}>ชาย/หญิง ใช้เลือกเกณฑ์ของ AUDIT-C หากเลือกอื่นจะถามเพศกำเนิดตอนทำ</span></span>
              <select value={user.gender} disabled={saving} onChange={(e) => saveDetails(user.ageRange, e.target.value as Gender)} style={selectStyle}>
                {GENDERS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
            </label>
            <label className="settings-row">
              <span className="icon-circle" style={{ width: 38, height: 38, background: '#7A58D6' }}><Icon name="bell" size={18} /></span>
              <span className="grow"><span style={{ display: 'block', fontSize: '0.9375rem' }}>เตือนบันทึกอารมณ์</span><span className="caption muted">เก็บค่าที่ตั้งไว้ · ระบบแจ้งเตือนจะเปิดใช้ในเวอร์ชันถัดไป</span></span>
              <input type="checkbox" className="switch" checked={user.notifyMood} onChange={(e) => save(() => api.updatePreferences({ notifyMood: e.target.checked }), 'บันทึกการตั้งค่าแล้ว')} />
            </label>
          </section>

          <section className="card" aria-labelledby="pdpa-h" style={{ padding: '14px 16px 4px' }}>
            <h2 id="pdpa-h" className="h2 row" style={{ gap: 8 }}><span style={{ color: '#2E9E62', display: 'flex' }}><Icon name="shield" /></span>ความเป็นส่วนตัวและข้อมูล (PDPA)</h2>
            <p className="caption muted" style={{ margin: '6px 0 0', fontSize: '0.8125rem' }}>ให้ความยินยอมเมื่อ {thaiDate(user.consentAt)} · ผลรายบุคคลแสดงให้คุณเท่านั้น ผู้ดูแลระบบเห็นเฉพาะสถิติภาพรวมที่ไม่ระบุตัวบุคคล</p>
            <a className="settings-row" href="/api/me/export" download="mindease-data.json">
              <span className="icon-circle" style={{ width: 38, height: 38, background: '#2E9E62' }}><Icon name="download" size={18} /></span>
              <span className="grow" style={{ fontSize: '0.9375rem' }}>ดาวน์โหลดข้อมูลของฉัน (JSON)</span>
              <Icon name="next" size={16} />
            </a>
            {confirm === 'end' ? (
              <div className="alert alert-error" style={{ margin: '8px 0 12px' }}>
                จบการใช้งานแล้วจะเปิดดูประวัติเดิมไม่ได้อีก (ไม่มีบัญชีให้กลับเข้ามา) ชื่อและคำตอบที่ทำค้างไว้จะถูกลบจากเบราว์เซอร์นี้
                <div className="row" style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-secondary" style={{ minHeight: 44, flex: 1 }} onClick={() => setConfirm(null)}>ยกเลิก</button>
                  <button type="button" className="btn btn-danger" style={{ minHeight: 44, flex: 1 }} onClick={() => leave(endSession)}>ยืนยันจบการใช้งาน</button>
                </div>
              </div>
            ) : (
              <button type="button" className="settings-row" onClick={() => setConfirm('end')}>
                <span className="icon-circle" style={{ width: 38, height: 38, background: '#1E63C4' }}><Icon name="logout" size={18} /></span>
                <span className="grow" style={{ fontSize: '0.9375rem' }}>จบการใช้งานบนเบราว์เซอร์นี้<span className="caption muted" style={{ display: 'block' }}>สำหรับเครื่องที่ใช้ร่วมกับคนอื่น</span></span>
              </button>
            )}
            {confirm === 'delete' ? (
              <div className="alert alert-error" style={{ margin: '8px 0 12px' }}>
                ลบข้อมูล ผลการประเมิน และบันทึกอารมณ์ทั้งหมดอย่างถาวร กู้คืนไม่ได้
                <div className="row" style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-secondary" style={{ minHeight: 44, flex: 1 }} onClick={() => setConfirm(null)}>ยกเลิก</button>
                  <button type="button" className="btn btn-danger" style={{ minHeight: 44, flex: 1 }} onClick={() => leave(deleteData)}>ยืนยันลบ</button>
                </div>
              </div>
            ) : (
              <button type="button" className="settings-row" onClick={() => setConfirm('delete')}>
                <span className="icon-circle" style={{ width: 38, height: 38, background: 'var(--rose-50)', color: 'var(--rose-700)' }}><Icon name="trash" size={18} /></span>
                <span className="grow" style={{ fontSize: '0.9375rem', color: 'var(--rose-700)' }}>ลบข้อมูลทั้งหมดของฉัน</span>
              </button>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
