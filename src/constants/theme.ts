// Tokens from the v2 design snapshot; accentLight and radarFill follow v3 (volo-v2-f1 u2 spec).
const palette = {
  surface: '#0A0A0C', surface2: '#16171A', fg: '#EDEDEF', muted: '#8B8D94',
  line: '#1F2024', lineStrong: '#2A2B30', textSoft: '#C9CACF', panel: '#141418',
  accent: '#A99EFF', accentInk: '#0A0A0C', accentSoft: '#1A182D', accentLight: '#6A5AE0', radarFill: '#7B6CF6',
  warn: '#F5B661', crit: '#FF8A73', critSoft: '#3A2A27',
  textBody: '#A3A5AC', onAccent: '#FFFFFF',
} as const;

export const Colors = { light: palette, dark: palette } as const;

export function useColors() {
  return Colors.dark;
}

export const StatusColors = {
  excellent: '#3DBE7A', good: '#C8EB8A', average: '#E4E4E7', marginal: '#F5B661', poor: '#FF8A73',
} as const;

export const Fonts = {
  extraLight: 'Outfit_200ExtraLight', light: 'Outfit_300Light', regular: 'Outfit_400Regular',
  medium: 'Outfit_500Medium', semiBold: 'Outfit_600SemiBold',
  mono: 'JetBrainsMono_400Regular', monoMedium: 'JetBrainsMono_500Medium',
} as const;
