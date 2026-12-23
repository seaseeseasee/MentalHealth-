// Client for the public dashboard API. Every figure is an aggregate; a null count is a group too small to show.
import { useEffect, useState } from 'react';
import type { Level } from '../../../shared/assessments.ts';
import { request } from '../api.ts';

export type Period = '30d' | '90d' | '12m' | 'all';
export const PERIODS: { id: Period; label: string }[] = [
  { id: '30d', label: '30 วันล่าสุด' },
  { id: '90d', label: '90 วันล่าสุด' },
  { id: '12m', label: '12 เดือน' },
  { id: 'all', label: 'ทั้งหมด' }
];

export interface Card { key: string; label: string; value: number | null; previous: number | null; delta: number | null; unit?: 'pct' }
export interface LevelShare { level: Level; count: number | null; pct: number | null }
export interface PublicOverview {
  period: Period; range: { from: string; to: string }; generatedAt: string; minGroupSize: number;
  cards: Card[]; levels: LevelShare[]; levelTotal: number | null;
}
export interface BandShare { label: string; level: Level; range: string; count: number | null; pct: number | null }
export interface PublicStatistics {
  period: Period; range: { from: string; to: string }; generatedAt: string; minGroupSize: number;
  assessments: { id: string; code: string; name: string; status: 'standard' | 'draft'; completed: number | null; levels: BandShare[]; careRate: number | null }[];
}
export interface PublicTrends {
  period: Period; granularity: 'day' | 'month'; range: { from: string; to: string }; generatedAt: string; minGroupSize: number;
  series: { period: string; newUsers: number | null; assessments: number | null }[];
}

export const publicApi = {
  overview: (p: Period) => request<PublicOverview>('GET', `/dashboard/overview?period=${p}`),
  statistics: (p: Period) => request<PublicStatistics>('GET', `/dashboard/statistics?period=${p}`),
  trends: (p: Period) => request<PublicTrends>('GET', `/dashboard/trends?period=${p}`)
};

export function usePublic<T>(load: () => Promise<T>, key: string) {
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
