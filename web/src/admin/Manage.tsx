import { useState, type FormEvent } from 'react';
import { useStaff } from './staff.tsx';
import { Icon } from '../components/Icon.tsx';
import { AssessmentIcon } from '../components/ui.tsx';
import { ASSESSMENTS, isCustomId, setCustomAssessments } from '../../../shared/assessments.ts';
import { adminApi, useAdminData } from './adminApi.ts';
import { AdminState } from './AdminLayout.tsx';
import { AssessmentEditor } from './AssessmentEditor.tsx';
import { useToast } from '../components/toast.tsx';

function ReadOnlyNote() {
  return <div className="a-note"><Icon name="lock" size={16} />บัญชีผู้วิเคราะห์ข้อมูล (analyst) ดูได้อย่างเดียว การแก้ไขทำได้เฉพาะผู้ดูแลระบบ (admin)</div>;
}

export function AssessmentConfig() {
  const { staff: user } = useStaff();
  const isAdmin = user.role === 'admin';
  const [rev, setRev] = useState(0);
  const [msg, setMsg] = useState('');
  const s = useAdminData(() => adminApi.assessmentSettings(), String(rev));
  const toast = useToast();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const custom = useAdminData(() => adminApi.customAssessments(), String(rev));
  const resultsOf = (id: string) => custom.data?.items.find((i) => i.assessment.id === id)?.results ?? 0;

  /** Keeps this browser's list in step so the new definition shows up without a reload. */
  async function refreshRegistry() {
    const r = await adminApi.customAssessments().catch(() => null);
    if (r) setCustomAssessments(r.items.map((i) => i.assessment));
    setRev((x) => x + 1);
  }

  async function toggle(id: string, enabled: boolean) {
    setMsg('');
    try {
      await adminApi.setAssessmentEnabled(id, enabled);
      setRev((r) => r + 1);
      setMsg(enabled ? 'เปิดใช้แบบประเมินแล้ว' : 'ปิดใช้แบบประเมินแล้ว ผู้ใช้จะไม่เห็นแบบประเมินนี้');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="a-stackv">
      {!isAdmin && <ReadOnlyNote />}
      <div className="a-note">
        <Icon name="info" size={16} />
        แบบประเมินมาตรฐานแก้ได้เฉพาะที่ไฟล์ shared/assessments.ts โดยผ่านการตรวจทานของทีมคลินิก ส่วนแบบประเมินที่ผู้ดูแลระบบสร้างเอง (ฉบับทดลอง) เพิ่มและแก้ไขได้ในหน้านี้
        ผลการประเมินเดิมไม่ถูกลบเมื่อปิดใช้
      </div>
      {msg && <div className="a-note" role="status">{msg}</div>}
      {isAdmin && editing === null && (
        <div><button type="button" className="btn btn-primary" style={{ minHeight: 46, fontSize: '0.9375rem' }} onClick={() => setEditing('new')}>สร้างแบบประเมินใหม่</button></div>
      )}
      {editing !== null && (
        <AssessmentEditor
          key={editing}
          existing={editing === 'new' ? undefined : ASSESSMENTS.find((x) => x.id === editing)}
          results={editing === 'new' ? 0 : resultsOf(editing)}
          onCancel={() => setEditing(null)}
          onDone={() => { setEditing(null); void refreshRegistry(); }}
          onSaved={(t) => toast.success(t)}
          onError={(t) => toast.error(t)}
        />
      )}
      <AdminState error={s.error} loading={s.loading} hasData={!!s.data} />
      {s.data && (
        <section className="a-card" style={{ padding: 0 }}>
          <ul className="a-manage">
            {s.data.assessments.map((a) => {
              const meta = ASSESSMENTS.find((x) => x.id === a.id)!;
              return (
                <li key={a.id}>
                  <AssessmentIcon id={a.id} icon={meta.icon} size={42} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b>{a.name} ({a.code})</b>
                    <span className="a-muted small" style={{ display: 'block' }}>{a.items} ข้อ · ~{a.minutes} นาที · {a.source}</span>
                  </span>
                  {isAdmin && isCustomId(a.id) && <button type="button" className="btn btn-secondary" style={{ minHeight: 40, fontSize: '0.875rem' }} onClick={() => { setEditing(a.id); window.scrollTo({ top: 0 }); }}>แก้ไข</button>}
                  <span className={`chip ${a.status === 'standard' ? 'level-good' : 'level-mild'}`}>{a.status === 'standard' ? 'มาตรฐาน' : 'ฉบับทดลอง'}</span>
                  <label className="a-switch">
                    <input type="checkbox" checked={a.enabled} disabled={!isAdmin} onChange={(e) => toggle(a.id, e.target.checked)} />
                    <span>{a.enabled ? 'เปิดใช้' : 'ปิดอยู่'}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Settings() {
  const { staff: user } = useStaff();
  const isAdmin = user.role === 'admin';
  const [rev, setRev] = useState(0);
  const [value, setValue] = useState<number | ''>('');
  const [msg, setMsg] = useState('');
  const s = useAdminData(() => adminApi.settings(), String(rev));
  const current = s.data?.minGroupSize;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (value === '') return;
    setMsg('');
    try {
      await adminApi.setSettings(value);
      setMsg('บันทึกแล้ว');
      setRev((r) => r + 1);
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  return (
    <div className="a-stackv">
      {!isAdmin && <ReadOnlyNote />}
      <section className="a-card">
        <div className="a-card-head"><h2>การปกป้องกลุ่มย่อยขนาดเล็ก</h2></div>
        <p className="small" style={{ marginTop: 0 }}>
          ตัวเลขที่มีค่า 1 ถึง (ค่านี้ − 1) จะแสดงเป็น “&lt;ค่านี้” ทั้งบนแดชบอร์ดและในรายงาน เพื่อไม่ให้ระบุตัวบุคคลจากกลุ่มเล็กได้ ค่าต่ำสุดคือ 5
        </p>
        <form className="a-form" onSubmit={save}>
          <label>ขนาดกลุ่มขั้นต่ำ (ปัจจุบัน {current ?? '…'})
            <input type="number" min={5} max={50} required disabled={!isAdmin} value={value} placeholder={String(current ?? 5)}
              onChange={(e) => setValue(e.target.value === '' ? '' : Number(e.target.value))} />
          </label>
          <button className="btn btn-primary" style={{ minHeight: 46, fontSize: '0.9375rem' }} disabled={!isAdmin}>บันทึก</button>
        </form>
        {msg && <p className="small" role="status" style={{ margin: '10px 0 0' }}>{msg}</p>}
      </section>

      <section className="a-card">
        <div className="a-card-head"><h2>การเก็บข้อมูลเพื่อการวิเคราะห์</h2></div>
        <ul className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
          <li>การเข้าใช้งาน: บันทึกเมื่อลงทะเบียน และเมื่อเปิดแอปห่างจากครั้งก่อนอย่างน้อย 30 นาที เก็บเพียงประเภทอุปกรณ์ ไม่เก็บ IP หรือ User-Agent เต็ม</li>
          <li>การเริ่มทำแบบประเมิน: บันทึกเมื่อเปิดหน้าทำแบบประเมิน ไม่เก็บคำตอบระหว่างทำ (คำตอบระหว่างทำอยู่ในเครื่องผู้ใช้)</li>
          <li>เมื่อผู้ใช้ลบผลหรือลบข้อมูลของตน ข้อมูลของผู้ใช้นั้นถูกลบออกจากสถิติด้วย ตัวเลขย้อนหลังจึงอาจลดลงได้</li>
          <li>เจ้าหน้าที่เข้าสู่ระบบด้วยรหัสผ่านจากตัวแปร ADMIN_PASSWORD (แก้ไขได้) หรือ ANALYST_PASSWORD (ดูอย่างเดียว) ระบบไม่เก็บชื่อหรืออีเมลเจ้าหน้าที่</li>
          <li>การเข้าชมรายครั้งและบันทึกการใช้งานเก็บตามระยะเวลา ANALYTICS_RETENTION_DAYS (ค่าเริ่มต้น 400 วัน) แล้วเหลือเฉพาะยอดรวมรายเดือน</li>
        </ul>
      </section>
    </div>
  );
}
