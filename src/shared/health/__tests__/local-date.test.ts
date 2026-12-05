/** @jest-environment ./jest/time-zone-environment.js */
import { formatDayMonth, formatWeekdayDate, monthShort, parseLocalDate, weekday } from '../local-date';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js
setTimeZone('America/Sao_Paulo'); // volo-c1 u1

test('AC 5 weekday and day label read a local date across a month boundary', () => {
  expect([weekday('2026-11-30'), weekday('2026-12-01')]).toEqual(['Mon', 'Tue']);
  expect([formatDayMonth('2026-11-30'), formatDayMonth('2026-12-01')]).toEqual(['Nov 30', 'Dec 1']);
});

test('AC 1 month and weekday date labels', () => {
  expect([monthShort('2026-12-01'), formatWeekdayDate('2026-12-03')]).toEqual(['Dec', 'Thu, Dec 3']);
  for (const format of [formatDayMonth, monthShort, formatWeekdayDate]) expect(() => format('2026-02-30')).toThrow('Expected a local date as YYYY-MM-DD.');
});

test('AC 9 a date-only value does not shift a day west of UTC', () => {
  expect(formatDayMonth('2026-12-01')).toBe('Dec 1');
});

test.each(['2026-02-30', '2026-12-01T00:00:00Z', ''])('AC 5 %p is not a local date', (value) => {
  expect(() => parseLocalDate(value)).toThrow('Expected a local date as YYYY-MM-DD.');
});
