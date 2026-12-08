---
unit: u1
intent: zod-labs-schema
depth: D2
packaging: independent
after: []
verify: node -e "const d=require('./package.json').dependencies.zod,l=require('./package-lock.json').packages['node_modules/zod'];process.exit(/^[~^]4\./.test(d)&&l.dev!==true?0:1)" && grep -q "from 'zod'" src/shared/labs/schema.ts && grep -q 'safeParse' src/shared/labs/api-client.ts && grep -q 'z\.infer' src/shared/labs/types.ts && npx tsc --noEmit && CI=1 npx jest src/shared/labs
merge: hold
---

# Labs report: one Zod schema drives validation and types

## Problem

The report's shape is written twice: as interfaces in `src/shared/labs/types.ts` and as a hand-written guard in `src/shared/labs/api-client.ts`. The two can drift.

## Change

Add `zod` 4, put the schemas in a new `src/shared/labs/schema.ts`, infer the report types from them under the same names, and make `parseLabsReport` `JSON.parse` plus `safeParse`. Behaviour does not change.

## Accepted bodies: must stay exactly the same

`labs-cache.ts` re-parses the saved body with `parseLabsReport` and deletes the row on failure, so a stricter schema deletes users' saved lab copies.

| Rule in today's guard | In Zod |
|---|---|
| Each object is a non-null, non-array object; unknown keys dropped | `z.object` (never `strictObject` or `looseObject`) |
| Every listed key is required; none is optional | no `.optional()`, no `.default()` |
| `version` is `1` | `z.literal(1)` |
| Strings may be empty; no length, format or trim rule | bare `z.string()` |
| Numbers are finite; no integer, sign or range rule; no coercion | bare `z.number()` |
| `optimalLow` is a number or `null`, never missing | `.nullable()` |
| Dates pass `parseLocalDate` (so years 0000-0099 fail) | refine on `parseLocalDate`, not `z.iso.date()` |
| `nextDraw.at` is `YYYY-MM-DDTHH:mm`, real date, hour 0-23, minute 0-59 | regex plus refine, not `z.iso.datetime` |
| Area ids, statuses, plan item ids and units are closed sets | `z.enum` |
| `actions` is exactly 2 strings | `z.tuple` |
| `areas` is exactly 8 with unique ids | `.length(8)` plus refine |
| Each `scores` and `values` has the length of `tests` | refine on the report |
| `tests`, `markers`, `drivers`, `moved`, `items`, marker `areas`, plan item `areas`, `metricLinks.*` may be empty or any length, duplicates allowed | bare `z.array` |
| No cross-check of `sinceTestId`, ids, test order or `focusArea` | none added |

Zod 4.6.7 facts, probed on the installed package: `z.number()` rejects `Infinity`; a missing key fails a `.nullable()` field; a short or long tuple fails; `z.object` rejects arrays; a refine still runs after a failed regex. A throwing refine escapes `safeParse`, so `isLocalDate` returns a boolean.

## Errors

Invalid JSON or a failed parse throws `new LabsError('invalid')` and nothing else: no `cause`, no Zod issue, no body, no value. The Zod error is never read, logged or rethrown.

## Acceptance criteria

- AC 1: `zod` `^4` is in `package.json` `dependencies`, and the `node_modules/zod` entry in `package-lock.json` has no `"dev": true`. Check by reading both: gates pass without this, because zod is already installed as a transitive dev package.
- AC 2: `schema.ts` is the only description of the report's shape. `AreaId`, `ScoreStatus`, `LabTest`, `Driver`, `Area`, `Marker`, `PlanItem` and `LabsReport` are `z.infer` types exported from `types.ts` under the same names. No other importer of `types.ts` changes.
- AC 3: `types.ts` imports `zod` and `schema.ts` with `import type` only. `LabsError`, `LabsErrorReason`, `LabsSnapshot`, `LocalDate` and `LocalDateTime` stay as they are.
- AC 4: `parseLabsReport` stays exported from `api-client.ts`; the hand-written helpers and constant lists are gone.
- AC 5: Every row of the table above holds.
- AC 6: Every rejection is a `LabsError` with reason `invalid` and no `cause`.
- AC 7: The new tests pass against the old guard before it is replaced, and after. No existing test is removed or edited.
- AC 8: `npx tsc --noEmit`, `npx expo lint` and `CI=1 npx jest` pass.
- AC 9: App smoke passes on a rebuilt debug app. It runs in the pipeline's smoke step and is the only gate that runs Zod on Hermes.

Notes: behaviour is unchanged, so on revert only the structural checks in `verify` go red. `package.json` is a gate file and merge-protected (`merge: hold`).

## Implementation

