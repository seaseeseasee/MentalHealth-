// Filters and formatting shared by the four analytics pages.
import { GENDERS } from '../../../../shared/profile.ts';
import { Icon } from '../../components/Icon.tsx';
import { SERIES, fmtInt } from '../../components/charts.tsx';
import { thaiToday, useRange } from '../AdminLayout.tsx';
import { type GenderKey } from '../adminApi.ts';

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

export interface Period { mode: 'range' }

/** The date filter is the one in the page header, so every tab shows the same period. */
export function usePeriod() {
  const { range, label } = useRange();
  return { period: { mode: 'range' } as Period, setPeriod: (_p: Period) => undefined, query: { from: range.from, to: range.to } as Record<string, string>, label };
}

/** Kept so existing pages compile: the period is chosen once, in the page header. */
export function PeriodFields(_props: { period: Period; setPeriod: (p: Period) => void }) {
  return null;
}

export function Note({ children }: { children: React.ReactNode }) {
  return <div className="a-note"><Icon name="info" size={16} /><span>{children}</span></div>;
}
