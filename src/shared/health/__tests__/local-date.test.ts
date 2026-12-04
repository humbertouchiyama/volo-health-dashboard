import { formatDayMonth, parseLocalDate, weekday } from '../local-date';

test('AC 5 weekday and day label read a local date across a month boundary', () => {
  expect([weekday('2026-11-30'), weekday('2026-12-01')]).toEqual(['Mon', 'Tue']);
  expect([formatDayMonth('2026-11-30'), formatDayMonth('2026-12-01')]).toEqual(['30 Nov', '1 Dec']);
});

test.each(['2026-02-30', '2026-12-01T00:00:00Z', ''])('AC 5 %p is not a local date', (value) => {
  expect(() => parseLocalDate(value)).toThrow('Expected a local date as YYYY-MM-DD.');
});