The blocks pack several fields per line to keep this spec short; in the files, write one field per line in long objects.

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | `src/shared/labs/__tests__/api-client.test.ts` | Append block A. Production code untouched. | `CI=1 npx jest src/shared/labs/__tests__/api-client.test.ts` passes on the old guard |
| 2 | commit | Tests alone, so the green-on-old-guard run is on record. | `git add src/shared/labs/__tests__/api-client.test.ts && git commit -m "Pin the labs report rules before replacing the guard"` |
| 3 | `package.json`, `package-lock.json` | Add the dependency. | `npx expo install zod`, then AC 1 by `git diff package.json package-lock.json` |
| 4 | `src/shared/labs/schema.ts` (new) | Content is block B. | `npx tsc --noEmit` passes |
| 5 | `src/shared/labs/types.ts` | Replace everything above `export type LabsErrorReason` with block C. | `npx tsc --noEmit` passes |
| 6 | `src/shared/labs/api-client.ts` | Imports become `{ labsReportSchema } from './schema'` and `{ LabsError, type LabsReport } from './types'`. Delete everything from `type Obj` to the end and put block D there. | `CI=1 npx jest src/shared/labs` passes |
| 7 | all | Full gates, then the `verify` line from the header. | `npx tsc --noEmit && npx expo lint && CI=1 npx jest` |
| 8 | commit | The swap and the dependency. | `git add package.json package-lock.json src/shared/labs && git commit -m "Validate the labs report with a Zod schema and infer its types"` |

### Block A: tests

```ts
describe('parseLabsReport accepted bodies', () => {
  type Rec = Record<string, unknown>;
  const first = (r: Rec, key: string) => (r[key] as Rec[])[0];
  const at = (value: string) => JSON.stringify(mutated((r) => ((r.nextDraw as Rec).at = value)));
  const rejection = (body: string): unknown => {
    try {
      parseLabsReport(body);
    } catch (e) {
      return e;
    }
    return 'accepted';
  };

  test('unknown keys are dropped at any depth', () => {
    const body = mutated((r) => {
      r.extra = 1;
      (r.profile as Rec).extra = 1;
      first(r, 'areas').extra = 1;
      first(r, 'markers').extra = 1;
      (r.plan as { items: Rec[] }).items[0].extra = 1;
      (r.summary as { coaching: Rec }).coaching.extra = 1;
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(FIXTURE);
  });

  test('empty strings, empty lists, fractions and negatives are accepted', () => {
    const body = mutated((r) => {
      r.tests = [];
      r.markers = [];
      (r.areas as Rec[]).forEach((a) => Object.assign(a, { scores: [], drivers: [], name: '' }));
      (r.panel as Rec).markerCount = -1.5;
      (r.plan as Rec).items = [];
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(body);
  });

  test('empty nested lists are accepted', () => {
    const body = mutated((r) => {
      (r.markers as Rec[]).forEach((m) => (m.areas = []));
      (r.plan as { items: Rec[] }).items.forEach((item) => (item.areas = []));
      (r.plan as Rec).metricLinks = { steps: [], heart: [], sleep: [] };
      (r.summary as Rec).moved = [];
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(body);
  });

  test('a duplicated list entry and an unmatched sinceTestId are accepted', () => {
    const body = mutated((r) => {
      (r.plan as { metricLinks: Rec }).metricLinks.steps = ['heart', 'heart'];
      (r.pace as Rec).sinceTestId = 'no-such-test';
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(body);
  });

  test('nextDraw.at 23:59 is accepted', () => {
    expect(parseLabsReport(at('2027-01-12T23:59')).nextDraw.at).toBe('2027-01-12T23:59');
  });

  test.each([
    ['version 2 on a full report', JSON.stringify(mutated((r) => (r.version = 2)))],
    ['a number that overflows to Infinity', JSON.stringify(FIXTURE).replace(/"stepGoal":\d+/, '"stepGoal":1e999')],
    ['missing optimalLow', JSON.stringify(mutated((r) => delete first(r, 'markers').optimalLow))],
    ['a year below 100', JSON.stringify(mutated((r) => (first(r, 'tests').drawnOn = '0099-01-01')))],
    ['hour 24', at('2027-01-12T24:00')],
    ['minute 60', at('2027-01-12T08:60')],
    ['an array as the body', '[]'],
  ])('%s is invalid and carries only the reason', (_, body) => {
    const err = rejection(body);
    expect(err).toStrictEqual(new LabsError('invalid'));
    expect((err as LabsError).cause).toBeUndefined();
  });
});
```

### Block B: `schema.ts`

