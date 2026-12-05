import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { formatDayMonth, formatWeekdayDate, parseLocalDate, toLocalDate } from '@/shared/health/local-date';
import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import { flagFor, markerSummary, monthOf, type MarkerSummary, type Optimal } from '@/shared/labs/marker-view';
import type { LabsReport, LabsSnapshot, Marker } from '@/shared/labs/types';
import { clockTime, wallTime } from '@/shared/ui/format';

export type Filter = 'out' | 'all';
export type ChartPoint = { x: number; y: number; label: string; selected: boolean };
export type MarkerView = MarkerSummary & {
  chart: { points: ChartPoint[]; bandY: number; bandHeight: number; label: string };
  areas: { id: string; name: string; strength: number }[];
};
export type LabsView = {
  panelLine: string;
  draws: { top: string; month: string; selected: boolean; disabled: boolean }[];
  inRange: number;
  outOfRange: number;
  filter: Filter;
  markers: MarkerView[];
  footer: string;
  next: { heading: string; preparation: string };
};
export type LabsState =
  | { status: 'loading' }
  | { status: 'empty'; retry(): void }
  | { status: 'error'; retry(): void }
  | {
      status: 'ready';
      data: LabsView;
      openName: string | null;
      focus?: { name: string | null; from: string | null }; // names; null when the id is unknown
      savedLabel?: string;
      retry(): void;
      selectDraw(index: number): void;
      setFilter(filter: Filter): void;
      toggle(name: string): void;
    };

// viewBox 350x68; the scale spans every test, so it does not jump between draws.
export function chartGeometry(values: number[], upTo: number, [optLo, optHi]: Optimal, scaleLo: number) {
  const low = Math.min(optLo || scaleLo, ...values);
  const high = Math.max(optHi, ...values);
  const pad = (high - low) * 0.15;
  const lo = low - pad;
  const span = high + pad - lo;
  const y = (v: number) => 46 - ((v - lo) / span) * 40;
  const step = values.length > 1 ? Math.min(103, 310 / (values.length - 1)) : 0;
  return {
    points: values.slice(0, upTo + 1).map((v, i) => ({ x: 20 + i * step, y: y(v) })),
    bandY: y(optHi),
    bandHeight: Math.max(0, y(Math.max(optLo ?? 0, lo)) - y(optHi)),
  };
}

function toMarker(marker: Marker, tests: LabsReport['tests'], draw: number, areas: LabsReport['areas']): MarkerView {
  const { name, values, optimalLow: lo, optimalHigh: hi, scaleLow } = marker;
  const months = tests.map((test) => monthOf(test.drawnOn));
  const chart = chartGeometry(values, draw, [lo, hi], scaleLow);
  const history = values.slice(0, draw + 1).join(', ');
  return {
    ...markerSummary(marker, tests, draw),
    chart: {
      ...chart,
      points: chart.points.map((point, i) => ({ ...point, label: `${months[i]} ${values[i]}`, selected: i === draw })),
      label: `${name} across tests: ${history}. Optimal ${lo === null || lo === 0 ? `under ${hi}` : `${lo} to ${hi}`}`,
    },
    areas: marker.areas.map(({ area, strength }) => ({ id: area, name: areas.find((a) => a.id === area)?.name ?? area, strength })),
  };
}

const isOut = (marker: Marker, draw: number) => flagFor(marker.values[draw], marker.optimalLow, marker.optimalHigh) !== 'IN RANGE';

function toView(report: LabsReport, draw: number, filter: Filter): LabsView {
  const { panel, markers, tests, nextDraw } = report;
  const months = tests.map((test) => monthOf(test.drawnOn));
  const out = markers.filter((marker) => isOut(marker, draw));
  const listed = filter === 'out' ? out : markers;
  const [nextDate, nextTime] = nextDraw.at.split('T');
  return {
    panelLine: `${panel.name} · ${panel.markerCount} biomarkers`.toUpperCase(),
    draws: [
      ...tests.map((test, i) => ({ top: String(parseLocalDate(test.drawnOn)[0]), month: months[i], selected: i === draw, disabled: false })),
      { top: 'NEXT', month: monthOf(nextDate), selected: false, disabled: true },
    ],
    // Unlisted panel markers count as in range, as in the design.
    inRange: panel.markerCount - out.length,
    outOfRange: out.length,
    filter,
    markers: listed.map((marker) => toMarker(marker, tests, draw, report.areas)),
    footer:
      filter === 'out'
        ? `${out.length} of ${panel.markerCount} out of optimal range`
        : `${markers.length} key biomarkers shown of ${panel.markerCount}`,
    next: { heading: `NEXT DRAW · ${formatWeekdayDate(nextDate).toUpperCase()} · ${wallTime(nextTime)}`, preparation: nextDraw.note },
  };
}

function savedCopyLabel(snapshot: LabsSnapshot, today: string): string | undefined {
  if (snapshot.source !== 'cache') return undefined;
  const day = toLocalDate(new Date(snapshot.savedAt));
  const when = day < today ? `on ${formatDayMonth(day)}` : `at ${clockTime(snapshot.savedAt)}`;
  return `${snapshot.reason === 'offline' ? 'Offline' : "Couldn't update"} · showing what was saved ${when}`;
}

export function useLabs(focus?: { marker: string; from?: string }): LabsState {
  // The compiler would freeze the device date read below.
  'use no memo';
  const repository = useLabsRepository();
  const client = useQueryClient();
  // The cache entry holds the raw snapshot, shared with every labs screen.
  const labs = useQuery({ queryKey: LABS_QUERY_KEY, queryFn: () => repository.getReport(), retry: false });
  const [picked, setPicked] = useState<number | null>(null); // null = latest draw
  const [filter, setFilter] = useState<Filter>(focus ? 'all' : 'out');
  const [opened, setOpened] = useState<string | null>(); // undefined = the default row
  const retry = () => void client.refetchQueries({ queryKey: LABS_QUERY_KEY });

  if (!labs.data) return labs.isPending ? { status: 'loading' } : { status: 'error', retry };
  const { report } = labs.data;
  if (report.tests.length === 0 || report.markers.length === 0) return { status: 'empty', retry };

  const latest = report.tests.length - 1;
  const focused = focus && {
    name: report.markers.find((marker) => marker.id === focus.marker)?.name ?? null,
    from: report.areas.find((area) => area.id === focus.from)?.name ?? null,
  };
  const first = focused ? focused.name : (report.markers.find((marker) => isOut(marker, latest))?.name ?? null);
  const openName = opened === undefined ? first : opened;
  return {
    status: 'ready',
    data: toView(report, Math.min(picked ?? latest, latest), filter),
    openName,
    focus: focused,
    savedLabel: savedCopyLabel(labs.data, toLocalDate(new Date())),
    retry,
    selectDraw: setPicked,
    setFilter,
    toggle: (name) => setOpened(openName === name ? null : name),
  };
}
