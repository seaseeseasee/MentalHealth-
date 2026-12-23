// Charts shown above the table of each report. They use the same rows as the table and the export,
// and a count hidden by the small-group rule stays hidden (shown as <5, never drawn as zero).
import { ChartCard, HBarList, LineChart, SERIES, StackedRows, fmtInt } from '../components/charts.tsx';
import { LEVEL_FILLS } from '../components/ui.tsx';
import type { Level } from '../../../shared/assessments.ts';
import { adminApi, periodLabel, useAdminData, type RangeQuery, type ReportKind, type ReportPreview } from './adminApi.ts';
import { AdminState } from './AdminLayout.tsx';

const LEVEL_BY_TH: Record<string, Level> = { 'ปกติ/ดี': 'good', 'ควรเฝ้าระวัง': 'mild', 'ควรดูแล': 'moderate', 'เสี่ยงสูง': 'severe' };
const num = (v: string | number | null | undefined) => (typeof v === 'number' ? v : null);
const fmtDur = (s: number) => (s < 90 ? `${Math.round(s)} วินาที` : `${(s / 60).toFixed(1)} นาที`);

function UsageChart({ range }: { range: RangeQuery }) {
  const { data, error, loading } = useAdminData(() => adminApi.users(range), `${range.from}|${range.to}`);
  if (!data) return <AdminState error={error} loading={loading} hasData={false} />;
  const labels = data.series.map((s) => periodLabel(s.period));
  return (
    <ChartCard title="การใช้งานตามช่วงเวลา" subtitle="โปรไฟล์ที่เข้าใช้ การเข้าใช้ ที่ทำแบบประเมิน และโปรไฟล์ใหม่"
      table={{ head: ['ช่วงเวลา', 'โปรไฟล์ที่เข้าใช้', 'การเข้าใช้ (ครั้ง)', 'ที่ทำแบบประเมิน', 'โปรไฟล์ใหม่'],
        rows: data.series.map((s) => [periodLabel(s.period), s.visitors, s.visits, s.assessors, s.newUsers]) }}>
      <LineChart ariaLabel="การใช้งานระบบตามช่วงเวลา" labels={labels} series={[
        { name: 'โปรไฟล์ที่เข้าใช้', color: SERIES[0], values: data.series.map((s) => s.visitors) },
        { name: 'การเข้าใช้ (ครั้ง)', color: SERIES[1], values: data.series.map((s) => s.visits), dashed: true },
        { name: 'ที่ทำแบบประเมิน', color: SERIES[2], values: data.series.map((s) => s.assessors) },
        { name: 'โปรไฟล์ใหม่', color: SERIES[3], values: data.series.map((s) => s.newUsers) }
      ]} />
    </ChartCard>
  );
}

export function ReportCharts({ type, range, data }: { type: ReportKind; range: RangeQuery; data: ReportPreview }) {
  if (type === 'usage') return <UsageChart range={range} />;
  const r = data.rows;
  if (r.length === 0) return null;

  if (type === 'assessments') {
    return (
      <ChartCard title="เริ่มทำและทำสำเร็จ แยกตามแบบประเมิน" subtitle="แท่งอ่อน = เริ่มทำ แท่งเข้ม = ทำสำเร็จ">
        <HBarList mainName="ทำสำเร็จ" backName="เริ่มทำ"
          rows={r.map((x) => ({ label: String(x[0]), value: num(x[4]) ?? 0, back: num(x[3]) ?? 0, note: x[8] === null ? '' : `(${x[8]})` }))} />
      </ChartCard>
    );
  }

  if (type === 'duration') {
    const avg = r.filter((x) => num(x[6]) !== null);
    return (
      <>
        <ChartCard title="เวลาเฉลี่ยที่ใช้ (เวลาที่ผ่านไปตั้งแต่เริ่มจนส่งคำตอบ)" subtitle="แสดงเฉพาะแบบประเมินที่วัดเวลาได้ครบเกณฑ์กลุ่มขั้นต่ำ">
          {avg.length === 0
            ? <div className="a-empty">ยังมีข้อมูลเวลาไม่พอที่จะแสดง (ต้องวัดเวลาได้อย่างน้อยตามเกณฑ์กลุ่มขั้นต่ำ)</div>
            : <HBarList mainName="เวลาเฉลี่ย (นาที)" rows={avg.map((x) => ({ label: String(x[0]), value: Math.round((num(x[6]) as number) / 6) / 10, note: fmtDur(num(x[6]) as number) }))} />}
        </ChartCard>
        <ChartCard title="จำนวนครั้งที่ทำและทำสำเร็จ" subtitle="แท่งอ่อน = จำนวนครั้งที่เริ่มทำ แท่งเข้ม = สำเร็จ">
          <HBarList mainName="สำเร็จ" backName="ทำทั้งหมด" rows={r.map((x) => ({ label: String(x[0]), value: num(x[3]) ?? 0, back: num(x[2]) ?? 0, note: x[4] === null ? '' : `(${x[4]})` }))} />
        </ChartCard>
      </>
    );
  }

  // risk: one 100% bar per assessment, coloured by level group
  const groups = new Map<string, { label: string; segments: { label: string; color: string; pct: number | null; count: number | null }[]; n: number | string }>();
  for (const x of r) {
    const code = String(x[0]);
    const g = groups.get(code) ?? { label: code, segments: [], n: x[7] === null ? '<5' : fmtInt(Number(x[7])) };
    const count = num(x[5]);
    const pctText = typeof x[6] === 'string' ? Number.parseFloat(x[6]) / 100 : null;
    g.segments.push({ label: String(x[2]), color: LEVEL_FILLS[LEVEL_BY_TH[String(x[4])] ?? 'good'], count, pct: count === null ? null : (Number.isFinite(pctText) ? pctText : 0) });
    groups.set(code, g);
  }
  return (
    <ChartCard title="สัดส่วนระดับผลการประเมิน แยกตามแบบประเมิน" subtitle="สีตามกลุ่มระดับ · ตัวเลขน้อยกว่าเกณฑ์กลุ่มขั้นต่ำแสดงเป็น <5">
      <StackedRows rows={[...groups.entries()].map(([k, g]) => ({ key: k, label: g.label, sub: `${g.n} ผล`, n: String(g.n), segments: g.segments }))} />
    </ChartCard>
  );
}
