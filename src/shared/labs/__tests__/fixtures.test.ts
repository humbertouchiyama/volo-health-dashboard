import { parseLabsReport } from '../api-client';
import { DEMO_ACTIONS, DEMO_MODEL, isDemoModel, neutralAction } from '../demo-claims';
import { FIXTURE } from '../fixtures';

const d = (marker: string, value: number, unit: string, points: number) => ({ marker, value, unit, points });

// Literal tables from plan 06 Task 2; never imported from fixtures.ts (spec 06 AC 8).
const EXPECTED = {
  version: 1,
  profile: { firstName: 'Luke', initials: 'LM', chronologicalAge: 37 },
  peerGroup: { label: 'Men 35–39', ageFrom: 35, ageTo: 39, mean: 200, sd: 22 },
  model: { name: 'JUPITER', version: '1.2', reference: 'UK Biobank' },
  tests: [
    { id: '2026-02', drawnOn: '2026-02-11', bioAge: 35.9, calendarAge: 36.3 },
    { id: '2026-05', drawnOn: '2026-05-13', bioAge: 35.4, calendarAge: 36.5 },
    { id: '2026-08', drawnOn: '2026-08-12', bioAge: 35.2, calendarAge: 36.8 },
    { id: '2026-11', drawnOn: '2026-11-18', bioAge: 34.6, calendarAge: 37.0 },
  ],
  nextDraw: {
    at: '2027-01-12T08:00',
    note: 'Fast for 10 hours before. Skip hard workouts for 48 hours so hs-CRP and ALT show your usual levels.',
  },
  panel: { name: 'Comprehensive panel', markerCount: 42 },
  pace: { sinceTestId: '2026-02', calendarYears: 0.8, biologicalYears: -1.3 },
  areas: [
    {
      id: 'longevity', name: 'Longevity', shortName: 'LONGEVITY', scores: [204, 206, 205, 205], status: 'average',
      potential: 241, bioAge: 36.1,
      drivers: [d('RDW', 13.1, '%', 4), d('HbA1c', 5.3, '%', 3), d('Albumin', 4.6, 'g/dL', 1), d('ALT', 52, 'U/L', -3)],
      actions: [
        'Two strength sessions a week. Muscle mass is closely linked to longevity.',
        'Bringing ALT into range would also lift this score by about 3 points.',
      ],
    },
    {
      id: 'heart', name: 'Heart', shortName: 'HEART', scores: [212, 210, 208, 205], status: 'average',
      potential: 241, bioAge: 36.4,
      drivers: [d('HDL-C', 54, 'mg/dL', 9), d('hs-CRP', 0.8, 'mg/L', 6), d('ApoB', 98, 'mg/dL', -6), d('LDL-C', 121, 'mg/dL', -4)],
      actions: [
        'One interval session a week raises VO₂ max, the activity measure most tied to heart score.',
        'ApoB pulls this score down the most. Worth raising with your doctor at your next visit.',
      ],
    },
    {
      id: 'lung', name: 'Lung', shortName: 'LUNG', scores: [205, 209, 214, 217], status: 'good',
      potential: 246, bioAge: 33.2,
      drivers: [d('Hemoglobin', 15.1, 'g/dL', 8), d('hs-CRP', 0.8, 'mg/L', 6), d('RDW', 13.1, '%', 3)],
      actions: [
        'Up 12 points since February, in step with your rising cardio minutes.',
        'Add one interval session to keep the trend going.',
      ],
    },
    {
      id: 'brain', name: 'Brain', shortName: 'BRAIN', scores: [236, 240, 242, 245], status: 'excellent',
      potential: 262, bioAge: 29.5,
      drivers: [
        d('Homocysteine', 8.2, 'µmol/L', 18), d('Vitamin B12', 612, 'pg/mL', 14), d('hs-CRP', 0.8, 'mg/L', 7),
        d('Omega-3 index', 7.8, '%', 6),
      ],
      actions: [
        'Keep a steady sleep schedule. Consistency is the habit most linked to this score.',
        'Your omega-3 index is just under the 8% target, the last gap to close.',
      ],
    },
    {
      id: 'inflammation', name: 'Inflammation', shortName: 'INFLAM.', scores: [230, 236, 241, 245], status: 'excellent',
      potential: 250, bioAge: 30.1,
      drivers: [
        d('hs-CRP', 0.8, 'mg/L', 24), d('White cells', 5.4, 'K/µL', 12), d('Ferritin', 110, 'ng/mL', 6),
        d('Albumin', 4.6, 'g/dL', 3),
      ],
      actions: [
        'Near your potential. Keep a recovery day after hard sessions.',
        'Avoid hard workouts in the 48 hours before a draw. They can raise hs-CRP.',
      ],
    },
    {
      id: 'metabolic', name: 'Metabolic', shortName: 'METABOLIC', scores: [203, 205, 204, 204], status: 'average',
      potential: 274, bioAge: 36.8,
      drivers: [
        d('HbA1c', 5.3, '%', 5), d('Fasting glucose', 94, 'mg/dL', 3), d('HDL-C', 54, 'mg/dL', 2),
        d('Triglycerides', 168, 'mg/dL', -6),
      ],
      actions: [
        'Walk 10 minutes after your largest meal. It blunts glucose spikes, your biggest gap to potential.',
        'Two strength sessions a week build muscle that clears glucose.',
      ],
    },
    {
      id: 'kidney', name: 'Kidney', shortName: 'KIDNEY', scores: [182, 184, 186, 190], status: 'marginal',
      potential: 239, bioAge: 39.0,
      drivers: [
        d('eGFR', 88, 'mL/min', -6), d('Creatinine', 1.12, 'mg/dL', -3), d('Cystatin C', 0.94, 'mg/L', -2),
        d('BUN', 14, 'mg/dL', 1),
      ],
      actions: [
        'Keep your daily walks. Steady low-intensity movement tracks with your eGFR gains over three tests.',
        'Drink water before your draw. Being dehydrated can lower eGFR on the day.',
      ],
    },
    {
      id: 'liver', name: 'Liver', shortName: 'LIVER', scores: [204, 198, 192, 181], status: 'poor',
      potential: 256, bioAge: 41.8,
      drivers: [
        d('ALT', 52, 'U/L', -11), d('Triglycerides', 168, 'mg/dL', -7), d('GGT', 41, 'U/L', -3),
        d('Albumin', 4.6, 'g/dL', 2),
      ],
      actions: [
        'Zone 2 cardio, 150 min a week. The habit most linked to lowering ALT in people with your profile. You are at 95 this week.',
        'Cutting back on alcohol is the next biggest step. It lowers GGT and triglycerides too.',
      ],
    },
  ],
  markers: [
    { id: 'alt', name: 'ALT', description: 'An enzyme released when liver cells are stressed.', unit: 'U/L', optimalLow: 7, optimalHigh: 35, scaleLow: 0, scaleHigh: 80, values: [31, 36, 44, 52], areas: [{ area: 'liver', strength: 9 }, { area: 'metabolic', strength: 5 }] },
    { id: 'ggt', name: 'GGT', description: 'A liver enzyme that rises with alcohol and fatty liver.', unit: 'U/L', optimalLow: 8, optimalHigh: 40, scaleLow: 0, scaleHigh: 80, values: [30, 33, 37, 41], areas: [{ area: 'liver', strength: 8 }, { area: 'longevity', strength: 4 }] },
    { id: 'tg', name: 'Triglycerides', description: 'Fat in your blood, raised by sugar, alcohol and inactivity.', unit: 'mg/dL', optimalLow: null, optimalHigh: 100, scaleLow: 0, scaleHigh: 250, values: [118, 131, 149, 168], areas: [{ area: 'liver', strength: 7 }, { area: 'metabolic', strength: 8 }] },
    { id: 'apob', name: 'ApoB', description: 'Counts the particles that carry cholesterol into artery walls.', unit: 'mg/dL', optimalLow: null, optimalHigh: 80, scaleLow: 40, scaleHigh: 160, values: [91, 93, 95, 98], areas: [{ area: 'heart', strength: 9 }] },
    { id: 'ldl', name: 'LDL-C', description: 'Cholesterol carried by LDL, often called bad cholesterol.', unit: 'mg/dL', optimalLow: null, optimalHigh: 100, scaleLow: 40, scaleHigh: 200, values: [114, 116, 119, 121], areas: [{ area: 'heart', strength: 8 }] },
    { id: 'egfr', name: 'eGFR', description: 'How well your kidneys filter blood.', unit: 'mL/min', optimalLow: 90, optimalHigh: 130, scaleLow: 40, scaleHigh: 140, values: [84, 85, 86, 88], areas: [{ area: 'kidney', strength: 10 }] },
    { id: 'creatinine', name: 'Creatinine', description: 'A muscle waste product your kidneys clear.', unit: 'mg/dL', optimalLow: 0.7, optimalHigh: 1.1, scaleLow: 0.4, scaleHigh: 1.6, values: [1.18, 1.16, 1.14, 1.12], areas: [{ area: 'kidney', strength: 9 }] },
    { id: 'omega3', name: 'Omega-3 index', description: 'Share of omega-3 fats in your red blood cells.', unit: '%', optimalLow: 8, optimalHigh: 12, scaleLow: 2, scaleHigh: 12, values: [6.9, 7.2, 7.5, 7.8], areas: [{ area: 'brain', strength: 6 }, { area: 'heart', strength: 4 }] },
    { id: 'hscrp', name: 'hs-CRP', description: 'A sensitive marker of inflammation in the body.', unit: 'mg/L', optimalLow: null, optimalHigh: 1, scaleLow: 0, scaleHigh: 5, values: [1.6, 1.2, 1.0, 0.8], areas: [{ area: 'inflammation', strength: 10 }, { area: 'heart', strength: 6 }] },
    { id: 'hba1c', name: 'HbA1c', description: 'Your average blood sugar over about three months.', unit: '%', optimalLow: 4, optimalHigh: 5.6, scaleLow: 4, scaleHigh: 7, values: [5.4, 5.3, 5.3, 5.3], areas: [{ area: 'metabolic', strength: 9 }, { area: 'longevity', strength: 8 }] },
    { id: 'glucose', name: 'Fasting glucose', description: 'Blood sugar after not eating for 8 hours or more.', unit: 'mg/dL', optimalLow: 70, optimalHigh: 99, scaleLow: 60, scaleHigh: 130, values: [96, 93, 95, 94], areas: [{ area: 'metabolic', strength: 9 }] },
    { id: 'homocysteine', name: 'Homocysteine', description: 'An amino acid linked to B-vitamin status and blood vessels.', unit: 'µmol/L', optimalLow: null, optimalHigh: 10, scaleLow: 4, scaleHigh: 20, values: [9.1, 8.8, 8.4, 8.2], areas: [{ area: 'brain', strength: 8 }] },
    { id: 'hemoglobin', name: 'Hemoglobin', description: 'The protein in red blood cells that carries oxygen.', unit: 'g/dL', optimalLow: 13.5, optimalHigh: 17.5, scaleLow: 11, scaleHigh: 19, values: [14.8, 14.9, 15, 15.1], areas: [{ area: 'lung', strength: 8 }] },
    { id: 'rdw', name: 'RDW', description: 'How much your red blood cells differ in size.', unit: '%', optimalLow: 11.5, optimalHigh: 14.5, scaleLow: 10, scaleHigh: 18, values: [13.3, 13.2, 13.2, 13.1], areas: [{ area: 'longevity', strength: 6 }, { area: 'lung', strength: 4 }] },
    { id: 'albumin', name: 'Albumin', description: 'The main protein your liver makes.', unit: 'g/dL', optimalLow: 3.8, optimalHigh: 5, scaleLow: 3, scaleHigh: 6, values: [4.5, 4.5, 4.6, 4.6], areas: [{ area: 'liver', strength: 4 }, { area: 'longevity', strength: 3 }] },
    { id: 'cystatinc', name: 'Cystatin C', description: 'A protein your kidneys filter out of the blood.', unit: 'mg/L', optimalLow: 0.6, optimalHigh: 1, scaleLow: 0.4, scaleHigh: 1.6, values: [0.98, 0.97, 0.95, 0.94], areas: [{ area: 'kidney', strength: 6 }] },
    { id: 'bun', name: 'BUN', description: 'A waste product from protein that your kidneys clear.', unit: 'mg/dL', optimalLow: 7, optimalHigh: 20, scaleLow: 0, scaleHigh: 40, values: [16, 15, 15, 14], areas: [{ area: 'kidney', strength: 4 }] },
    { id: 'hdl', name: 'HDL-C', description: 'Cholesterol carried by HDL, often called good cholesterol.', unit: 'mg/dL', optimalLow: 40, optimalHigh: 90, scaleLow: 20, scaleHigh: 100, values: [49, 51, 52, 54], areas: [{ area: 'heart', strength: 7 }, { area: 'metabolic', strength: 5 }] },
    { id: 'b12', name: 'Vitamin B12', description: 'A vitamin your nerves and red blood cells need.', unit: 'pg/mL', optimalLow: 400, optimalHigh: 900, scaleLow: 200, scaleHigh: 1100, values: [540, 565, 590, 612], areas: [{ area: 'brain', strength: 6 }] },
    { id: 'wbc', name: 'White cells', description: 'Immune cells that rise with infection or inflammation.', unit: 'K/µL', optimalLow: 4, optimalHigh: 10, scaleLow: 2, scaleHigh: 14, values: [5.8, 5.6, 5.5, 5.4], areas: [{ area: 'inflammation', strength: 6 }] },
    { id: 'ferritin', name: 'Ferritin', description: 'The protein that stores iron in your body.', unit: 'ng/mL', optimalLow: 30, optimalHigh: 300, scaleLow: 0, scaleHigh: 400, values: [96, 101, 106, 110], areas: [{ area: 'inflammation', strength: 4 }] },
  ],
  summary: {
    focusArea: 'liver',
    headline: 'Liver slipped to 181. Zone 2 is your lever this month.',
    moved: [
      { area: 'liver', why: 'ALT and triglycerides rose' },
      { area: 'kidney', why: 'eGFR up for the third test in a row' },
    ],
    coaching: { area: 'liver', planItem: 'zone2', reason: "It's the habit most linked to lower ALT, and your next draw is Jan 12." },
    scoresNote:
      'Each line runs from your score to your potential, the score that area would reach if every out-of-range biomarker were optimal. A longer line means more room to gain. Liver has the most.',
    ageNote:
      'VOLO Age is how old each system looks from your blood, measured against people of known age. Liver reads 4.8 years older than you, so that is where you have the most to gain.',
    biggestLever:
      'Liver reads 41.8, the only area over 3 years older than you. Bringing ALT into range is the change most likely to lower your VOLO Age on Jan 12.',
    firstInsight:
      'First insight: your Zone 2 minutes rose 40% since August, over the same months your Lung score climbed 12 points.',
  },
  plan: {
    stepGoal: 8000,
    sleepGoalMinutes: 480,
    restingHrReference: 60,
    items: [
      { id: 'zone2', name: 'Zone 2 cardio', areas: ['liver', 'metabolic'], goal: 150, unit: 'min' },
      { id: 'strength', name: 'Strength', areas: ['longevity', 'metabolic'], goal: 2, unit: 'sessions' },
      { id: 'intervals', name: 'Intervals', areas: ['heart', 'lung'], goal: 1, unit: 'sessions' },
    ],
    metricLinks: { steps: [], heart: ['heart', 'lung'], sleep: ['brain'] },
  },
};

