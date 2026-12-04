import { useColorScheme } from 'react-native';

// Tokens from docs/mockup.html.
export const Colors = {
  light: {
    surface: '#FFFFFF',
    surface2: '#F3F7F8',
    fg: '#14282C',
    muted: '#566C71',
    line: '#D3DEE0',
    accent: '#0E7C86',
    accentInk: '#FFFFFF',
    accentSoft: '#D7EEF0',
    accentLight: '#75B3B9',
    warn: '#9A6410',
    crit: '#B3372B',
    critSoft: '#F8E1DE',
  },
  dark: {
    surface: '#132327',
    surface2: '#192D32',
    fg: '#E3EEEF',
    muted: '#92A9AD',
    line: '#25393D',
    accent: '#52C5CE',
    accentInk: '#062428',
    accentSoft: '#163A3F',
    accentLight: '#388188',
    warn: '#E0A84A',
    crit: '#F08A7E',
    critSoft: '#3A1F1C',
  },
} as const;

export function useColors() {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;
