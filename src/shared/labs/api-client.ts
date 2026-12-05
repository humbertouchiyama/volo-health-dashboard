import { parseLocalDate } from '@/shared/health/local-date';

import {
  LabsError,
  type Area,
  type AreaId,
  type Driver,
  type LabTest,
  type LabsReport,
  type Marker,
  type PlanItem,
  type ScoreStatus,
} from './types';

export interface TransportRequest {
  method: 'GET';
  url: string;
}
export interface TransportResponse {
  status: number;
  body: string;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export const FETCH_TIMEOUT_MS = 15_000;

// One GET per call, no retry (spec 06 AC 1).
export class LabsApiClient {
  constructor(
    readonly baseUrl: string,
    private transport: Transport,
  ) {}

  async getReport(): Promise<LabsReport> {
    let res: TransportResponse;
    try {
      res = await this.transport({ method: 'GET', url: `${this.baseUrl.replace(/\/$/, '')}/v1/report` });
    } catch (e) {
      throw e instanceof LabsError ? e : new LabsError('offline');
    }
    if (res.status < 200 || res.status > 299) throw new LabsError('server');
    return parseLabsReport(res.body);
  }
}

// Abort after 15 s or a network TypeError maps to offline (spec 06 AC 3).
export const fetchTransport: Transport = async ({ method, url }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    // no-store keeps the report out of the native HTTP disk cache, which is unencrypted.
    const res = await fetch(url, { method, headers: { 'Cache-Control': 'no-store' }, signal: controller.signal });
    return { status: res.status, body: await res.text() };
  } catch {
    throw new LabsError('offline');
  } finally {
    clearTimeout(timer);
  }
};

type Obj = Record<string, unknown>;

const AREA_IDS: readonly AreaId[] = ['longevity', 'heart', 'lung', 'brain', 'inflammation', 'metabolic', 'kidney', 'liver'];
const STATUSES: readonly ScoreStatus[] = ['excellent', 'good', 'average', 'marginal', 'poor'];
const PLAN_IDS: readonly PlanItem['id'][] = ['zone2', 'strength', 'intervals'];
const UNITS: readonly PlanItem['unit'][] = ['min', 'sessions'];

const invalid = (): never => {
  throw new LabsError('invalid');
};
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : invalid());
const str = (v: unknown): string => (typeof v === 'string' ? v : invalid());
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : invalid());
const arr = <T>(v: unknown, item: (x: unknown) => T): T[] => (Array.isArray(v) ? v.map(item) : invalid());
const oneOf = <T extends string>(set: readonly T[]) => (v: unknown): T =>
  typeof v === 'string' && (set as readonly string[]).includes(v) ? (v as T) : invalid();
const areaId = oneOf(AREA_IDS);

function localDate(v: unknown): string {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) invalid();
  try {
    parseLocalDate(s);
  } catch {
    invalid();
  }
  return s;
}

function localDateTime(v: unknown): string {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) invalid();
  localDate(s.slice(0, 10));
  const [h, m] = [Number(s.slice(11, 13)), Number(s.slice(14, 16))];
  if (h > 23 || m > 59) invalid();
  return s;
}

function series(v: unknown, length: number): number[] {
  const values = arr(v, num);
  if (values.length !== length) invalid();
  return values;
}

function test(v: unknown): LabTest {
  const o = obj(v);
  return { id: str(o.id), drawnOn: localDate(o.drawnOn), bioAge: num(o.bioAge), calendarAge: num(o.calendarAge) };
}

function driver(v: unknown): Driver {
  const o = obj(v);
  return { marker: str(o.marker), value: num(o.value), unit: str(o.unit), points: num(o.points) };
}

