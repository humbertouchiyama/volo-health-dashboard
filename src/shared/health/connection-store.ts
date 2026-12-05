import * as SecureStore from 'expo-secure-store';

export type ConnectionState = { stopped: boolean; pastDataAsked: boolean };
export type ConnectionStore = { read(): Promise<ConnectionState>; write(state: ConnectionState): Promise<void> };

export const DEFAULT_CONNECTION: ConnectionState = Object.freeze({ stopped: false, pastDataAsked: false });

const KEY = 'health-connection';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

const copy = ({ stopped, pastDataAsked }: ConnectionState): ConnectionState => ({ stopped, pastDataAsked });

// Malformed or missing reads as the default; SecureStore errors reject (u7 AC 14).
function parse(raw: string | null): ConnectionState {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (value && typeof value === 'object') {
      const { stopped, pastDataAsked } = value as Record<string, unknown>;
      if (typeof stopped === 'boolean' && typeof pastDataAsked === 'boolean') return { stopped, pastDataAsked };
    }
    return copy(DEFAULT_CONNECTION);
  } catch {
    return copy(DEFAULT_CONNECTION);
  }
}

export function secureConnectionStore(): ConnectionStore {
  return {
    read: async () => parse(await SecureStore.getItemAsync(KEY, OPTIONS)),
    write: (state) => SecureStore.setItemAsync(KEY, JSON.stringify(copy(state)), OPTIONS),
  };
}

export function memoryConnectionStore(initial: Partial<ConnectionState> = {}): ConnectionStore {
  let state = copy({ ...DEFAULT_CONNECTION, ...initial });
  return {
    read: async () => copy(state),
    write: async (next) => {
      state = copy(next);
    },
  };
}
