import '../dashboard/dashboard.css';
import { useState } from 'react';
import { DataTable } from '../components/charts.tsx';
import { Icon } from '../components/Icon.tsx';
import { useToast } from '../components/toast.tsx';
import { ASSESSMENTS } from '../../../shared/assessments.ts';
import { adminApi, useAdminData, type ReportKind } from './adminApi.ts';
import { AdminState, useRange } from './AdminLayout.tsx';
import { ReportCharts } from './ReportCharts.tsx';

const REPORTS: { id: ReportKind; title: string; desc: string }[] = [
  { id: 'usage', title: 'รายงานการใช้งานระบบ', desc: 'การเข้าใช้ โปรไฟล์ที่เข้าใช้ ที่ทำแบบประเมิน และโปรไฟล์ใหม่ ต่อช่วงเวลา' },
  { id: 'assessments', title: 'รายงานสถิติแบบประเมิน', desc: 'เริ่มทำ ทำสำเร็จ ผู้ทำซ้ำ และอัตราสำเร็จ แยกตามแบบประเมิน' },
  { id: 'duration', title: 'รายงานระยะเวลาการทำแบบประเมิน', desc: 'จำนวนครั้ง อัตราสำเร็จ และเวลาเฉลี่ย ต่ำสุด สูงสุด (เวลาที่ผ่านไป ไม่ใช่เวลาใช้งานจริง)' },
  { id: 'risk', title: 'รายงานภาพรวมระดับผลการประเมิน', desc: 'จำนวนและร้อยละในแต่ละระดับตามเกณฑ์ของแบบประเมิน (ข้อมูลคัดกรอง)' }
];

export function Reports() {
  const { range, label } = useRange();
  const toast = useToast();
  const [type, setType] = useState<ReportKind>('usage');
  const [assessmentId, setAssessmentId] = useState('');
  const key = `${type}|${assessmentId}|${range.from}|${range.to}`;
  const { data, error, loading } = useAdminData(() => adminApi.reportPreview(type, range, assessmentId || undefined), key);

  const report = REPORTS.find((r) => r.id === type)!;
  const created = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'long', timeStyle: 'short' });
  const filterable = type !== 'usage';

  function print() {
    adminApi.printed(type).catch(() => undefined);
    window.print();
  }

  /** Downloads through fetch so a refusal (expired session, bad range) shows a message instead of a blank page. */
  async function download(format: 'csv' | 'xlsx' | 'pdf') {
    try {
      const res = await fetch(adminApi.reportUrl(format, type, range, filterable ? assessmentId || undefined : undefined), { credentials: 'same-origin' });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'ส่งออกไม่สำเร็จ');
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `report.${format}`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(`ส่งออกไฟล์ ${format.toUpperCase()} แล้ว`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="a-stackv">
      <div className="a-report-picker no-print" role="tablist" aria-label="เลือกรายงาน">
        {REPORTS.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={type === r.id} onClick={() => setType(r.id)}>
            <Icon name="file" size={20} />
            <span><b>{r.title}</b><span>{r.desc}</span></span>
          </button>
        ))}
      </div>

      <section className="a-card a-report">
        <div className="a-report-head">
          <div>
            <div className="a-muted small print-only">MindEase · ระบบประเมินสุขภาพจิตเบื้องต้น</div>
            <h2 style={{ fontSize: '1.375rem' }}>{report.title}</h2>
            <div className="a-sub">วันที่จัดทำ: {created} · ช่วงเวลาที่วิเคราะห์: {label}</div>
          </div>
          <div className="row no-print" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" style={{ minHeight: 44, fontSize: '0.9375rem' }} onClick={() => download('xlsx')}>
              <Icon name="download" size={18} />Excel (.xlsx)
            </button>
            <button type="button" className="btn btn-secondary" style={{ minHeight: 44, fontSize: '0.9375rem' }} onClick={() => download('pdf')}>
              <Icon name="download" size={18} />PDF
            </button>
            <button type="button" className="btn btn-secondary" style={{ minHeight: 44, fontSize: '0.9375rem' }} onClick={() => download('csv')}>
              <Icon name="download" size={18} />CSV
            </button>
            <button type="button" className="btn btn-primary" style={{ minHeight: 44, fontSize: '0.9375rem' }} onClick={print}>
              <Icon name="printer" size={18} />พิมพ์
            </button>
          </div>
        </div>

        {filterable && (
          <div className="a-filter-row no-print">
            <label className="field">แบบประเมิน
              <select value={assessmentId} onChange={(e) => setAssessmentId(e.target.value)}>
                <option value="">ทุกแบบประเมิน</option>
                {ASSESSMENTS.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
            </label>
          </div>
        )}

        <AdminState error={error} loading={loading} hasData={!!data} />
        {data && (
          <>
            <div className="exec-summary">
              {Object.entries(data.summary).map(([k, v]) => <div key={k}><span>{k}</span><b>{v === null ? '<5' : String(v)}</b></div>)}
            </div>
            <ReportCharts type={type} range={range} data={data} />
            {data.rows.length === 0
              ? <div className="a-empty">ไม่มีข้อมูลในช่วงเวลาที่เลือก</div>
              : <DataTable data={{ head: data.head, rows: data.rows.map((r) => r.map((c) => (c === null ? '<5' : c))) }} />}
            {data.total > data.rows.length && <p className="a-foot">แสดง {data.rows.length} จาก {data.total} แถวในตัวอย่าง · ไฟล์ที่ส่งออกมีครบทุกแถว</p>}
          </>
        )}
        <p className="a-foot">
          ข้อมูลรวม ไม่ระบุตัวบุคคล · ผลการประเมินเป็นการคัดกรองเบื้องต้น ไม่ใช่การวินิจฉัย · เวลาประเทศไทย ·
          การส่งออกและการพิมพ์ทุกครั้งถูกบันทึกในประวัติการใช้งาน
        </p>
      </section>
    </div>
  );
}
