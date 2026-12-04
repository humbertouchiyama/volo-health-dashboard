import { resolveScenario } from '../scenario';

test.each([
  ['today', { network: 'online' }],
  ['today-loading', { network: 'online', labs: 'pending' }],
  ['today-offline', { network: 'offline', labs: 'seeded', health: 'earlyMorning' }],
])('u8 AC 16 the %s state opens Today with its flags', (name, flags) => {
  expect(resolveScenario(name, true)).toEqual({ route: '/', flags });
});
