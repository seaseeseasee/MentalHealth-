// Filters and formatting shared by the four analytics pages.
import { useState } from 'react';
import { GENDERS } from '../../../../shared/profile.ts';
import { Icon } from '../../components/Icon.tsx';
import { SERIES, fmtInt } from '../../components/charts.tsx';
import { thaiToday } from '../AdminLayout.tsx';
import { thaiDay, type GenderKey } from '../adminApi.ts';

export const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const GENDER_COLORS: Record<GenderKey, string> = {
  male: SERIES[0], female: SERIES[1], other: SERIES[2], prefer_not_to_say: SERIES[3], unknown: '#9AACC6'
};

/** A figure that may be hidden (small group) or absent. */
export const shown = (n: number | null | undefined, min: number) => (n === null || n === undefined ? `<${min}` : fmtInt(n));
export const orDash = (n: number | null | undefined) => (n === null || n === undefined ? '—' : fmtInt(n));

export const thisYear = () => Number(thaiToday().slice(0, 4));

export function Select({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[];
}) {
  return (
    <label>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export const yearOptions = (years: number[]) => years.map((y) => ({ value: String(y), label: String(y + 543) }));
export const monthOptions = [{ value: '', label: 'ทุกเดือน' }, ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))];
export const genderOptions = [{ value: '', label: 'ทุกเพศ' }, ...GENDERS.map((g) => ({ value: g.id as string, label: g.label })),
  { value: 'unknown', label: 'ไม่มีข้อมูล (บัญชีเดิม)' }];

export interface Period { mode: 'year' | 'range'; year: string; month: string; from: string; to: string }

/** Year/month selectors, or a custom date range. Returns the API query and a readable label. */
export function usePeriod() {
  const today = thaiToday();
  const [p, setP] = useState<Period>({ mode: 'year', year: today.slice(0, 4), month: '', from: today.slice(0, 8) + '01', to: today });
  const query: Record<string, string> = p.mode === 'year'
    ? { year: p.year, ...(p.month ? { month: p.month } : {}) }
    : { from: p.from, to: p.to };
  const label = p.mode === 'year'
    ? `${p.month ? MONTHS[Number(p.month) - 1] + ' ' : 'ปี '}${Number(p.year) + 543}`
    : `${thaiDay(p.from)} – ${thaiDay(p.to)}`;
  return { period: p, setPeriod: setP, query, label };
}

export function PeriodFields({ period, setPeriod }: { period: Period; setPeriod: (p: Period) => void }) {
  const years = Array.from({ length: 5 }, (_, i) => thisYear() - i);
  return (
    <>
      <Select label="ช่วงเวลาแบบ" value={period.mode} onChange={(mode) => setPeriod({ ...period, mode: mode as Period['mode'] })}
        options={[{ value: 'year', label: 'ปี / เดือน' }, { value: 'range', label: 'ช่วงวันที่' }]} />
      {period.mode === 'year' ? (
        <>
          <Select label="ปี" value={period.year} onChange={(year) => setPeriod({ ...period, year })} options={yearOptions(years)} />
          <Select label="เดือน" value={period.month} onChange={(month) => setPeriod({ ...period, month })} options={monthOptions} />
        </>
      ) : (
        <>
          <label>ตั้งแต่<input type="date" value={period.from} max={period.to} onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })} /></label>
          <label>ถึง<input type="date" value={period.to} min={period.from} onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })} /></label>
        </>
      )}
    </>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return <div className="a-note"><Icon name="info" size={16} /><span>{children}</span></div>;
}
