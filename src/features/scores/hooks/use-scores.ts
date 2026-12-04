import { useQuery, useQueryClient } from '@tanstack/react-query';

import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import type { LabsReport } from '@/shared/labs/types';
import type { AreaId, ScoreStatus } from '@/shared/scores/score-status';

export type AreaView = {
  id: AreaId;
  name: string;
  status: ScoreStatus;
  score: number;
  previousScore: number | null;
  potential: number;
  bioAge: number;
  history: { date: string; score: number }[]; // oldest first, date is YYYY-MM-DD
  drivers: { name: string; value: string; points: number }[];
  actions: string[];
};
export type ScoresView = {
  peer: { label: string; ageFrom: number; ageTo: number };
  age: number;
  testDate: string;
  areas: AreaView[];
  scoresNote: string;
  ageNote: string;
  modelLine: string;
};
export type ScoresState =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'empty'; retry: () => void }
  | { status: 'ready'; data: ScoresView };

const change = (area: AreaView) => (area.previousScore === null ? 0 : area.score - area.previousScore);

// Lowest score first; on a tie, the smaller change since the previous test.
export const sortAreas = (areas: AreaView[]): AreaView[] => [...areas].sort((a, b) => a.score - b.score || change(a) - change(b));

export function ageDiffLabel(diff: number): string {
  const years = Math.round(diff * 10) / 10;
  const sign = years > 0 ? '+' : years < 0 ? '−' : '';
  return `${sign}${Math.abs(years).toFixed(1)} Y`;
}

function toView(report: LabsReport): ScoresView {
  const { peerGroup, model, tests, summary } = report;
  const areas = report.areas.map((area) => ({
    id: area.id,
    name: area.name,
    status: area.status,
    score: area.scores[area.scores.length - 1],
    previousScore: area.scores.length > 1 ? area.scores[area.scores.length - 2] : null,
    potential: area.potential,
    bioAge: area.bioAge,
    history: area.scores.map((score, i) => ({ date: tests[i].drawnOn, score })),
    drivers: area.drivers.map(({ marker, value, unit, points }) => ({ name: marker, value: `${value} ${unit}`, points })),
    actions: area.actions,
  }));
  return {
    peer: { label: peerGroup.label, ageFrom: peerGroup.ageFrom, ageTo: peerGroup.ageTo },
    age: report.profile.chronologicalAge,
    testDate: tests[tests.length - 1].drawnOn,
    areas: sortAreas(areas),
    scoresNote: summary.scoresNote,
    ageNote: summary.ageNote,
    modelLine: `MODEL ${model.name} ${model.version} · REFERENCE ${model.reference}`.toUpperCase(),
  };
}

export function useScores(): ScoresState {
  const repository = useLabsRepository();
  const client = useQueryClient();
  // The cache entry holds the raw snapshot, shared with every labs screen.
  const labs = useQuery({ queryKey: LABS_QUERY_KEY, queryFn: () => repository.getReport(), retry: false });
  const retry = () => void client.refetchQueries({ queryKey: LABS_QUERY_KEY });

  if (!labs.data) return labs.isPending ? { status: 'loading' } : { status: 'error', retry };
  const { report } = labs.data;
  if (report.areas.length === 0 || report.tests.length === 0) return { status: 'empty', retry };
  return { status: 'ready', data: toView(report) };
}
