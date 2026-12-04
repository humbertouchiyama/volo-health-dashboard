import { AGE_COLOR, ageDelta, signedTenth } from '../age-delta';

test('the age difference rounds to one decimal', () => {
  expect(ageDelta(30.1, 37)).toBe(-6.9);
  expect(ageDelta(41.8, 37)).toBe(4.8);
  expect(ageDelta(37, 37)).toBe(0);
});

test('a signed tenth uses a plus, a true minus or nothing at zero', () => {
  expect(signedTenth(4.8)).toBe('+4.8');
  expect(signedTenth(-7.5)).toBe('−7.5');
  expect(signedTenth(-0.04)).toBe('0.0');
});

test('younger is blue and older is amber', () => {
  expect(AGE_COLOR).toEqual({ younger: '#7FB8FF', older: '#F5B661' });
});
