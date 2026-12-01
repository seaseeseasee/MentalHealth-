import { useEffect } from 'react';
import type { Level, Sex, DomainScore } from '../../shared/assessments.ts';
import type { AgeRange, Gender } from '../../shared/profile.ts';
import type { AvatarConfig } from './components/Avatar.tsx';

export interface Profile {
  id: number;
  ageRange: AgeRange;
  gender: Gender;
  /** Used to pick scoring bands (AUDIT-C); empty when the visitor chose not to say. */
  sex: Sex | null;
  avatar: AvatarConfig;
  notifyMood: boolean;
  consentAt: string;
  createdAt: string;
}

export interface Result {
  id: number;
  assessmentId: string;
  answers: number[];
  sex: Sex | null;
  score: number;
  max: number;
  level: Level;
  bandLabel: string;
  crisis: boolean;
  domains: DomainScore[];
  createdAt: string;
}

export interface Stats {
  totalResults: number;
  streak: number;
  todayMood: number | null;
  latest: Result | null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'เกิดข้อผิดพลาด กรุณาลองใหม่');
  return data as T;
}

// Several effects can ask for the session at once; share the request so one page load is counted once.
let pendingSession: Promise<{ profile: Profile | null }> | null = null;

export const api = {
  session: () => {
    pendingSession ??= request<{ profile: Profile | null }>('GET', '/session').finally(() => { pendingSession = null; });
    return pendingSession;
  },
  startProfile: (body: { ageRange: AgeRange; gender: Gender }) => request<{ profile: Profile }>('POST', '/profile', body),
  updateProfile: (body: { ageRange: AgeRange; gender: Gender }) => request<{ profile: Profile }>('PUT', '/profile', body),
  updatePreferences: (body: Partial<{ avatar: AvatarConfig; notifyMood: boolean }>) =>
    request<{ profile: Profile }>('PUT', '/preferences', body),
  endSession: () => request<{ ok: true }>('DELETE', '/session'),
  deleteData: () => request<{ ok: true }>('DELETE', '/me'),
  submitResult: (body: { assessmentId: string; answers: number[]; sex?: Sex | null; attemptId?: number }) =>
    request<{ result: Result }>('POST', '/results', body),
  results: (assessmentId?: string) =>
    request<{ results: Result[] }>('GET', `/results${assessmentId ? `?assessmentId=${encodeURIComponent(assessmentId)}` : ''}`),
  result: (id: string | number) => request<{ result: Result }>('GET', `/results/${id}`),
  setMood: (mood: number) => request<{ day: string; mood: number }>('PUT', '/moods/today', { mood }),
  stats: () => request<Stats>('GET', '/stats'),
  startAttempt: (assessmentId: string) => request<{ attemptId: number }>('POST', '/attempts', { assessmentId }),
  availability: () => request<{ disabled: string[] }>('GET', '/assessments/availability')
};

/** Runs `load` now, and again whenever the user comes back to this tab or window. */
export function useLiveData(load: () => void, deps: unknown[] = []) {
  useEffect(() => {
    load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

export function thaiDate(iso: string, withYear = true): string {
  const d = new Date(iso);
  const base = `${d.getDate()} ${THAI_MONTHS[d.getMonth()]}`;
  return withYear ? `${base} ${d.getFullYear() + 543}` : base;
}

export function thaiMonth(iso: string): string {
  return THAI_MONTHS[new Date(iso).getMonth()];
}
