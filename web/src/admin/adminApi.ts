import { useEffect, useState } from 'react';
import type { Assessment, Level } from '../../../shared/assessments.ts';
import type { Gender } from '../../../shared/profile.ts';
import { request } from '../api.ts';

export interface RangeQuery { from: string; to: string }
/** username is null and system is true when signed in with the shared environment password. */
export interface Staff { role: 'admin' | 'analyst'; username: string | null; system: boolean }

export type StaffRole = 'admin' | 'staff';
export interface StaffUser {
  id: number; username: string; role: StaffRole; active: boolean;
  createdAt: string; updatedAt: string; lastLoginAt: string | null; createdBy: string | null;
}
export interface StaffList {
  items: StaffUser[]; total: number; page: number; limit: number;
  counts: { total: number; active: number; disabled: number; admins: number; staff: number };
}
export interface AuditItem { id: number; action: string; detail: string | null; actor: string | null; createdAt: string }
export interface AuditList { items: AuditItem[]; total: number; page: number; limit: number }
export interface SystemStatus {
  api: { ok: boolean; startedAt: string; uptimeSeconds: number; node: string };
  database: { ok: boolean; latencyMs: number | null; version: string | null };
  staff: { total: number; active: number; disabled: number };
  data: { respondents: number; results: number } | null;
}
export type ReportKind = 'usage' | 'assessments' | 'risk' | 'duration';

/** Elapsed time between opening an assessment and submitting it (not active time). null = hidden or unavailable. */
export interface DurationRow {
  id: string; code: string; name: string; status: 'standard' | 'draft';
  attempts: number; completed: number; completionRate: number | null; measured: number;
  avgSeconds: number | null; minSeconds: number | null; maxSeconds: number | null; unmeasured: number; abnormal: number;
}
export interface DurationOverview { range: RangeQuery; minGroupSize: number; measure: 'elapsed'; note: string; rows: DurationRow[] }
export interface DurationDetail {
  range: RangeQuery; granularity: Granularity; minGroupSize: number; measure: 'elapsed';
  assessment: { id: string; code: string; name: string; status: 'standard' | 'draft' };
  summary: DurationRow;
  histogram: { label: string; from: number; to: number; count: number }[] | null;
  trend: { period: string; attempts: number; completed: number; measured: number; avgSeconds: number | null }[];
}
interface Pick { id: string; code: string; name: string; value: number }
export interface Insights {
  range: RangeQuery; minGroupSize: number;
  mostUsed: Pick | null; highestCompletion: Pick | null; highestIncomplete: Pick | null; longest: Pick | null; shortest: Pick | null;
  durations: { id: string; code: string; name: string; avgSeconds: number | null }[];
}
export interface ReportPreview {
  type: ReportKind; range: RangeQuery; summary: Record<string, string | number | null>;
  total: number; page: number; limit: number; head: string[]; rows: (string | number | null)[][];
}

export type GenderKey = Gender | 'unknown';
type ByGender = Partial<Record<GenderKey, number | null>>;
interface GenderColumn { id: GenderKey; label: string }

export interface UsersReport {
  year: number; availableYears: number[]; genders: GenderColumn[]; minGroupSize: number; total: number | null;
  months: { month: string; future: boolean; byGender: ByGender; total: number | null }[];
  yearTotal: { byGender: ByGender; total: number | null };
  yearly: { year: number; total: number | null }[];
}
export interface AssessmentsReport {
  range: RangeQuery; genders: GenderColumn[]; minGroupSize: number;
  rows: { id: string; code: string; name: string; byGender: ByGender; uniqueUsers: number | null; attempts: number | null }[];
  totals: { uniqueUsers: number | null; attempts: number | null };
}
export interface VisitorFigures {
  visits: number | null; uniqueVisitors: number | null; registeredVisitors: number | null; unregisteredVisitors: number | null;
}
export interface VisitorsReport {
  range: RangeQuery; granularity: 'day' | 'month'; startedAt: string; retentionDays: number; archived: boolean;
  summary: VisitorFigures & { registeredVisits: number | null; conversionRate: number | null };
  series: (VisitorFigures & { period: string })[];
}
export interface DashboardOverview {
  minGroupSize: number;
  users: { total: number | null; thisYear: number | null; thisMonth: number | null };
  assessments: { uniqueUsers: number | null; attempts: number | null };
  visitorsRange: RangeQuery;
  visitors: VisitorsReport['summary'];
}

