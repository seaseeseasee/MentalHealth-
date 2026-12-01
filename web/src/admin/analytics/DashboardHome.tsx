import { Link } from 'react-router-dom';
import { fmtPct } from '../../components/charts.tsx';
import { AdminState, Kpi } from '../AdminLayout.tsx';
import { adminApi, thaiDay, useAdminData } from '../adminApi.ts';
import { Note, orDash, shown } from './shared.tsx';

export function DashboardHome() {
  const o = useAdminData(() => adminApi.dashboardOverview(), 'overview');
  const d = o.data;
  return (
    <div className="a-stackv">
      <AdminState error={o.error} loading={o.loading} hasData={!!d} />
      {d && (
        <>
          <section className="a-kpis" aria-label="ผู้ใช้งานและแบบประเมิน">
            <Kpi icon="users" label="ผู้ใช้งานที่ลงทะเบียนทั้งหมด" value={shown(d.users.total, d.minGroupSize)} note="ผู้ใช้ไม่ระบุตัวตน" />
            <Kpi icon="calendar" label="ลงทะเบียนปีนี้" value={shown(d.users.thisYear, d.minGroupSize)} note={`เดือนนี้ ${shown(d.users.thisMonth, d.minGroupSize)}`} />
            <Kpi icon="user" label="ผู้ใช้ที่ทำแบบประเมิน (ไม่ซ้ำ)" value={shown(d.assessments.uniqueUsers, d.minGroupSize)} note="ตั้งแต่เริ่มใช้ระบบ" />
            <Kpi icon="tests" label="ทำแบบประเมินสำเร็จ (ครั้ง)" value={shown(d.assessments.attempts, d.minGroupSize)} note="ตั้งแต่เริ่มใช้ระบบ" />
          </section>
          <section className="a-kpis" aria-label="ผู้เข้าชม 30 วันล่าสุด">
            <Kpi icon="chart" label="ผู้เข้าชม (เบราว์เซอร์ไม่ซ้ำ)" value={orDash(d.visitors.uniqueVisitors)} note="30 วันล่าสุด" />
            <Kpi icon="clock" label="รอบการเข้าชม" value={orDash(d.visitors.visits)} note="30 วันล่าสุด" />
            <Kpi icon="check" label="ลงทะเบียนแล้ว (เบราว์เซอร์)" value={orDash(d.visitors.registeredVisitors)} note={`ยังไม่ลงทะเบียน ${orDash(d.visitors.unregisteredVisitors)}`} />
            <Kpi icon="arrow" label="Conversion Rate" value={d.visitors.conversionRate === null ? '—' : fmtPct(d.visitors.conversionRate)} note={`${thaiDay(d.visitorsRange.from)} – ${thaiDay(d.visitorsRange.to)}`} />
          </section>
          <Note>
            ดูรายละเอียด: <Link to="/admin/analytics/users">ผู้ใช้งาน</Link> · <Link to="/admin/analytics/assessments">แบบประเมิน</Link> · <Link to="/admin/analytics/visitors">ผู้เข้าชม</Link>
            {' '}· ตัวเลขที่เป็นกลุ่มเล็กกว่า {d.minGroupSize} แสดงเป็น “&lt;{d.minGroupSize}”
          </Note>
        </>
      )}
    </div>
  );
}
