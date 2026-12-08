import type { z } from 'zod';

import type {
  areaIdSchema,
  areaSchema,
  driverSchema,
  labTestSchema,
  labsReportSchema,
  markerSchema,
  planItemSchema,
  scoreStatusSchema,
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