export type Granularity = 'day' | 'month' | 'year';

export interface Overview {
  range: RangeQuery;
  trackingStartedAt: string | null;
  users: { total: number; newInRange: number; activeInRange: number; assessorsInRange: number };
  visits: { inRange: number; today: number; visitorsToday: number; thisMonth: number; visitorsThisMonth: number };
  assessments: {
    started: number; completed: number; completedOfStarted: number; incomplete: number; inProgress: number;
    completionRate: number | null; enabled: number; total: number; standard: number; draft: number;
  };
}

export interface UserStats {
  range: RangeQuery; granularity: Granularity; trackingStartedAt: string | null;
  totals: { registered: number; newInRange: number; active: number; returning: number; returnRate: number | null };
  series: { period: string; visits: number; visitors: number; assessors: number; newUsers: number }[];
  hours: number[]; peakHour: number | null;
  devices: Record<'mobile' | 'tablet' | 'desktop' | 'unknown', number>;
}

export interface AssessmentRow {
  id: string; code: string; name: string; status: 'standard' | 'draft'; enabled: boolean; items: number; minutes: number;
  started: number; completed: number; completedUsers: number; completedOfStarted: number; incomplete: number; inProgress: number;
  completionRate: number | null;
}
export interface AssessmentStats {
  range: RangeQuery; granularity: Granularity; trackingStartedAt: string | null;
  rows: AssessmentRow[]; trend: { period: string; counts: Record<string, number> }[];
  mostUsed: string | null; leastUsed: string | null;
}

export interface RiskBand { label: string; level: Level; range: string; count: number | null; pct: number | null }
export interface RiskStats {
  range: RangeQuery; granularity: Granularity; minGroupSize: number; rankMin: number;
  total: number | null;
  levels: { level: Level; count: number | null; pct: number | null }[];
  perAssessment: {
    id: string; code: string; name: string; status: 'standard' | 'draft'; direction: string;
    n: number | null; bands: RiskBand[]; careCount: number | null; careRate: number | null;
  }[];
  trend: { period: string; byAssessment: Record<string, { n: number | null; careRate: number | null }> }[];
  ranking: { id: string; code: string; careRate: number; n: number }[];
  crisis: number | null;
}

export interface Activity {
  completed24h: number; started24h: number; newUsers24h: number; visits24h: number; crisis7d: number | null;
  adminEvents: { action: string; detail: string | null; at: string }[];
}

const qs = (r: RangeQuery, extra: Record<string, string | undefined> = {}) => {
  const p = new URLSearchParams({ from: r.from, to: r.to });
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p.toString();
};

