// Elapsed time to finish each assessment: comparison table (sortable) and a detail view per assessment.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChartCard, ColumnChart, HBarList, LineChart, SERIES, fmtInt, fmtPct } from '../components/charts.tsx';
import { adminApi, fmtDuration, periodLabel, useAdminData, type DurationRow } from './adminApi.ts';
import { AdminState, Kpi, useRange } from './AdminLayout.tsx';

type SortKey = 'name' | 'attempts' | 'completed' | 'avgSeconds' | 'minSeconds' | 'maxSeconds' | 'completionRate';
const COLS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'ชื่อแบบประเมิน' }, { key: 'attempts', label: 'จำนวนครั้งที่ทำ' }, { key: 'completed', label: 'จำนวนที่สำเร็จ' },
  { key: 'avgSeconds', label: 'เวลาเฉลี่ย' }, { key: 'minSeconds', label: 'เวลาต่ำสุด' }, { key: 'maxSeconds', label: 'เวลาสูงสุด' }, { key: 'completionRate', label: 'อัตราสำเร็จ' }
];

export function DurationAnalytics() {
  const { range } = useRange();
  const [params, setParams] = useSearchParams();
  const selected = params.get('a');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'attempts', dir: -1 });
  const d = useAdminData(() => adminApi.durations(range), `${range.from}|${range.to}`);

  const rows = useMemo(() => {
    const list = [...(d.data?.rows ?? [])];
    const val = (r: DurationRow) => (sort.key === 'name' ? r.name : r[sort.key]);
    // Hidden or missing values always sort last, whichever way the column is sorted.
    return list.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y as string, 'th') : (x as number) - (y as number)) * sort.dir;
    });
  }, [d.data, sort]);

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('a', id); else next.delete('a');
    setParams(next, { replace: true });
  };
  const min = d.data?.minGroupSize ?? 5;

  if (selected) return <Detail id={selected} onBack={() => open(null)} />;
  return (
    <div className="a-stackv">
      <AdminState error={d.error} loading={d.loading} hasData={!!d.data} />
      {d.data && (
        <>
          <div className="a-note">{d.data.note}</div>
          <section className="a-card">
            <div className="a-card-head"><div><h2>ระยะเวลาการทำแบบประเมิน</h2><div className="a-sub">คลิกหัวคอลัมน์เพื่อเรียงลำดับ · คลิกชื่อแบบประเมินเพื่อดูรายละเอียด · ค่าที่วัดได้น้อยกว่า {min} ครั้งแสดงเป็น “&lt;{min}”</div></div></div>
            <div className="a-table-wrap">
              <table className="a-table">
                <thead><tr>{COLS.map((c) => (
                  <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="a-sort" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
                      {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                    </button>
                  </th>))}</tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const t = (s: number | null) => (s === null ? (r.attempts === 0 ? '—' : `<${min}`) : fmtDuration(s));
                    return (
                      <tr key={r.id}>
                        <th scope="row"><button type="button" className="a-link-btn" onClick={() => open(r.id)}>{r.name} ({r.code})</button></th>
                        <td>{fmtInt(r.attempts)}</td><td>{fmtInt(r.completed)}</td>
                        <td><b>{t(r.avgSeconds)}</b></td><td>{t(r.minSeconds)}</td><td>{t(r.maxSeconds)}</td>
                        <td>{r.completionRate === null ? '—' : fmtPct(r.completionRate)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <ChartCard title="เปรียบเทียบเวลาเฉลี่ย" subtitle="นาที · เฉพาะแบบประเมินที่มีข้อมูลเพียงพอ">
            <HBarList mainName="นาที" rows={rows.filter((r) => r.avgSeconds !== null).map((r) => ({
              label: r.code, value: Math.round((r.avgSeconds! / 60) * 10) / 10, note: fmtDuration(r.avgSeconds)
            }))} />
          </ChartCard>
          <div className="a-note">
            ระยะเวลาสั้นหรือยาวไม่ได้บอกว่าผู้ใช้มีความผิดปกติ ใช้ดูความยากง่ายและความยาวของแบบประเมินเท่านั้น ·
            ไม่นับครั้งที่ไม่สำเร็จ ครั้งที่ไม่มีเวลาเริ่ม ({fmtInt(d.data.rows.reduce((s, r) => s + r.unmeasured, 0))} ครั้ง) และครั้งที่เกิน 2 ชั่วโมง ({fmtInt(d.data.rows.reduce((s, r) => s + r.abnormal, 0))} ครั้ง)
          </div>
        </>
      )}
    </div>
  );
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const { range } = useRange();
  const d = useAdminData(() => adminApi.duration(id, range), `${id}|${range.from}|${range.to}`);
  const x = d.data;
  const min = x?.minGroupSize ?? 5;
  return (
    <div className="a-stackv">
      <div><button type="button" className="a-link-btn" onClick={onBack}>← กลับไปตารางเปรียบเทียบ</button></div>
      <AdminState error={d.error} loading={d.loading} hasData={!!x} />
      {x && (
        <>
          <h2 style={{ fontSize: '1.25rem' }}>{x.assessment.name} ({x.assessment.code})</h2>
          <section className="a-kpis">
            <Kpi icon="clock" label="เวลาเฉลี่ย (Elapsed)" value={x.summary.avgSeconds === null ? `<${min}` : fmtDuration(x.summary.avgSeconds)} note={`วัดได้ ${fmtInt(x.summary.measured)} ครั้ง`} />
            <Kpi icon="arrow" label="ต่ำสุด – สูงสุด" value={x.summary.minSeconds === null ? `<${min}` : `${fmtDuration(x.summary.minSeconds)} – ${fmtDuration(x.summary.maxSeconds)}`} />
            <Kpi icon="tests" label="จำนวนครั้งที่ทำ" value={fmtInt(x.summary.attempts)} note={`สำเร็จ ${fmtInt(x.summary.completed)} · ไม่สำเร็จ/ยังไม่เสร็จ ${fmtInt(x.summary.attempts - x.summary.completed)}`} />
            <Kpi icon="check" label="อัตราสำเร็จ" value={x.summary.completionRate === null ? '—' : fmtPct(x.summary.completionRate)} tone="#2E9E62" />
          </section>
          <div className="a-grid2">
            <ChartCard title="การกระจายของระยะเวลา" subtitle="จำนวนครั้งในแต่ละช่วงเวลา">
              {x.histogram ? <ColumnChart labels={x.histogram.map((b) => b.label)} values={x.histogram.map((b) => b.count)} ariaLabel="กราฟแท่งการกระจายของระยะเวลาการทำแบบประเมิน" />
                : <div className="a-empty">มีข้อมูลน้อยกว่า {min} ครั้ง จึงไม่แสดงการกระจาย</div>}
            </ChartCard>
            <ChartCard title="แนวโน้มเวลาเฉลี่ย" subtitle={`นาที · ราย${x.granularity === 'day' ? 'วัน' : x.granularity === 'month' ? 'เดือน' : 'ปี'}`}
              table={{ head: ['ช่วงเวลา', 'ทำ (ครั้ง)', 'สำเร็จ', 'เวลาเฉลี่ย'], rows: x.trend.map((t) => [periodLabel(t.period), t.attempts, t.completed, t.avgSeconds === null ? '—' : fmtDuration(t.avgSeconds)]) }}>
              <LineChart labels={x.trend.map((t) => periodLabel(t.period))} format={(n) => `${n.toFixed(1)}`} ariaLabel="กราฟเส้นแนวโน้มเวลาเฉลี่ยในการทำแบบประเมิน"
                series={[{ name: 'เวลาเฉลี่ย (นาที)', color: SERIES[0], values: x.trend.map((t) => (t.avgSeconds === null ? null : Math.round((t.avgSeconds / 60) * 10) / 10)) }]}
                emptyText={`ช่วงเวลาที่วัดได้น้อยกว่า ${min} ครั้งไม่แสดง`} />
            </ChartCard>
          </div>
          <div className="a-note">ไม่นับ {fmtInt(x.summary.unmeasured)} ครั้งที่ไม่มีเวลาเริ่มบันทึกไว้ และ {fmtInt(x.summary.abnormal)} ครั้งที่ใช้เวลาเกิน 2 ชั่วโมง (เช่น เปิดทิ้งไว้แล้วกลับมาทำต่อ)</div>
        </>
      )}
    </div>
  );
}
