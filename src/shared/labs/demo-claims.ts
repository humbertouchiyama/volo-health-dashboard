// Invented demo text, hidden on a real health source (spec volo-c1/02).
import type { LabsReport } from './types';

export const DEMO_MODEL = { name: 'JUPITER', version: '1.2', reference: 'UK Biobank' };

export const DEMO_ACTIONS = {
  lung: 'Up 12 points since February, in step with your rising cardio minutes.',
  kidney: 'Keep your daily walks. Steady low-intensity movement tracks with your eGFR gains over three tests.',
  liver: 'Zone 2 cardio, 150 min a week. The habit most linked to lowering ALT in people with your profile. You are at 95 this week.',
} as const;

const NEUTRAL = new Map<string, string>([
  [DEMO_ACTIONS.lung, 'Up 12 points since February.'],
  [DEMO_ACTIONS.kidney, 'A daily walk is a good habit. Steady low-intensity movement supports kidney health.'],
  [DEMO_ACTIONS.liver, 'Zone 2 cardio, 150 min a week. The habit most linked to lowering ALT in people with your profile.'],
]);

export const neutralAction = (action: string): string => NEUTRAL.get(action) ?? action;

export const isDemoModel = (model: LabsReport['model']): boolean =>
  model.name === DEMO_MODEL.name && model.version === DEMO_MODEL.version && model.reference === DEMO_MODEL.reference;
