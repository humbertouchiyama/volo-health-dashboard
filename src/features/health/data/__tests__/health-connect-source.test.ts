import type { AggregationGroupResult } from 'react-native-health-connect';

import { toStepDays } from '../health-connect-mapper';
import { HealthSourceError } from '../health-repository';

const b = (day: string, count: number, origins: string[] = ['com.app']): AggregationGroupResult<'Steps'> => ({
  startTime: `${day}T00:00`,
  endTime: `${day}T23:59`,
  result: { COUNT_TOTAL: count, dataOrigins: origins },
});

const dates = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];

describe('toStepDays', () => {
  test('fills missing days with 0 and keeps date order', () => {
    const out = toStepDays([b('2026-12-03', 6482), b('2026-11-27', 7421)], dates);
    expect(out.map((d) => d.count)).toEqual([7421, 0, 0, 0, 0, 0, 6482]);
    expect(out.map((d) => d.date)).toEqual(dates);
    expect(out[1].hasData).toBe(false);
  });

  test('empty origins is no data; float counts round; outside buckets ignored', () => {
    const out = toStepDays([b('2026-12-02', 0, []), b('2026-12-03', 6482.0), b('2026-12-04', 99)], dates);
    expect(out[5]).toEqual({ date: '2026-12-02', count: 0, hasData: false });
    expect(out[6]).toEqual({ date: '2026-12-03', count: 6482, hasData: true });
    expect(toStepDays([b('2026-12-03', 6481.6)], dates)[6].count).toBe(6482);
  });

  test('HealthSourceError carries reason and safe message', () => {
    const e = new HealthSourceError('notInstalled');
    expect(e).toBeInstanceOf(Error);
    expect(e.reason).toBe('notInstalled');
    expect(e.message).toBe('Health Connect is not installed on this phone. Install it from the Play Store, then try again.');
    expect(new HealthSourceError('updateRequired').message).toBe(
      'Install or update Health Connect from the Play Store, then try again.',
    );
  });
});
