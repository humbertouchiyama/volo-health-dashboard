import * as SecureStore from 'expo-secure-store';

import { DEFAULT_CONNECTION, memoryConnectionStore, secureConnectionStore } from '../connection-store';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7,
}));

beforeEach(() => {
  jest.mocked(SecureStore.getItemAsync).mockReset().mockResolvedValue(null);
  jest.mocked(SecureStore.setItemAsync).mockReset().mockResolvedValue(undefined);
});

describe('secureConnectionStore', () => {
  test('AC 14 secure write stores JSON under health-connection', async () => {
    await secureConnectionStore().write({ stopped: true, pastDataAsked: false });
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('health-connection', '{"stopped":true,"pastDataAsked":false}', {
      keychainAccessible: 7,
    });
  });

  test('AC 14 write keeps only the two booleans', async () => {
    await secureConnectionStore().write({ stopped: false, pastDataAsked: true, extra: 1 } as never);
    expect(jest.mocked(SecureStore.setItemAsync).mock.calls[0][1]).toBe('{"stopped":false,"pastDataAsked":true}');
  });

  test.each([[null], ['not json'], ['{"stopped":"yes"}'], ['{"stopped":true}'], ['null'], ['[true,true]']])(
    'AC 14 %p reads as default',
    async (raw) => {
      jest.mocked(SecureStore.getItemAsync).mockResolvedValue(raw);
      await expect(secureConnectionStore().read()).resolves.toEqual({ stopped: false, pastDataAsked: false });
    },
  );

  test('AC 14 a SecureStore read error rejects', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValue(new Error('keystore'));
    await expect(secureConnectionStore().read()).rejects.toThrow();
  });

  test('AC 14 a SecureStore write error rejects', async () => {
    jest.mocked(SecureStore.setItemAsync).mockRejectedValue(new Error('keystore'));
    await expect(secureConnectionStore().write({ stopped: true, pastDataAsked: false })).rejects.toThrow();
  });

  test('AC 14 a stored state round-trips', async () => {
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue('{"stopped":true,"pastDataAsked":true}');
    await expect(secureConnectionStore().read()).resolves.toEqual({ stopped: true, pastDataAsked: true });
    expect(SecureStore.getItemAsync).toHaveBeenCalledWith('health-connection', { keychainAccessible: 7 });
  });
});

describe('memoryConnectionStore', () => {
  test('memory store starts from initial and keeps writes', async () => {
    const store = memoryConnectionStore({ stopped: true });
    expect(await store.read()).toEqual({ stopped: true, pastDataAsked: false });
    await store.write({ stopped: false, pastDataAsked: true });
    expect(await store.read()).toEqual({ stopped: false, pastDataAsked: true });
  });

  test('memory store copies on read and write', async () => {
    const store = memoryConnectionStore();
    const state = await store.read();
    state.stopped = true;
    expect(await store.read()).toEqual(DEFAULT_CONNECTION);
    expect(DEFAULT_CONNECTION).toEqual({ stopped: false, pastDataAsked: false });
  });
});
