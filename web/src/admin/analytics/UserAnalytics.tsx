import { useState } from 'react';
import { LineChart, SERIES, SeriesColumns, ChartCard } from '../../components/charts.tsx';
import { AdminState, Kpi } from '../AdminLayout.tsx';
import { adminApi, useAdminData } from '../adminApi.ts';
import {
  GENDER_COLORS, MONTHS, MONTHS_SHORT, Note, Select, genderOptions, monthOptions, shown, thisYear, yearOptions
} from './shared.tsx';

export function UserAnalytics() {
  const [year, setYear] = useState(String(thisYear()));
  const [month, setMonth] = useState('');
  const [gender, setGender] = useState('');
  const query = { year, ...(month ? { month } : {}), ...(gender ? { gender } : {}) };
  const r = useAdminData(() => adminApi.dashboardUsers(query), JSON.stringify(query));
  const d = r.data;

  // Accounts from before gender was asked get a column only when there are any.
  const genders = d ? d.genders.filter((g) => g.id !== 'unknown' || gender === 'unknown' || d.yearTotal.byGender.unknown !== 0) : [];
  const min = d?.minGroupSize ?? 5;
  const labels = d ? d.months.map((m) => MONTHS_SHORT[Number(m.month.slice(5)) - 1]) : [];

  return (
    <div className="a-stackv">
      <section className="a-card">
        <div className="a-form">
          <Select label="ปี" value={year} onChange={setYear} options={yearOptions(d?.availableYears ?? [thisYear()])} />
          <Select label="เดือน" value={month} onChange={setMonth} options={monthOptions} />
          <Select label="เพศ" value={gender} onChange={setGender} options={genderOptions} />
        </div>
      </section>
      <AdminState error={r.error} loading={r.loading} hasData={!!d} />
      {d && (
        <>
          <section className="a-kpis">
            <Kpi icon="users" label="ผู้ใช้งานทั้งหมด" value={shown(d.total, min)} note="ลงทะเบียนสะสม" />
            <Kpi icon="calendar" label={`ลงทะเบียนในปี ${d.year + 543}`} value={shown(d.yearTotal.total, min)} />
            {genders.map((g) => <Kpi key={g.id} icon="user" label={`${g.label} · ปี ${d.year + 543}`} value={shown(d.yearTotal.byGender[g.id], min)} />)}
          </section>

          <div className="a-grid2">
            <ChartCard title="ผู้ลงทะเบียนรายเดือน" subtitle={`ปี ${d.year + 543}`}>
              <SeriesColumns mode="grouped" labels={labels} hiddenText={`<${min}`} ariaLabel="กราฟแท่งผู้ลงทะเบียนรายเดือน"
                series={[{ name: 'ผู้ใช้ใหม่', color: SERIES[0], values: d.months.map((m) => (m.future ? null : m.total)) }]} />
            </ChartCard>
            <ChartCard title="แนวโน้มรายปี" subtitle="ผู้ลงทะเบียนต่อปี">
              <LineChart labels={d.yearly.map((y) => String(y.year + 543))} ariaLabel="กราฟเส้นผู้ลงทะเบียนรายปี"
                series={[{ name: 'ผู้ใช้ใหม่', color: SERIES[0], values: d.yearly.map((y) => y.total) }]} />
            </ChartCard>
          </div>

          <ChartCard title="รายเดือนแยกตามเพศ" subtitle="แท่งซ้อน · กลุ่มเล็กที่ซ่อนไว้จะไม่ถูกวาด">
            <SeriesColumns mode="stacked" labels={labels} hiddenText={`<${min}`} ariaLabel="กราฟแท่งซ้อนผู้ลงทะเบียนรายเดือนแยกตามเพศ"
              series={genders.map((g) => ({ name: g.label, color: GENDER_COLORS[g.id], values: d.months.map((m) => m.byGender[g.id] ?? null) }))} />
          </ChartCard>

          <section className="a-card">
            <div className="a-card-head"><h2>ตารางรายเดือน</h2><span className="a-sub">หน่วย: ผู้ใช้ที่ลงทะเบียน</span></div>
            <div className="a-table-wrap">
              <table className="a-table">
                <thead><tr><th scope="col">เดือน</th>{genders.map((g) => <th key={g.id} scope="col">{g.label}</th>)}<th scope="col">รวม</th></tr></thead>
                <tbody>
                  {d.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{MONTHS[Number(m.month.slice(5)) - 1]}</th>
                      {m.future
                        ? <td colSpan={genders.length + 1} className="a-muted">ยังไม่ถึงช่วงเวลานี้</td>
                        : <>{genders.map((g) => <td key={g.id}>{shown(m.byGender[g.id], min)}</td>)}<td><b>{shown(m.total, min)}</b></td></>}
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 600, borderTop: '2px solid var(--line)' }}>
                    <th scope="row">รวมทั้งปี</th>
                    {genders.map((g) => <td key={g.id}>{shown(d.yearTotal.byGender[g.id], min)}</td>)}
                    <td>{shown(d.yearTotal.total, min)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <Note>
            นับจากวันที่ลงทะเบียน (เวลาไทย) ผู้ใช้หนึ่ง ID นับครั้งเดียว ใช้เพศปัจจุบันของผู้ใช้ ผู้ที่ลบข้อมูลของตนจะไม่ถูกนับ
            เบราว์เซอร์หรืออุปกรณ์ใหม่นับเป็นผู้ใช้ใหม่ · “&lt;{min}” คือกลุ่มเล็กที่ซ่อนไว้
          </Note>
        </>
      )}
    </div>
  );
}