function area(v: unknown, tests: number): Area {
  const o = obj(v);
  const actions = arr(o.actions, str);
  if (actions.length !== 2) invalid();
  return {
    id: areaId(o.id),
    name: str(o.name),
    shortName: str(o.shortName),
    scores: series(o.scores, tests),
    status: oneOf(STATUSES)(o.status),
    potential: num(o.potential),
    bioAge: num(o.bioAge),
    drivers: arr(o.drivers, driver),
    actions: [actions[0], actions[1]],
  };
}

function marker(v: unknown, tests: number): Marker {
  const o = obj(v);
  return {
    id: str(o.id),
    name: str(o.name),
    description: str(o.description),
    unit: str(o.unit),
    optimalLow: o.optimalLow === null ? null : num(o.optimalLow),
    optimalHigh: num(o.optimalHigh),
    scaleLow: num(o.scaleLow),
    scaleHigh: num(o.scaleHigh),
    values: series(o.values, tests),
    areas: arr(o.areas, (x) => {
      const a = obj(x);
      return { area: areaId(a.area), strength: num(a.strength) };
    }),
  };
}

function planItem(v: unknown): PlanItem {
  const o = obj(v);
  return {
    id: oneOf(PLAN_IDS)(o.id),
    name: str(o.name),
    areas: arr(o.areas, areaId),
    goal: num(o.goal),
    unit: oneOf(UNITS)(o.unit),
  };
}

// Hand-written guard over every LabsReport field; errors never carry the body (spec 06 AC 1, AC 2).
export function parseLabsReport(body: string): LabsReport {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return invalid();
  }
  const r = obj(raw);
  if (r.version !== 1) invalid();
  const profile = obj(r.profile);
  const peer = obj(r.peerGroup);
  const model = obj(r.model);
  const tests = arr(r.tests, test);
  const nextDraw = obj(r.nextDraw);
  const panel = obj(r.panel);
  const pace = obj(r.pace);
  const areas = arr(r.areas, (x) => area(x, tests.length));
  if (areas.length !== AREA_IDS.length || new Set(areas.map((a) => a.id)).size !== areas.length) invalid();
  const summary = obj(r.summary);
  const coaching = obj(summary.coaching);
  const plan = obj(r.plan);
  const links = obj(plan.metricLinks);
  return {
    version: 1,
    profile: { firstName: str(profile.firstName), initials: str(profile.initials), chronologicalAge: num(profile.chronologicalAge) },
    peerGroup: { label: str(peer.label), ageFrom: num(peer.ageFrom), ageTo: num(peer.ageTo), mean: num(peer.mean), sd: num(peer.sd) },
    model: { name: str(model.name), version: str(model.version), reference: str(model.reference) },
    tests,
    nextDraw: { at: localDateTime(nextDraw.at), note: str(nextDraw.note) },
    panel: { name: str(panel.name), markerCount: num(panel.markerCount) },
    pace: { sinceTestId: str(pace.sinceTestId), calendarYears: num(pace.calendarYears), biologicalYears: num(pace.biologicalYears) },
    areas,
    markers: arr(r.markers, (x) => marker(x, tests.length)),
    summary: {
      focusArea: areaId(summary.focusArea),
      headline: str(summary.headline),
      moved: arr(summary.moved, (x) => {
        const m = obj(x);
        return { area: areaId(m.area), why: str(m.why) };
      }),
      coaching: { area: areaId(coaching.area), planItem: oneOf(PLAN_IDS)(coaching.planItem), reason: str(coaching.reason) },
      scoresNote: str(summary.scoresNote),
      ageNote: str(summary.ageNote),
      biggestLever: str(summary.biggestLever),
      firstInsight: str(summary.firstInsight),
    },
    plan: {
      stepGoal: num(plan.stepGoal),
      sleepGoalMinutes: num(plan.sleepGoalMinutes),
      restingHrReference: num(plan.restingHrReference),
      items: arr(plan.items, planItem),
      metricLinks: { steps: arr(links.steps, areaId), heart: arr(links.heart, areaId), sleep: arr(links.sleep, areaId) },
    },
  };
}
