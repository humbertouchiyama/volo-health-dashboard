export type StepsDay = { date: string; count: number }; // date: local YYYY-MM-DD
export type HeartRateSample = { time: string; bpm: number }; // time: ISO 8601 instant
export type SleepStage = { kind: 'awake' | 'light' | 'deep' | 'rem' | 'unknown'; start: string; end: string };
export type SleepSession = { start: string; end: string; stages: SleepStage[] };
export type TodaySummary = {
  date: string;
  steps: number | null;
  stepsWeek: StepsDay[];
  heartRate: HeartRateSample[];
  sleep: SleepSession | null;
};
export type RepositoryResult<T> = { status: 'ok'; data: T } | { status: 'empty' } | { status: 'permissionDenied' };
