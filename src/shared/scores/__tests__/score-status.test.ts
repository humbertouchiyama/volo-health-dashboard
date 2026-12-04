import { ordinal, percentileForAge, scoreChange, STATUS_COLOR } from '../score-status';

test('AC 1 status colors and change labels', () => {
  expect(Object.values(STATUS_COLOR)).toEqual(['#3DBE7A', '#C8EB8A', '#E4E4E7', '#F5B661', '#FF8A73']);
  expect([scoreChange(190, 186), scoreChange(181, 192), scoreChange(204, 204)].map((c) => c.label)).toEqual(['▲ 4', '▼ 11', '— 0']);
});

test('AC 1 change values and colors', () => {
  expect([scoreChange(190, 186), scoreChange(181, 192), scoreChange(204, 204)].map((c) => [c.change, c.color])).toEqual([
    [4, '#3DBE7A'],
    [-11, '#FF8A73'],
    [0, '#8B8D94'],
  ]);
});

test('AC 2 percentile and ordinal', () => {
  expect([181, 200, 245].map((s) => percentileForAge(s))).toEqual([19, 50, 98]);
  expect([1, 2, 3, 11, 12, 13, 22, 23].map(ordinal)).toEqual(['1ST', '2ND', '3RD', '11TH', '12TH', '13TH', '22ND', '23RD']);
});

test('AC 2 percentile is clamped to 1..99 and takes the peer group', () => {
  expect([percentileForAge(50), percentileForAge(400)]).toEqual([1, 99]);
  expect(percentileForAge(181, 181, 10)).toBe(50);
});

test('a peer sd of zero or below gives a percentile, not NaN', () => {
  expect([180, 200, 220].map((s) => percentileForAge(s, 200, 0))).toEqual([1, 50, 99]);
  expect(percentileForAge(220, 200, -5)).toBe(99);
});
