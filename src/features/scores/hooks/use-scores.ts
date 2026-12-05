import { useQuery, useQueryClient } from '@tanstack/react-query';

import { FakeSource } from '@/shared/health/fake-source';
import { toLocalDate } from '@/shared/health/local-date';
import { useHealthRepository } from '@/shared/health/repository-context';
import { isDemoModel, neutralAction } from '@/shared/labs/demo-claims';
import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import { findMarker, markerSummary, type MarkerSummary } from '@/shared/labs/marker-view';
import { savedCopyLabel } from '@/shared/labs/saved-copy';
import type { LabsReport } from '@/shared/labs/types';
import { signedTenth } from '@/shared/scores/age-delta';
import type { AreaId, ScoreStatus } from '@/shared/scores/score-status';
import { useRerenderOnReturn } from '@/shared/ui/use-rerender-on-return';

export type AreaView = {
  id: AreaId;
  name: string;
  status: ScoreStatus;
  score: number;
  previousScore: number | null;
  potential: number;
  bioAge: number;
  history: { date: string; score: number }[]; // oldest first, date is YYYY-MM-DD
  drivers: { name: string; value: string; points: number; reading: string; unit: string; marker: MarkerSummary | null }[];
  actions: string[];
};
export type ScoresView = {
  peer: { label: string; ageFrom: number; ageTo: number; mean: number; sd: number };
  age: number;
  testDate: string;
  areas: AreaView[];
  scoresNote: string;
  ageNote: string;
  modelLine: string | null;
};
export type ScoresState =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'empty'; retry: () => void }
  | { status: 'ready'; data: ScoresView; savedLabel: string | undefined; retry(): void };

const change = (area: AreaView) => (area.previousScore === null ? 0 : area.score - area.previousScore);

// Lowest score first; on a tie, the smaller change since the previous test.
export const sortAreas = (areas: AreaView[]): AreaView[] => [...areas].sort((a, b) => a.score - b.score || change(a) - change(b));

export const ageDiffLabel = (diff: number): string => `${signedTenth(diff)} Y`;

function toView(report: LabsReport, demo: boolean): ScoresView {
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
    drivers: area.drivers.map(({ marker, value, unit, points }) => {
      const found = findMarker(report.markers, marker);
      const summary = found ? markerSummary(found, tests) : null;
      return { name: marker, value: `${value} ${unit}`, points, reading: String(value), unit, marker: summary };
    }),
    actions: demo ? area.actions : area.actions.map(neutralAction),
  }));
  return {
    peer: { label: peerGroup.label, ageFrom: peerGroup.ageFrom, ageTo: peerGroup.ageTo, mean: peerGroup.mean, sd: peerGroup.sd },
    age: report.profile.chronologicalAge,
    testDate: tests[tests.length - 1].drawnOn,
    areas: sortAreas(areas),
    scoresNote: summary.scoresNote,
    ageNote: summary.ageNote,
    modelLine: demo || !isDemoModel(model) ? `MODEL ${model.name} ${model.version} · REFERENCE ${model.reference}`.toUpperCase() : null,
  };
}

export function useScores(): ScoresState {
  // The compiler would freeze the device date read below.
  'use no memo';
  const repository = useLabsRepository();
  const client = useQueryClient();
  // Same demo gate as owner answer Q5 (spec volo-c1/02).
  const demo = useHealthRepository() instanceof FakeSource;
  // The cache entry holds the raw snapshot, shared with every labs screen.
  const labs = useQuery({ queryKey: LABS_QUERY_KEY, queryFn: () => repository.getReport(), retry: false });
  const rerender = useRerenderOnReturn();
  const retry = () => {
    rerender();
    void client.refetchQueries({ queryKey: LABS_QUERY_KEY });
  };

  if (!labs.data) return labs.isPending ? { status: 'loading' } : { status: 'error', retry };
  const { report } = labs.data;
  if (report.areas.length === 0 || report.tests.length === 0) return { status: 'empty', retry };
  return { status: 'ready', data: toView(report, demo), savedLabel: savedCopyLabel(labs.data, toLocalDate(new Date())), retry };
}