const outOfRange = (i: number) =>
  FIXTURE.markers.filter((m) => {
    const v = m.values[i];
    return v < (m.optimalLow ?? -Infinity) || v > m.optimalHigh;
  }).length;

test('AC 8 FIXTURE deep-equals the literal plan tables', () => {
  expect(FIXTURE).toEqual(EXPECTED);
});

test('AC 8 FIXTURE survives the parse path unchanged', () => {
  expect(parseLabsReport(JSON.stringify(FIXTURE))).toEqual(FIXTURE);
});

test('u4 AC 2 every driver has a marker with its unit and latest value', () => {
  for (const area of FIXTURE.areas) {
    for (const driver of area.drivers) {
      const marker = FIXTURE.markers.find((m) => m.name === driver.marker);
      expect([driver.marker, marker?.unit, marker?.values.at(-1)]).toEqual([driver.marker, driver.unit, driver.value]);
    }
  }
});

test('AC 8 out-of-range counts are 8 at Nov and 7 at Aug', () => {
  expect(outOfRange(3)).toBe(8);
  expect(outOfRange(2)).toBe(7);
});

test('AC 8 Aug scores in radar order', () => {
  expect(FIXTURE.areas.map((a) => a.scores[2])).toEqual([205, 208, 214, 242, 241, 204, 186, 192]);
});

