export type AreaId = 'longevity' | 'heart' | 'lung' | 'brain' | 'inflammation' | 'metabolic' | 'kidney' | 'liver';
export type ScoreStatus = 'excellent' | 'good' | 'average' | 'marginal' | 'poor';
export type LocalDate = string; // YYYY-MM-DD, spec 06 Trap domains
export type LocalDateTime = string; // YYYY-MM-DDTHH:mm wall time, no offset

export interface LabTest {
  id: string;
  drawnOn: LocalDate;
  bioAge: number;
  calendarAge: number;
}
export interface Driver {
  marker: string;
  value: number;
  unit: string;
  points: number;
}
export interface Area {
  id: AreaId;
  name: string;
  shortName: string;
  scores: number[];
  status: ScoreStatus;
  potential: number;
  bioAge: number;
  drivers: Driver[];
  actions: [string, string];
}
export interface Marker {
  id: string;
  name: string;
  description: string;
  unit: string;
  optimalLow: number | null;
  optimalHigh: number;
  scaleLow: number;
  scaleHigh: number;
  values: number[];
  areas: { area: AreaId; strength: number }[];
}
export interface PlanItem {
  id: 'zone2' | 'strength' | 'intervals';
  name: string;
  areas: AreaId[];
  goal: number;
  unit: 'min' | 'sessions';
}
export interface LabsReport {
  version: 1;
  profile: { firstName: string; initials: string; chronologicalAge: number };
  peerGroup: { label: string; ageFrom: number; ageTo: number; mean: number; sd: number };
  model: { name: string; version: string; reference: string };
  tests: LabTest[]; // oldest first; scores[i] and values[i] align with tests[i]
  nextDraw: { at: LocalDateTime; note: string };
  panel: { name: string; markerCount: number };
  pace: { sinceTestId: string; calendarYears: number; biologicalYears: number };
  areas: Area[]; // radar order
  markers: Marker[]; // the key markers, as listed in Labs
  summary: {
    focusArea: AreaId;
    headline: string;
    moved: { area: AreaId; why: string }[];
    coaching: { area: AreaId; planItem: PlanItem['id']; reason: string };
    scoresNote: string;
    ageNote: string;
    biggestLever: string;
    firstInsight: string;
  };
  plan: {
    stepGoal: number;
    sleepGoalMinutes: number;
    restingHrReference: number;
    items: PlanItem[];
    metricLinks: { steps: AreaId[]; heart: AreaId[]; sleep: AreaId[] };
  };
}

export type LabsErrorReason = 'offline' | 'server' | 'invalid';

// Carries only the reason, never a body (spec 06 AC 1).
export class LabsError extends Error {
  constructor(readonly reason: LabsErrorReason) {
    super(`Labs request failed: ${reason}`);
    this.name = 'LabsError';
  }
}

export type LabsSnapshot =
  | { source: 'network'; report: LabsReport; savedAt: string }
  | { source: 'cache'; report: LabsReport; savedAt: string; reason: 'offline' | 'server' };
