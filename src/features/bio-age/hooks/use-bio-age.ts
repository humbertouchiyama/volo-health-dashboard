import { useQuery } from '@tanstack/react-query';

import { formatDayMonth } from '@/shared/health/local-date';
import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import type { LabsReport } from '@/shared/labs/types';

export type BioAgeView = {
  years: number; // bioAge of the latest test
  chronologicalYears: number;
  pace: null | {
    sinceMonth: string;
    calendarYears: number;
    biologicalYears: number;
    points: { month: string; bio: number; calendar: number }[];
  };
  areas: { id: string; name: string; bioAge: number }[]; // youngest first, then name
  lever: { areaId: string; text: string };
};
export type BioAgeState =
  | { status: 'loading' }
  | { status: 'empty'; retry: () => void }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; data: BioAgeView };

const month = (date: string) => formatDayMonth(date).split(' ')[1].toUpperCase();

function toPace({ tests, pace }: LabsReport): BioAgeView['pace'] {
  const first = tests.findIndex((test) => test.id === pace.sinceTestId);
  if (first < 0) return null;
  const points = tests.slice(first).map((test) => ({ month: month(test.drawnOn), bio: test.bioAge, calendar: test.calendarAge }));
  if (points.length < 2) return null;
  return { sinceMonth: points[0].month, calendarYears: pace.calendarYears, biologicalYears: pace.biologicalYears, points };
}

// null: no test or no area.
export function toBioAgeView(report: LabsReport): BioAgeView | null {
  const { profile, tests, areas, summary } = report;
  if (tests.length === 0 || areas.length === 0) return null;
  return {
    years: tests[tests.length - 1].bioAge,
    chronologicalYears: profile.chronologicalAge,
    pace: toPace(report),
    areas: areas
      .map(({ id, name, bioAge }) => ({ id, name, bioAge }))
      .sort((a, b) => a.bioAge - b.bioAge || a.name.localeCompare(b.name)),
    lever: { areaId: summary.focusArea, text: summary.biggestLever },
  };
}

export function useBioAge(): BioAgeState {
  const repository = useLabsRepository();
  // The cache entry holds the raw snapshot, shared with every labs screen.
  const { data, isPending, refetch } = useQuery({
    queryKey: LABS_QUERY_KEY,
    queryFn: () => repository.getReport(),
    select: (snapshot) => toBioAgeView(snapshot.report),
    retry: false,
  });
  const retry = () => void refetch();

  if (data !== undefined) return data ? { status: 'ready', data } : { status: 'empty', retry };
  return isPending ? { status: 'loading' } : { status: 'error', retry };
}
