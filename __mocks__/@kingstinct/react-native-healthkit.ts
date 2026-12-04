// Jest stub: jest-expo resolves .ios.ts first; Nitro has no native side in tests (spec Design 3).
export const AuthorizationRequestStatus = { unknown: 0, shouldRequest: 1, unnecessary: 2 } as const;
export const isHealthDataAvailable = jest.fn(() => false);
export const requestAuthorization = jest.fn(async () => true);
export const getRequestStatusForAuthorization = jest.fn(async () => 1);
export const queryStatisticsCollectionForQuantity = jest.fn(async () => []);
export const queryQuantitySamples = jest.fn(async () => []);
export const queryCategorySamples = jest.fn(async () => []);
export const queryWorkoutSamples = jest.fn(async () => []);
