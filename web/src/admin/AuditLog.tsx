// Who did what and when (administrators only). Never contains passwords.
import { useEffect, useState } from 'react';
import { adminApi, useAdminData } from './adminApi.ts';
import { AdminState } from './AdminLayout.tsx';

const ACTIONS: Record<string, string> = {
  staff_create: 'เพิ่มบัญชีเจ้าหน้าที่', staff_disable: 'ระงับบัญชี', staff_enable: 'เปิดใช้งานบัญชี', staff_role: 'เปลี่ยนบทบาท',
  staff_reset_password: 'รีเซ็ตรหัสผ่าน', staff_change_password: 'เปลี่ยนรหัสผ่านตัวเอง',
  export_csv: 'ส่งออก CSV', export_xlsx: 'ส่งออก Excel', export_pdf: 'ส่งออก PDF', print_report: 'พิมพ์รายงาน',
  assessment_create: 'สร้างแบบประเมิน', assessment_update: 'แก้ไขแบบประเมิน', enable_assessment: 'เปิดแบบประเมิน', disable_assessment: 'ปิดแบบประเมิน', set_min_group_size: 'ตั้งค่าขนาดกลุ่มขั้นต่ำ'
};

export function AuditLog() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [action]);
  const { data, error, loading } = useAdminData(
    () => adminApi.auditLogs({ ...(action ? { action } : {}), page: String(page), limit: '25' }), `${action}|${page}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <section className="a-card">
      <div className="a-card-head">
        <div style={{ marginRight: 'auto' }}><h2>ประวัติการใช้งานของเจ้าหน้าที่</h2>
          <div className="a-sub">บันทึกการจัดการบัญชี การส่งออกรายงาน และการตั้งค่า · “system” คือการเข้าด้วยรหัสผ่านร่วมของระบบ</div></div>
        <label className="field" style={{ minWidth: 200 }}>ประเภทการกระทำ
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">ทั้งหมด</option>
            {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      <AdminState error={error} loading={loading} hasData={!!data} />
      {data && data.items.length === 0 && <div className="a-empty">ยังไม่มีรายการ</div>}
      {data && data.items.length > 0 && (
        <div className="a-table-wrap">
          <table className="a-table">
            <thead><tr><th scope="col">เวลา</th><th scope="col">ผู้ทำรายการ</th><th scope="col">การกระทำ</th><th scope="col">รายละเอียด</th></tr></thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.id}>
                  <td>{new Date(i.createdAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'medium' })}</td>
                  <td>{i.actor ?? '—'}</td>
                  <td>{ACTIONS[i.action] ?? i.action}</td>
                  <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{i.detail ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > data.limit && (
        <div className="a-pager">
          <button type="button" className="btn btn-secondary a-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>ก่อนหน้า</button>
          <span>หน้า {page} / {pages} · {data.total} รายการ</span>
          <button type="button" className="btn btn-secondary a-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>ถัดไป</button>
        </div>
      )}
    </section>
  );
}