export const adminApi = {
  me: () => request<{ staff: Staff }>('GET', '/admin/me'),
  login: (password: string, username?: string) =>
    request<{ staff: Staff }>('POST', '/admin/login', username ? { username, password } : { password }),
  staffUsers: (q: Record<string, string>) => request<StaffList>('GET', `/admin/staff-users?${new URLSearchParams(q)}`),
  createStaff: (body: { username: string; password: string; role: StaffRole }) => request<{ user: StaffUser }>('POST', '/admin/staff-users', body),
  setStaffRole: (id: number, role: StaffRole) => request<{ user: StaffUser }>('PUT', `/admin/staff-users/${id}`, { role }),
  setStaffActive: (id: number, active: boolean) => request<{ user: StaffUser }>('PATCH', `/admin/staff-users/${id}/status`, { active }),
  resetStaffPassword: (id: number, password: string) => request<{ ok: true }>('POST', `/admin/staff-users/${id}/reset-password`, { password }),
  changeMyPassword: (currentPassword: string, newPassword: string) => request<{ ok: true }>('POST', '/admin/me/password', { currentPassword, newPassword }),
  auditLogs: (q: Record<string, string>) => request<AuditList>('GET', `/admin/audit-logs?${new URLSearchParams(q)}`),
  system: () => request<SystemStatus>('GET', '/admin/system'),
  durations: (r: RangeQuery) => request<DurationOverview>('GET', `/admin/assessments/duration?${qs(r)}`),
  duration: (id: string, r: RangeQuery) => request<DurationDetail>('GET', `/admin/assessments/${encodeURIComponent(id)}/duration?${qs(r)}`),
  insights: (r: RangeQuery) => request<Insights>('GET', `/admin/dashboard/assessment-insights?${qs(r)}`),
  reportPreview: (type: ReportKind, r: RangeQuery, assessmentId?: string) =>
    request<ReportPreview>('GET', `/admin/reports/preview?${qs(r, { type, assessmentId, limit: '100' })}`),
  reportUrl: (format: 'csv' | 'xlsx' | 'pdf', type: ReportKind, r: RangeQuery, assessmentId?: string) =>
    `/api/admin/reports/export?${qs(r, { format, type, assessmentId })}`,
  logout: () => request<{ ok: true }>('POST', '/admin/logout', {}),
  dashboardOverview: () => request<DashboardOverview>('GET', '/admin/dashboard/overview'),
  dashboardUsers: (q: Record<string, string>) => request<UsersReport>('GET', `/admin/dashboard/users?${new URLSearchParams(q)}`),
  dashboardAssessments: (q: Record<string, string>) => request<AssessmentsReport>('GET', `/admin/dashboard/assessments?${new URLSearchParams(q)}`),
  dashboardVisitors: (q: Record<string, string>) => request<VisitorsReport>('GET', `/admin/dashboard/visitors?${new URLSearchParams(q)}`),
  overview: (r: RangeQuery) => request<Overview>('GET', `/admin/overview?${qs(r)}`),
  users: (r: RangeQuery, g?: Granularity) => request<UserStats>('GET', `/admin/users?${qs(r, { granularity: g })}`),
  assessments: (r: RangeQuery, g?: Granularity) => request<AssessmentStats>('GET', `/admin/assessments?${qs(r, { granularity: g })}`),
  risk: (r: RangeQuery, g?: Granularity, assessmentId?: string) => request<RiskStats>('GET', `/admin/risk?${qs(r, { granularity: g, assessmentId })}`),
  activity: () => request<Activity>('GET', '/admin/activity'),
  csvUrl: (type: 'usage' | 'assessments' | 'risk', r: RangeQuery) => `/api/admin/reports/${type}.csv?${qs(r)}`,
  printed: (type: string) => request<{ ok: true }>('POST', '/admin/reports/printed', { type }),
  assessmentSettings: () => request<{ assessments: { id: string; code: string; name: string; status: 'standard' | 'draft'; source: string; items: number; minutes: number; enabled: boolean }[] }>('GET', '/admin/assessment-settings'),
  setAssessmentEnabled: (id: string, enabled: boolean) => request<{ ok: true }>('PUT', `/admin/assessment-settings/${id}`, { enabled }),
  customAssessments: () => request<{ items: { assessment: Assessment; results: number }[] }>('GET', '/admin/custom-assessments'),
  createCustomAssessment: (body: unknown) => request<{ assessment: Assessment }>('POST', '/admin/custom-assessments', body),
  updateCustomAssessment: (id: string, body: unknown) => request<{ assessment: Assessment }>('PUT', `/admin/custom-assessments/${encodeURIComponent(id)}`, body),
  settings: () => request<{ minGroupSize: number }>('GET', '/admin/settings'),
  setSettings: (minGroupSize: number) => request<{ ok: true }>('PUT', '/admin/settings', { minGroupSize })
};

/** Loads data whenever `key` changes; keeps the previous data visible while reloading. */
export function useAdminData<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load()
      .then((d) => { if (!cancelled) { setData(d); setError(''); } })
      .catch((e) => { if (!cancelled) setError((e as Error).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, error, loading };
}

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** '2026-11-09' → '9 พ.ย.', '2026-11' → 'พ.ย. 69', '2026' → '2569' */
export function periodLabel(p: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return `${Number(p.slice(8))} ${TH_MONTHS[Number(p.slice(5, 7)) - 1]}`;
  if (/^\d{4}-\d{2}$/.test(p)) return `${TH_MONTHS[Number(p.slice(5, 7)) - 1]} ${String(Number(p.slice(0, 4)) + 543).slice(2)}`;
  return String(Number(p) + 543);
}

/** 105 → '1 นาที 45 วินาที' (elapsed time, shown to the second below an hour). */
export function fmtDuration(s: number | null | undefined): string {
  if (s === null || s === undefined) return '—';
  if (s < 60) return `${s} วินาที`;
  const m = Math.floor(s / 60), sec = s % 60;
  if (m < 60) return sec ? `${m} นาที ${sec} วินาที` : `${m} นาที`;
  return `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
}

/** '2026-11-09' → '9 พ.ย. 2569' */
export function thaiDay(d: string): string {
  return `${Number(d.slice(8))} ${TH_MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(0, 4)) + 543}`;
}
