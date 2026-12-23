// People: staff accounts (admin only) and a note on respondents, who have no accounts by design.
import { Link } from 'react-router-dom';
import { fmtInt } from '../components/charts.tsx';
import { adminApi, useAdminData } from './adminApi.ts';
import { AdminState, Kpi, useRange } from './AdminLayout.tsx';
import { StaffUsers } from './StaffUsers.tsx';
import { TabBar, useTab, type TabDef } from './Tabs.tsx';
import { useStaff } from './staff.tsx';

function Respondents() {
  const { range } = useRange();
  const o = useAdminData(() => adminApi.overview(range), `${range.from}|${range.to}`);
  return (
    <div className="a-stackv">
      <div className="a-note">ผู้ใช้ทั่วไปทำแบบประเมินโดยไม่ระบุตัวตน ไม่มีชื่อผู้ใช้ อีเมล หรือรหัสผ่านที่ผู้ดูแลจัดการได้ จึงไม่มีการเพิ่ม แก้ไข หรือระงับรายบุคคล แสดงได้เฉพาะสถิติรวม</div>
      <AdminState error={o.error} loading={o.loading} hasData={!!o.data} />
      {o.data && (
        <section className="a-kpis">
          <Kpi icon="users" label="โปรไฟล์ผู้ใช้ทั้งหมด" value={fmtInt(o.data.users.total)} note="ไม่ระบุตัวตน" />
          <Kpi icon="user" label="ใช้งานในช่วงนี้" value={fmtInt(o.data.users.activeInRange)} />
          <Kpi icon="calendar" label="ใหม่ในช่วงนี้" value={fmtInt(o.data.users.newInRange)} />
        </section>
      )}
      <p className="a-foot">วิเคราะห์ผู้ใช้เชิงลึกได้ที่ <Link to="/admin?tab=users">ภาพรวม › ผู้ใช้งาน</Link></p>
    </div>
  );
}

export function UserManagement() {
  const { staff } = useStaff();
  const tabs: TabDef[] = staff.role === 'admin'
    ? [{ id: 'staff', label: 'เจ้าหน้าที่และสิทธิ์' }, { id: 'respondents', label: 'ผู้ใช้งานทั่วไป' }]
    : [{ id: 'respondents', label: 'ผู้ใช้งานทั่วไป' }];
  const [tab, setTab] = useTab(tabs);
  return (
    <div className="a-stackv">
      <TabBar tabs={tabs} active={tab} onChange={setTab} label="จัดการผู้ใช้งาน" />
      {tab === 'staff' && <StaffUsers />}
      {tab === 'respondents' && <Respondents />}
    </div>
  );
}
