// API and database health, plus account counts (administrators only).
import { useState } from 'react';
import { adminApi, useAdminData } from './adminApi.ts';
import { AdminState, Kpi } from './AdminLayout.tsx';

function uptime(s: number): string {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} วัน ${h} ชม.` : h ? `${h} ชม. ${m} นาที` : `${m} นาที`;
}

export function SystemStatus() {
  const [n, setN] = useState(0);
  const { data, error, loading } = useAdminData(() => adminApi.system(), String(n));
  return (
    <div className="a-stackv">
      <AdminState error={error} loading={loading} hasData={!!data} />
      {data && (
        <>
          <div className="a-kpis">
            <Kpi label="เซิร์ฟเวอร์ API" icon="settings" value={data.api.ok ? 'ปกติ' : 'ผิดปกติ'} note={`ทำงานมาแล้ว ${uptime(data.api.uptimeSeconds)} · Node ${data.api.node}`} />
            <Kpi label="ฐานข้อมูล" icon="shield" value={data.database.ok ? 'เชื่อมต่อได้' : 'เชื่อมต่อไม่ได้'}
              note={data.database.ok ? `ตอบสนอง ${data.database.latencyMs} ms · ${data.database.version}` : 'ตรวจสอบบริการฐานข้อมูล'} />
            <Kpi label="บัญชีเจ้าหน้าที่" icon="users" value={`${data.staff.active} / ${data.staff.total}`} note={`ใช้งานอยู่ / ทั้งหมด · ถูกระงับ ${data.staff.disabled}`} />
            {data.data && <Kpi label="ข้อมูลในระบบ" icon="chart" value={data.data.results.toLocaleString('th-TH')} note={`ผลประเมิน · ผู้ใช้ ${data.data.respondents.toLocaleString('th-TH')} โปรไฟล์ (ไม่ระบุตัวตน)`} />}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setN(n + 1)}>ตรวจสอบอีกครั้ง</button>
            <span className="muted small" style={{ alignSelf: 'center' }}>เริ่มทำงานเมื่อ {new Date(data.api.startedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
          <p className="a-foot">หน้านี้ไม่แสดงค่าการเชื่อมต่อฐานข้อมูลหรือรหัสผ่านใดๆ</p>
        </>
      )}
    </div>
  );
}
