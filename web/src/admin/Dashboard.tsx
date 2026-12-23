// The single place for system figures: summary cards, assessment insights and one tab per kind of analysis.
// Every tab follows the date filter in the page header.
import { Link } from 'react-router-dom';
import { HBarList, fmtInt, fmtPct } from '../components/charts.tsx';
import { adminApi, fmtDuration, useAdminData } from './adminApi.ts';
import { AdminState, Kpi, useRange } from './AdminLayout.tsx';
import { TabBar, useTab, type TabDef } from './Tabs.tsx';
import { Overview } from './Overview.tsx';
import { UserAnalytics } from './analytics/UserAnalytics.tsx';
import { VisitorAnalytics } from './analytics/VisitorAnalytics.tsx';
import { AssessmentAnalytics } from './analytics/AssessmentAnalytics.tsx';
import { UserStats } from './UserStats.tsx';
import { AssessmentStats } from './AssessmentStats.tsx';
import { RiskAnalytics } from './RiskAnalytics.tsx';

const TABS: TabDef[] = [
  { id: 'overview', label: 'ภาพรวม' },
  { id: 'users', label: 'ผู้ใช้งาน' },
  { id: 'visitors', label: 'ผู้เข้าชม' },
  { id: 'assessments', label: 'แบบประเมิน' },
  { id: 'usage', label: 'สถิติการใช้งาน' },
  { id: 'completion', label: 'อัตราการทำสำเร็จ' },
  { id: 'risk', label: 'ความเสี่ยง' },
  { id: 'performance', label: 'การดำเนินงาน' }
];

function Insight({ title, pick, unit, tone }: { title: string; pick: { code: string; name: string; value: number } | null; unit: (v: number) => string; tone?: string }) {
  return (
    <div className="a-insight" style={tone ? { borderLeftColor: tone } : undefined}>
      <span>{title}</span>
      {pick ? <><b>{pick.code}</b><small>{pick.name} · {unit(pick.value)}</small></> : <><b>—</b><small>ยังไม่มีข้อมูลพอ</small></>}
    </div>
  );
}

function Summary() {
  const { range } = useRange();
  const key = `${range.from}|${range.to}`;
  const o = useAdminData(() => adminApi.overview(range), key);
  const v = useAdminData(() => adminApi.dashboardVisitors({ from: range.from, to: range.to }), key);
  const i = useAdminData(() => adminApi.insights(range), key);
  const ov = o.data;
  const notDone = ov ? ov.assessments.incomplete + ov.assessments.inProgress : 0;
  return (
    <div className="a-stackv">
      <AdminState error={o.error || i.error} loading={o.loading} hasData={!!ov} />
      {ov && (
        <section className="a-kpis" aria-label="สรุปตัวเลขสำคัญ">
          <Kpi icon="users" label="ผู้ใช้งานทั้งหมด" value={fmtInt(ov.users.total)} note={`ใหม่ในช่วงนี้ ${fmtInt(ov.users.newInRange)}`} />
          <Kpi icon="user" label="ผู้ใช้งานที่ใช้งานจริง" value={fmtInt(ov.users.activeInRange)} note={`ทำแบบประเมิน ${fmtInt(ov.users.assessorsInRange)} คน`} />
          <Kpi icon="chart" label="ผู้เข้าชมเว็บไซต์" value={v.data?.summary.uniqueVisitors == null ? '—' : fmtInt(v.data.summary.uniqueVisitors)} note="เบราว์เซอร์ไม่ซ้ำ" />
          <Kpi icon="tests" label="ทำแบบประเมินทั้งหมด (เริ่มทำ)" value={fmtInt(ov.assessments.started)} note="ในช่วงนี้" tone="#5C9BF0" />
          <Kpi icon="check" label="ทำแบบประเมินสำเร็จ" value={fmtInt(ov.assessments.completed)} note={ov.assessments.completionRate === null ? undefined : `อัตราสำเร็จ ${fmtPct(ov.assessments.completionRate)}`} tone="#2E9E62" />
          <Kpi icon="pause" label="ไม่สำเร็จ / ยังไม่เสร็จ" value={fmtInt(notDone)} note={`ทิ้งไว้เกิน 24 ชม. ${fmtInt(ov.assessments.incomplete)} · กำลังทำ ${fmtInt(ov.assessments.inProgress)}`} tone="#DD5F26" />
        </section>
      )}
      {i.data && (
        <section className="a-card" aria-labelledby="ins-h">
          <div className="a-card-head"><div style={{ marginRight: 'auto' }}><h2 id="ins-h">ข้อสังเกตจากการใช้งานแบบประเมิน</h2>
            <div className="a-sub">แบบประเมินที่ทำน้อยกว่า {i.data.minGroupSize} ครั้งในช่วงนี้ไม่นำมาจัดอันดับ · ระยะเวลาเป็นเวลาที่ผ่านไปจนส่งคำตอบ (Elapsed)</div></div>
            <Link className="a-link-btn" to="/admin/assessments?tab=duration">ดูระยะเวลาทั้งหมด</Link></div>
          <div className="a-insights">
            <Insight title="มีผู้ใช้มากที่สุด" pick={i.data.mostUsed} unit={(x) => `${fmtInt(x)} ครั้ง`} tone="#2a78d6" />
            <Insight title="อัตราสำเร็จสูงที่สุด" pick={i.data.highestCompletion} unit={fmtPct} tone="#2E9E62" />
            <Insight title="อัตราไม่สำเร็จสูง" pick={i.data.highestIncomplete} unit={fmtPct} tone="#DD5F26" />
            <Insight title="ใช้เวลาเฉลี่ยมากที่สุด" pick={i.data.longest} unit={fmtDuration} />
            <Insight title="ใช้เวลาเฉลี่ยน้อยที่สุด" pick={i.data.shortest} unit={fmtDuration} />
          </div>
          {i.data.durations.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h3 className="a-h3">เปรียบเทียบเวลาเฉลี่ยของแต่ละแบบประเมิน (นาที)</h3>
              <HBarList mainName="นาที" rows={[...i.data.durations].sort((a, b) => (b.avgSeconds ?? 0) - (a.avgSeconds ?? 0))
                .map((d) => ({ label: d.code, value: Math.round(((d.avgSeconds ?? 0) / 60) * 10) / 10, note: fmtDuration(d.avgSeconds) }))} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export function Dashboard() {
  const [tab, setTab] = useTab(TABS);
  return (
    <div className="a-stackv">
      <TabBar tabs={TABS} active={tab} onChange={setTab} label="มุมมองข้อมูล" />
      {tab === 'overview' && <Summary />}
      {tab === 'users' && <UserAnalytics />}
      {tab === 'visitors' && <VisitorAnalytics />}
      {tab === 'assessments' && <AssessmentAnalytics />}
      {tab === 'usage' && <UserStats />}
      {tab === 'completion' && <AssessmentStats />}
      {tab === 'risk' && <RiskAnalytics />}
      {tab === 'performance' && <Overview />}
    </div>
  );
}
