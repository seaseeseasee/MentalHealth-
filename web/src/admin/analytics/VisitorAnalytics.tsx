import { ChartCard, Donut, LineChart, SERIES, fmtInt, fmtPct } from '../../components/charts.tsx';
import { AdminState, Kpi } from '../AdminLayout.tsx';
import { adminApi, periodLabel, thaiDay, useAdminData } from '../adminApi.ts';
import { Note, PeriodFields, orDash, usePeriod } from './shared.tsx';

export function VisitorAnalytics() {
  const { period, setPeriod, query, label } = usePeriod();
  const r = useAdminData(() => adminApi.dashboardVisitors(query), JSON.stringify(query));
  const d = r.data;
  const s = d?.summary;
  const startDay = d ? new Date(Date.parse(d.startedAt) + 7 * 3600_000).toISOString().slice(0, 10) : '';

  return (
    <div className="a-stackv">
      <section className="a-card"><div className="a-form"><PeriodFields period={period} setPeriod={setPeriod} /></div></section>
      <AdminState error={r.error} loading={r.loading} hasData={!!d} />
      {d && s && (
        <>
          <Note>
            เริ่มเก็บข้อมูลผู้เข้าชมเมื่อ {thaiDay(startDay)} ช่วงก่อนหน้านั้นแสดง “—” (ไม่มีข้อมูล) ซึ่งต่างจาก 0 ·
            รายการเข้าชมเก็บ {d.retentionDays} วัน หลังจากนั้นเหลือยอดรวมรายเดือน
            {d.archived && ' · ช่วงที่เลือกมีเดือนที่เหลือเฉพาะยอดรวม จึงอาจนับเบราว์เซอร์ไม่ซ้ำข้ามเดือนไม่ได้'}
          </Note>
          <section className="a-kpis">
            <Kpi icon="users" label="Website Visitors (เบราว์เซอร์ไม่ซ้ำ)" value={orDash(s.uniqueVisitors)} note={label} />
            <Kpi icon="clock" label="รอบการเข้าชม (Visits)" value={orDash(s.visits)} note={`รอบที่ลงทะเบียนแล้ว ${orDash(s.registeredVisits)}`} />
            <Kpi icon="check" label="Registered (เบราว์เซอร์)" value={orDash(s.registeredVisitors)} note="มี session ของผู้ใช้" />
            <Kpi icon="user" label="Unregistered (เบราว์เซอร์)" value={orDash(s.unregisteredVisitors)} note="ยังไม่ลงทะเบียน" />
            <Kpi icon="arrow" label="Conversion Rate" value={s.conversionRate === null ? '—' : fmtPct(s.conversionRate)} note="Registered ÷ Visitors" />
          </section>
          <div className="a-grid2">
            <ChartCard title="Registered เทียบ Unregistered" subtitle="เบราว์เซอร์ไม่ซ้ำ">
              {s.uniqueVisitors ? (
                <Donut centerLabel="ผู้เข้าชม" centerValue={fmtInt(s.uniqueVisitors)} segments={[
                  { label: 'ลงทะเบียนแล้ว', value: s.registeredVisitors, pct: s.conversionRate, color: SERIES[0] },
                  { label: 'ยังไม่ลงทะเบียน', value: s.unregisteredVisitors, pct: s.conversionRate === null ? null : 1 - s.conversionRate, color: SERIES[1] }
                ]} />
              ) : <div className="a-empty">ยังไม่มีข้อมูลในช่วงเวลานี้</div>}
            </ChartCard>
            <ChartCard title={d.granularity === 'day' ? 'ผู้เข้าชมรายวัน' : 'ผู้เข้าชมรายเดือน'}>
              <LineChart labels={d.series.map((x) => periodLabel(x.period))} ariaLabel="กราฟเส้นผู้เข้าชมตามช่วงเวลา" series={[
                { name: 'เบราว์เซอร์ไม่ซ้ำ', color: SERIES[0], values: d.series.map((x) => x.uniqueVisitors) },
                { name: 'รอบการเข้าชม', color: SERIES[1], values: d.series.map((x) => x.visits), dashed: true },
                { name: 'ลงทะเบียนแล้ว', color: SERIES[2], values: d.series.map((x) => x.registeredVisitors) }
              ]} />
            </ChartCard>
          </div>
          <section className="a-card">
            <div className="a-card-head"><h2>ตารางตามช่วงเวลา</h2></div>
            <div className="a-table-wrap">
              <table className="a-table">
                <thead><tr><th scope="col">ช่วงเวลา</th><th scope="col">รอบการเข้าชม</th><th scope="col">เบราว์เซอร์ไม่ซ้ำ</th><th scope="col">ลงทะเบียนแล้ว</th><th scope="col">ยังไม่ลงทะเบียน</th></tr></thead>
                <tbody>
                  {d.series.map((x) => (
                    <tr key={x.period}>
                      <th scope="row">{periodLabel(x.period)}</th>
                      <td>{orDash(x.visits)}</td><td>{orDash(x.uniqueVisitors)}</td><td>{orDash(x.registeredVisitors)}</td><td>{orDash(x.unregisteredVisitors)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <Note>
            นับด้วยรหัสสุ่มประจำเบราว์เซอร์ (first-party) ไม่ใช้ IP หรือ fingerprint จึงเป็นจำนวนเบราว์เซอร์ ไม่ใช่จำนวนบุคคล ·
            รอบหนึ่งสิ้นสุดเมื่อไม่มีการใช้งาน 30 นาที การรีเฟรชไม่นับเพิ่ม · ยอดรายวันบวกกันแล้วอาจมากกว่ายอดไม่ซ้ำของทั้งช่วง
          </Note>
        </>
      )}
    </div>
  );
}
