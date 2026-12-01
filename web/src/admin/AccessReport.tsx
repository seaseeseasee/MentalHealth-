// Three aggregate reports: access by sex, assessment takers by sex, and visits that did not complete the form.
import { useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { adminApi, thaiDay, useAdminData, type PeriodReport, type YearReport } from './adminApi.ts';
import { AdminState, thaiToday } from './AdminLayout.tsx';

const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const num = (n: number) => n.toLocaleString('th-TH');

function periodName(key: string): string {
  return key.length === 4 ? `ปี ${Number(key) + 543}` : `${MONTHS[Number(key.slice(5)) - 1]} ${Number(key.slice(0, 4)) + 543}`;
}

/** Why a period has no numbers. These are deliberately not shown as 0. */
const missing = (p: PeriodReport) => (p.coverage === 'future' ? 'ยังไม่ถึงช่วงเวลานี้' : 'ไม่มีข้อมูล (ก่อนเริ่มเก็บสถิติ)');
const marks = (p: PeriodReport) => [p.coverage === 'partial' ? 'เก็บไม่ครบทั้งช่วง' : '', p.ongoing ? 'ยังไม่จบช่วง' : ''].filter(Boolean).join(' · ');

function Flag({ period }: { period: PeriodReport }) {
  const text = marks(period);
  return text ? <span className="a-muted small" style={{ display: 'block' }}>{text}</span> : null;
}

function AccessTable({ report }: { report: YearReport }) {
  const row = (p: PeriodReport, total = false) => (
    <tr key={p.key} style={total ? { fontWeight: 600, borderTop: '2px solid var(--line)' } : undefined}>
      <th scope="row" style={{ textAlign: 'left', fontWeight: total ? 600 : 400 }}>
        {total ? `รวมทั้ง${periodName(p.key)}` : periodName(p.key)}
        <Flag period={p} />
      </th>
      {p.access ? (
        <>
          {report.genders.map((g) => <td key={g.id}>{num(p.access!.byGender[g.id])}</td>)}
          <td><b>{num(p.access.total)}</b></td>
        </>
      ) : <td colSpan={report.genders.length + 1} className="a-muted">{missing(p)}</td>}
    </tr>
  );
  return (
    <div className="a-table-wrap">
      <table className="a-table">
        <thead>
          <tr>
            <th scope="col">ช่วงเวลา</th>
            {report.genders.map((g) => <th key={g.id} scope="col">{g.label} (เบราว์เซอร์)</th>)}
            <th scope="col">รวม (เบราว์เซอร์)</th>
          </tr>
        </thead>
        <tbody>
          {report.months.map((m) => row(m))}
          {row(report.total, true)}
        </tbody>
      </table>
    </div>
  );
}

function AssessmentTable({ report, period }: { report: YearReport; period: PeriodReport }) {
  const cell = (n: number | null) => (n === null ? `<${report.minGroupSize}` : num(n));
  if (!period.assessments) return <div className="a-empty">{missing(period)}</div>;
  if (period.assessments.every((a) => a.total === 0)) return <div className="a-empty">ยังไม่มีการส่งแบบประเมินสำเร็จในช่วงนี้</div>;
  return (
    <div className="a-table-wrap">
      <table className="a-table">
        <thead>
          <tr>
            <th scope="col">แบบประเมิน</th>
            {report.genders.map((g) => <th key={g.id} scope="col">{g.label} (เบราว์เซอร์)</th>)}
            <th scope="col">รวม (เบราว์เซอร์)</th>
          </tr>
        </thead>
        <tbody>
          {period.assessments.map((a) => (
            <tr key={a.id}>
              <th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{a.name} ({a.code})</th>
              {report.genders.map((g) => <td key={g.id}>{cell(a.byGender[g.id])}</td>)}
              <td><b>{cell(a.total)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VisitTable({ report }: { report: YearReport }) {
  return (
    <div className="a-table-wrap">
      <table className="a-table">
        <thead><tr><th scope="col">ช่วงเวลา (ตามเวลาเริ่มรอบ)</th><th scope="col">ยังไม่กรอกฟอร์ม (รอบการเข้าชม)</th><th scope="col">ในจำนวนนี้ยังเปิดอยู่ (รอบ)</th></tr></thead>
        <tbody>
          {[...report.months, report.total].map((p) => (
            <tr key={p.key} style={p.key.length === 4 ? { fontWeight: 600, borderTop: '2px solid var(--line)' } : undefined}>
              <th scope="row" style={{ textAlign: 'left', fontWeight: p.key.length === 4 ? 600 : 400 }}>
                {p.key.length === 4 ? `รวมทั้ง${periodName(p.key)}` : periodName(p.key)}
                <Flag period={p} />
              </th>
              {p.visits ? <><td>{num(p.visits.unconverted)}</td><td>{num(p.visits.stillOpen)}</td></> : <td colSpan={2} className="a-muted">{missing(p)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AccessReport() {
  const today = thaiToday();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [periodKey, setPeriodKey] = useState(today.slice(0, 7));
  const r = useAdminData(() => adminApi.report(year), String(year));
  const report = r.data && r.data.year === year ? r.data : null;

  const startDay = r.data ? new Date(Date.parse(r.data.statsStartedAt) + 7 * 3600_000).toISOString().slice(0, 10) : null;
  const firstYear = startDay ? Number(startDay.slice(0, 4)) : thisYear;
  const years = Array.from({ length: Math.max(1, thisYear - firstYear + 2) }, (_, i) => thisYear - i);
  const period = report ? [...report.months, report.total].find((p) => p.key === periodKey) ?? report.total : null;

  function chooseYear(next: number) {
    setYear(next);
    setPeriodKey(periodKey.length === 4 ? String(next) : `${next}${periodKey.slice(4)}`);
  }

  return (
    <div className="a-stackv">
      <section className="a-card">
        <div className="a-form">
          <label>ปี
            <select value={year} onChange={(e) => chooseYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y + 543}</option>)}
            </select>
          </label>
          <label>ช่วงของตารางแบบประเมินและยอดสรุป
            <select value={periodKey} onChange={(e) => setPeriodKey(e.target.value)}>
              <option value={String(year)}>ทั้งปี</option>
              {MONTHS.map((m, i) => <option key={m} value={`${year}-${String(i + 1).padStart(2, '0')}`}>{m}</option>)}
            </select>
          </label>
        </div>
      </section>

      {startDay && (
        <div className="a-note">
          <Icon name="info" size={16} />
          <span>เริ่มเก็บสถิติชุดนี้เมื่อ <b>{thaiDay(startDay)}</b> ช่วงก่อนหน้านั้นแสดงว่า “ไม่มีข้อมูล” ซึ่งต่างจากยอด 0 · เวลาประเทศไทย · ข้อมูลรวม ไม่ระบุตัวบุคคล</span>
        </div>
      )}
      <AdminState error={r.error} loading={r.loading} hasData={!!report} />

      {report && period && (
        <>
          <section className="a-kpis" aria-label={`สรุป ${periodName(period.key)}`}>
            <div className="a-kpi">
              <span className="a-kpi-label">ผู้เข้าใช้งาน · {periodName(period.key)}</span>
              <span className="a-kpi-value">{period.access ? num(period.access.total) : '—'}</span>
              <span className="a-kpi-note">{period.access ? 'หน่วย: เบราว์เซอร์ที่ไม่ซ้ำ' : missing(period)}</span>
            </div>
            <div className="a-kpi">
              <span className="a-kpi-label">เข้าเว็บแต่ยังไม่กรอกฟอร์ม · {periodName(period.key)}</span>
              <span className="a-kpi-value">{period.visits ? num(period.visits.unconverted) : '—'}</span>
              <span className="a-kpi-note">{period.visits ? `หน่วย: รอบการเข้าชม · ยังเปิดอยู่ ${num(period.visits.stillOpen)} รอบ` : missing(period)}</span>
            </div>
          </section>

          <section className="a-card">
            <div className="a-card-head"><h2>1. ผู้เข้าใช้งานรายเดือนและรายปี แยกตามเพศ</h2><span className="a-sub">หน่วย: เบราว์เซอร์</span></div>
            <AccessTable report={report} />
            <p className="a-foot">เบราว์เซอร์หนึ่งนับได้ 1 ครั้งต่อเดือนหรือต่อปี ยอดรายปีนับโดยตรง จึงอาจน้อยกว่าผลบวกของรายเดือน · ใช้เพศจากการเข้าใช้ครั้งล่าสุดในช่วงนั้น</p>
          </section>

          <section className="a-card">
            <div className="a-card-head"><h2>2. ผู้ทำแบบประเมิน แยกตามแบบประเมินและเพศ · {periodName(period.key)}</h2><span className="a-sub">หน่วย: เบราว์เซอร์</span></div>
            <AssessmentTable report={report} period={period} />
            <p className="a-foot">นับเมื่อส่งสำเร็จ ทำแบบเดิมซ้ำนับ 1 ครั้งต่อช่วง · ใช้เพศ ณ การส่งสำเร็จครั้งล่าสุดของแบบประเมินนั้นในช่วง · “&lt;{report.minGroupSize}” คือกลุ่มเล็กที่ซ่อนไว้เพื่อไม่ให้ระบุตัวบุคคล (บางช่องซ่อนเพิ่มเพื่อไม่ให้คำนวณย้อนได้)</p>
          </section>

          <section className="a-card">
            <div className="a-card-head"><h2>3. เข้าเว็บแต่ยังไม่ได้กรอกฟอร์มสำเร็จ</h2><span className="a-sub">หน่วย: รอบการเข้าชม</span></div>
            <VisitTable report={report} />
            <p className="a-foot">หนึ่งรอบสิ้นสุดเมื่อไม่มีการใช้งาน 30 นาที · ยอดรวมรอบที่ยังเปิดอยู่ ซึ่งอาจลดลงหากกรอกฟอร์มในรอบนั้นภายหลัง</p>
          </section>
        </>
      )}
    </div>
  );
}
