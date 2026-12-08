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

export const labTestSchema = z.object({
  id: z.string(),
  drawnOn: localDate,
  bioAge: z.number(),
  calendarAge: z.number(),
});

export const driverSchema = z.object({
  marker: z.string(),
  value: z.number(),
  unit: z.string(),
  points: z.number(),
});

export const areaSchema = z.object({
  id: areaIdSchema,
  name: z.string(),
  shortName: z.string(),
  scores: z.array(z.number()),
  status: scoreStatusSchema,
  potential: z.number(),
  bioAge: z.number(),
  drivers: z.array(driverSchema),
  actions: z.tuple([z.string(), z.string()]),
});

export const markerSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  unit: z.string(),
  optimalLow: z.number().nullable(),
  optimalHigh: z.number(),
  scaleLow: z.number(),
  scaleHigh: z.number(),
  values: z.array(z.number()),
  areas: z.array(z.object({ area: areaIdSchema, strength: z.number() })),
});

export const planItemSchema = z.object({
  id: z.enum(['zone2', 'strength', 'intervals']),
  name: z.string(),
  areas: z.array(areaIdSchema),
  goal: z.number(),
  unit: z.enum(['min', 'sessions']),
});

// Every area exactly once, in radar order.
const areasSchema = z
  .array(areaSchema)
  .length(areaIdSchema.options.length)
  .refine((areas) => new Set(areas.map((area) => area.id)).size === areas.length);

export const labsReportSchema = z
  .object({
    version: z.literal(1),
    profile: z.object({
      firstName: z.string(),
      initials: z.string(),
      chronologicalAge: z.number(),
    }),
    peerGroup: z.object({
      label: z.string(),
      ageFrom: z.number(),
      ageTo: z.number(),
      mean: z.number(),
      sd: z.number(),
    }),
    model: z.object({
      name: z.string(),
      version: z.string(),
      reference: z.string(),
    }),
    tests: z.array(labTestSchema), // oldest first
    nextDraw: z.object({ at: localDateTime, note: z.string() }),
    panel: z.object({ name: z.string(), markerCount: z.number() }),
    pace: z.object({
      sinceTestId: z.string(),
      calendarYears: z.number(),
      biologicalYears: z.number(),
    }),
    areas: areasSchema,
    markers: z.array(markerSchema), // the key markers, as listed in Labs
    summary: z.object({
      focusArea: areaIdSchema,
      headline: z.string(),
      moved: z.array(z.object({ area: areaIdSchema, why: z.string() })),
      coaching: z.object({
        area: areaIdSchema,
        planItem: planItemSchema.shape.id,
        reason: z.string(),
      }),
      scoresNote: z.string(),
      ageNote: z.string(),
      biggestLever: z.string(),
      firstInsight: z.string(),
    }),
    plan: z.object({
      stepGoal: z.number(),
      sleepGoalMinutes: z.number(),
      restingHrReference: z.number(),
      items: z.array(planItemSchema),
      metricLinks: z.object({
        steps: z.array(areaIdSchema),
        heart: z.array(areaIdSchema),
        sleep: z.array(areaIdSchema),
      }),
    }),
  })
  // scores[i] and values[i] align with tests[i].
  .refine(({ tests, areas, markers }) =>
    [...areas.map((area) => area.scores), ...markers.map((marker) => marker.values)].every((series) => series.length === tests.length),
  );
