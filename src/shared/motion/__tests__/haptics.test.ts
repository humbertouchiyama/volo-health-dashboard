import { requireOptionalNativeModule } from 'expo';
import { performAndroidHapticsAsync, selectionAsync } from 'expo-haptics';
import { Platform } from 'react-native';

import { haptics } from '../haptics';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('expo-haptics', () => ({
  AndroidHaptics: { Virtual_Key: 'virtual-key', Clock_Tick: 'clock-tick' },
  performAndroidHapticsAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
}));

const lookup = requireOptionalNativeModule as jest.Mock;
const android = performAndroidHapticsAsync as jest.Mock;
const select = selectionAsync as jest.Mock;

let os: jest.ReplaceProperty<typeof Platform.OS> | undefined;
const setOS = (value: typeof Platform.OS) => {
  os?.restore();
  os = jest.replaceProperty(Platform, 'OS', value);
};

beforeEach(() => {
  jest.clearAllMocks();
  lookup.mockReturnValue({});
});

afterEach(() => {
  os?.restore();
  os = undefined;
});

describe('haptics', () => {
  it('android tab and marker', () => {
    setOS('android');
    haptics.tab();
    expect(android).toHaveBeenLastCalledWith('virtual-key');
    haptics.marker();
    expect(android).toHaveBeenLastCalledWith('clock-tick');
    expect(android).toHaveBeenCalledTimes(2);
    expect(select).not.toHaveBeenCalled();
  });

  it('ios tab and marker', () => {
    setOS('ios');
    haptics.tab();
    expect(select).toHaveBeenCalledTimes(1);
    haptics.marker();
    expect(select).toHaveBeenCalledTimes(2);
    expect(android).not.toHaveBeenCalled();
  });

  it('web does nothing', () => {
    setOS('web');
    haptics.tab();
    haptics.marker();
    expect(android).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it('no native module', () => {
    setOS('ios');
    lookup.mockReturnValue(null);
    expect(() => haptics.tab()).not.toThrow();
    expect(() => haptics.marker()).not.toThrow();
    expect(android).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it('lookup throws', () => {
    setOS('android');
    lookup.mockImplementation(() => {
      throw new TypeError('no stack');
    });
    expect(() => haptics.tab()).not.toThrow();
    expect(android).not.toHaveBeenCalled();
  });

  it('rejection is swallowed', () => {
    setOS('ios');
    const caught = jest.fn();
    select.mockReturnValueOnce({ then: jest.fn(), catch: caught } as never);
    haptics.tab();
    expect(caught).toHaveBeenCalledWith(expect.any(Function));
    expect(() => caught.mock.calls[0][0](new Error('x'))).not.toThrow();

    setOS('android');
    const caughtAndroid = jest.fn();
    android.mockReturnValueOnce({ then: jest.fn(), catch: caughtAndroid } as never);
    haptics.marker();
    expect(caughtAndroid).toHaveBeenCalledWith(expect.any(Function));
    expect(() => caughtAndroid.mock.calls[0][0](new Error('x'))).not.toThrow();
  });

  it('imports with the real module absent', () => {
    jest.isolateModules(() => {
      jest.unmock('expo-haptics');
      jest.doMock('expo', () => ({
        Platform: { OS: 'ios' },
        UnavailabilityError: class extends Error {},
        requireOptionalNativeModule: () => null,
      }));
      let fresh: typeof import('../haptics') | undefined;
      expect(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        fresh = require('../haptics');
      }).not.toThrow();
      expect(() => fresh!.haptics.marker()).not.toThrow();
      expect(() => fresh!.haptics.tab()).not.toThrow();
    });
  });
});