test('AC 8 scoresNote and ageNote agree with the data', () => {
  const byGap = [...FIXTURE.areas].sort((a, b) => b.potential - b.scores[3] - (a.potential - a.scores[3]));
  expect(byGap[0].id).toBe('liver');
  expect(byGap[0].potential - byGap[0].scores[3]).toBe(75);
  expect(FIXTURE.summary.scoresNote).toContain('Liver has the most');
  const oldest = [...FIXTURE.areas].sort((a, b) => b.bioAge - a.bioAge)[0];
  expect(oldest.id).toBe('liver');
  expect(Math.round((oldest.bioAge - FIXTURE.profile.chronologicalAge) * 10) / 10).toBe(4.8);
  expect(FIXTURE.summary.ageNote).toContain('4.8 years older');
});

test('u2 AC 6 every demo claim sits once in FIXTURE and has a neutral text', () => {
  const actions: string[] = FIXTURE.areas.flatMap((a) => a.actions);
  for (const claim of Object.values(DEMO_ACTIONS)) {
    expect(actions.filter((a) => a === claim)).toHaveLength(1);
    expect(neutralAction(claim)).not.toBe(claim);
  }
  for (const action of actions.map(neutralAction)) {
    expect(action).not.toMatch(/this week|rising cardio|your daily walks|your eGFR gains/i);
  }
  expect(neutralAction('Server text.')).toBe('Server text.');
  expect(isDemoModel(FIXTURE.model)).toBe(true);
  expect(isDemoModel({ ...DEMO_MODEL, version: '1.3' })).toBe(false);
});
