export type HeartRateSample = { time: string; bpm: number }; // time: ISO 8601 instant
export type SleepStage = { kind: 'awake' | 'light' | 'deep' | 'rem' | 'unknown'; start: string; end: string };
export type RepositoryResult<T> = { status: 'ok'; data: T } | { status: 'empty' } | { status: 'permissionDenied' };

// Platform-neutral contract (spec 04); dates are local YYYY-MM-DD, start/end/readAt are ISO instants.
export type HealthDataType = 'steps' | 'heartRate' | 'sleep' | 'workouts' | 'distance' | 'vo2Max';
export type HealthAccess =
  | { status: 'notInstalled' }
  | { status: 'updateRequired' }
  | { status: 'unsupported' } // iOS, no health store
  | { status: 'denied' }
  | { status: 'granted'; types: HealthDataType[] }; // at least one type, contract order
export type Zone2Band = { minBpm: number; maxBpm: number };
export type HeartDay = { lowBpm: number; highBpm: number; restingBpm: number | null };
export type ActivityDay = { date: string; steps: number | null; zone2Minutes: number | null; heart: HeartDay | null };
export type WorkoutKind = 'run' | 'ride' | 'walk' | 'hike' | 'swim' | 'strength' | 'interval' | 'yoga' | 'other';
export type Workout = {
  id: string;
  kind: WorkoutKind;
  title: string | null;
  date: string;
  start: string;
  end: string;
  minutes: number;
  distanceMeters: number | null;
  avgBpm: number | null;
  zone2Minutes: number | null;
  exerciseCount: number | null;
};
export type SleepSession = { start: string; end: string; minutes: number; stages: SleepStage[] };
export type Vo2MaxReading = { value: number; date: string };
export type HealthWeek = {
  today: string;
  readAt: string;
  days: ActivityDay[];
  sleep: SleepSession | null;
  workouts: Workout[];
  vo2Max: Vo2MaxReading | null;
  zone2Band: Zone2Band;
};
export type HealthWeekResult = { status: 'ok' | 'empty'; data: HealthWeek } | { status: 'permissionDenied' };
export type HistoryType = 'steps' | 'workouts' | 'heartRate' | 'sleep' | 'vo2Max';

export const HEALTH_DATA_TYPES: HealthDataType[] = ['steps', 'heartRate', 'sleep', 'workouts', 'distance', 'vo2Max'];
export const READ_FAILED = 'Something went wrong while reading your data.'; // AC 10
