import type { Href } from 'expo-router';

import { monthShort } from '@/shared/health/local-date';
import { signedChange } from '@/shared/ui/format';

import type { AreaId, LabTest, Marker } from './types';

export const OPTIMAL_BAND = '#3E7A57';
export type Flag = 'IN RANGE' | 'HIGH' | 'LOW';
export type Optimal = [number | null, number];
export type MarkerSummary = {
  id: string;
  name: string;
  description: string;
  value: string;
  unit: string;
  flag: Flag;
  rangeText: string;
  change: string;
  bar: { bandLeft: number; bandWidth: number; mark: number }; // percent
};

export function flagFor(value: number, lo: number | null, hi: number): Flag {
  if (value > hi) return 'HIGH';
  return lo !== null && value < lo ? 'LOW' : 'IN RANGE';
}

export function barGeometry(value: number, [lo, hi]: Optimal, [from, to]: [number, number]): MarkerSummary['bar'] {
  const percent = (v: number) => Math.max(0, Math.min(100, ((v - from) / (to - from)) * 100));
  const bandLeft = percent(lo ?? 0);
  return { bandLeft, bandWidth: percent(hi) - bandLeft, mark: percent(value) };
}

export const monthOf = (date: string) => monthShort(date).toUpperCase();

export function rangeText(lo: number | null, hi: number): string {
  return lo === null || lo === 0 ? `<${hi}` : `${lo}–${hi}`;
}

export function changeText(values: number[], draw: number, months: string[]): string {
  if (draw === 0) return 'FIRST TEST';
  const diff = Math.round((values[draw] - values[draw - 1]) * 100) / 100;
  if (diff === 0) return 'NO CHANGE';
  return `${signedChange(diff)} VS ${months[draw - 1]}`;
}

export function markerSummary(marker: Marker, tests: LabTest[], draw = tests.length - 1): MarkerSummary {
  const { id, name, description, unit, values, optimalLow: lo, optimalHigh: hi, scaleLow, scaleHigh } = marker;
  return {
    id,
    name,
    description,
    value: String(values[draw]),
    unit,
    flag: flagFor(values[draw], lo, hi),
    rangeText: rangeText(lo, hi),
    change: changeText(values, draw, tests.map((test) => monthOf(test.drawnOn))),
    bar: barGeometry(values[draw], [lo, hi], [scaleLow, scaleHigh]),
  };
}

// Exact name, as in Driver.marker.
export function findMarker(markers: Marker[], name: string): Marker | undefined {
  return markers.find((marker) => marker.name === name);
}

export const labsFocusHref = (markerId: string, from: AreaId): Href => ({ pathname: '/labs-focus', params: { marker: markerId, from } });
