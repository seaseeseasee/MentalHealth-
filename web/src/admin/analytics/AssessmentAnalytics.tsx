import { useState } from 'react';
import { ASSESSMENTS } from '../../../../shared/assessments.ts';
import { ChartCard, SeriesColumns } from '../../components/charts.tsx';
import { AdminState, Kpi } from '../AdminLayout.tsx';
import { adminApi, useAdminData } from '../adminApi.ts';
import { GENDER_COLORS, Note, PeriodFields, Select, genderOptions, shown, usePeriod } from './shared.tsx';

export function AssessmentAnalytics() {
  const { period, setPeriod, query: range, label } = usePeriod();
  const [assessmentId, setAssessmentId] = useState('');
  const [gender, setGender] = useState('');
  const query = { ...range, ...(assessmentId ? { assessmentId } : {}), ...(gender ? { gender } : {}) };
  const r = useAdminData(() => adminApi.dashboardAssessments(query), JSON.stringify(query));
  const d = r.data;

  const genders = d ? d.genders.filter((g) => g.id !== 'unknown' || gender === 'unknown' || d.rows.some((x) => x.byGender.unknown !== 0)) : [];
  const min = d?.minGroupSize ?? 5;
  const series = d ? genders.map((g) => ({ name: g.label, color: GENDER_COLORS[g.id], values: d.rows.map((x) => x.byGender[g.id] ?? null) })) : [];
  const empty = d && d.rows.every((x) => x.uniqueUsers === 0);

  return (
    <div className="a-stackv">
      <section className="a-card">
        <div className="a-form">
          <PeriodFields period={period} setPeriod={setPeriod} />
          <Select label="แบบประเมิน" value={assessmentId} onChange={setAssessmentId}
            options={[{ value: '', label: 'ทั้ง 9 ชุด' }, ...ASSESSMENTS.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))]} />
          <Select label="เพศ" value={gender} onChange={setGender} options={genderOptions} />
        </div>
      </section>
      <AdminState error={r.error} loading={r.loading} hasData={!!d} />
      {d && (
        <>
          <section className="a-kpis">
            <Kpi icon="users" label="ผู้ใช้ที่ทำแบบประเมิน (ไม่ซ้ำ)" value={shown(d.totals.uniqueUsers, min)} note={label} />
            <Kpi icon="tests" label="จำนวนครั้งที่ทำสำเร็จ" value={shown(d.totals.attempts, min)} note={label} />
          </section>
          {empty ? <div className="a-empty">ยังไม่มีการทำแบบประเมินในช่วงเวลานี้</div> : (
            <div className="a-grid2">
              <ChartCard title="ผู้ใช้แยกตามเพศ (เทียบกัน)" subtitle="Grouped bar · ผู้ใช้ไม่ซ้ำ">
                <SeriesColumns mode="grouped" labels={d.rows.map((x) => x.code)} series={series} hiddenText={`<${min}`} ariaLabel="กราฟแท่งผู้ใช้ต่อแบบประเมินแยกตามเพศ" />
              </ChartCard>
              <ChartCard title="ผู้ใช้แยกตามเพศ (สัดส่วนรวม)" subtitle="Stacked bar · ผู้ใช้ไม่ซ้ำ">
                <SeriesColumns mode="stacked" labels={d.rows.map((x) => x.code)} series={series} hiddenText={`<${min}`} ariaLabel="กราฟแท่งซ้อนผู้ใช้ต่อแบบประเมินแยกตามเพศ" />
              </ChartCard>
            </div>
          )}
          <section className="a-card">
            <div className="a-card-head"><h2>ตารางสรุป · {label}</h2></div>
            <div className="a-table-wrap">
              <table className="a-table">
                <thead>
                  <tr><th scope="col">แบบประเมิน</th>{genders.map((g) => <th key={g.id} scope="col">{g.label}</th>)}<th scope="col">ผู้ใช้ไม่ซ้ำ</th><th scope="col">จำนวนครั้ง</th></tr>
                </thead>
                <tbody>
                  {d.rows.map((x) => (
                    <tr key={x.id}>
                      <th scope="row">{x.name} ({x.code})</th>
                      {genders.map((g) => <td key={g.id}>{shown(x.byGender[g.id], min)}</td>)}
                      <td><b>{shown(x.uniqueUsers, min)}</b></td>
                      <td>{shown(x.attempts, min)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <Note>
            ผู้ใช้ไม่ซ้ำ = นับ 1 ครั้งต่อแบบประเมินในช่วงที่เลือก ใช้เพศ ณ การส่งครั้งล่าสุด · จำนวนครั้ง = การส่งแบบประเมินสำเร็จทุกครั้ง ·
            คนหนึ่งทำได้หลายแบบ ยอด “ผู้ใช้ไม่ซ้ำ” รวมจึงไม่ใช่ผลบวกของแต่ละแถว
          </Note>
        </>
      )}
    </div>
  );
}