```ts
import { z } from 'zod';

import { parseLocalDate } from '@/shared/health/local-date';

// A refine must answer with a boolean: a throw would escape safeParse.
const isLocalDate = (value: string) => {
  try {
    parseLocalDate(value);
    return true;
  } catch {
    return false;
  }
};

const localDate = z.string().refine(isLocalDate);
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
  .refine((value) => isLocalDate(value.slice(0, 10)));

export const areaIdSchema = z.enum(['longevity', 'heart', 'lung', 'brain', 'inflammation', 'metabolic', 'kidney', 'liver']);
export const scoreStatusSchema = z.enum(['excellent', 'good', 'average', 'marginal', 'poor']);

export const labTestSchema = z.object({ id: z.string(), drawnOn: localDate, bioAge: z.number(), calendarAge: z.number() });

export const driverSchema = z.object({ marker: z.string(), value: z.number(), unit: z.string(), points: z.number() });

export const areaSchema = z.object({
  id: areaIdSchema, name: z.string(), shortName: z.string(), scores: z.array(z.number()), status: scoreStatusSchema,
  potential: z.number(), bioAge: z.number(), drivers: z.array(driverSchema), actions: z.tuple([z.string(), z.string()]),
});

export const markerSchema = z.object({
  id: z.string(), name: z.string(), description: z.string(), unit: z.string(), optimalLow: z.number().nullable(),
  optimalHigh: z.number(), scaleLow: z.number(), scaleHigh: z.number(), values: z.array(z.number()),
  areas: z.array(z.object({ area: areaIdSchema, strength: z.number() })),
});

export const planItemSchema = z.object({
  id: z.enum(['zone2', 'strength', 'intervals']), name: z.string(), areas: z.array(areaIdSchema), goal: z.number(),
  unit: z.enum(['min', 'sessions']),
});

// Every area exactly once, in radar order.
const areasSchema = z
  .array(areaSchema)
  .length(areaIdSchema.options.length)
  .refine((areas) => new Set(areas.map((area) => area.id)).size === areas.length);

export const labsReportSchema = z
  .object({
    version: z.literal(1), profile: z.object({ firstName: z.string(), initials: z.string(), chronologicalAge: z.number() }),
    peerGroup: z.object({ label: z.string(), ageFrom: z.number(), ageTo: z.number(), mean: z.number(), sd: z.number() }),
    model: z.object({ name: z.string(), version: z.string(), reference: z.string() }),
    tests: z.array(labTestSchema), // oldest first
    nextDraw: z.object({ at: localDateTime, note: z.string() }), panel: z.object({ name: z.string(), markerCount: z.number() }),
    pace: z.object({ sinceTestId: z.string(), calendarYears: z.number(), biologicalYears: z.number() }), areas: areasSchema,
    markers: z.array(markerSchema), // the key markers, as listed in Labs
    summary: z.object({
      focusArea: areaIdSchema, headline: z.string(), moved: z.array(z.object({ area: areaIdSchema, why: z.string() })),
      coaching: z.object({ area: areaIdSchema, planItem: planItemSchema.shape.id, reason: z.string() }), scoresNote: z.string(),
      ageNote: z.string(), biggestLever: z.string(), firstInsight: z.string(),
    }),
    plan: z.object({
      stepGoal: z.number(), sleepGoalMinutes: z.number(), restingHrReference: z.number(), items: z.array(planItemSchema),
      metricLinks: z.object({ steps: z.array(areaIdSchema), heart: z.array(areaIdSchema), sleep: z.array(areaIdSchema) }),
    }),
  })
  // scores[i] and values[i] align with tests[i].
  .refine(({ tests, areas, markers }) =>
    [...areas.map((area) => area.scores), ...markers.map((marker) => marker.values)].every((series) => series.length === tests.length),
  );
```

### Block C: top of `types.ts`

```ts
import type { z } from 'zod';

import type {
  areaIdSchema, areaSchema, driverSchema, labTestSchema, labsReportSchema, markerSchema, planItemSchema, scoreStatusSchema,
} from './schema';

export type LocalDate = string; // YYYY-MM-DD, spec 06 Trap domains
export type LocalDateTime = string; // YYYY-MM-DDTHH:mm wall time, no offset

export type AreaId = z.infer<typeof areaIdSchema>;
export type ScoreStatus = z.infer<typeof scoreStatusSchema>;
export type LabTest = z.infer<typeof labTestSchema>;
export type Driver = z.infer<typeof driverSchema>;
export type Area = z.infer<typeof areaSchema>;
export type Marker = z.infer<typeof markerSchema>;
export type PlanItem = z.infer<typeof planItemSchema>;
export type LabsReport = z.infer<typeof labsReportSchema>;
```

### Block D: end of `api-client.ts`

```ts
// Errors carry only the reason, never the body or a Zod issue (spec 06 AC 1, AC 2).
export function parseLabsReport(body: string): LabsReport {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new LabsError('invalid');
  }
  const result = labsReportSchema.safeParse(raw);
  if (!result.success) throw new LabsError('invalid');
  return result.data;
}
```
