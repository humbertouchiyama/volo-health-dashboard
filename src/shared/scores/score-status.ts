import { Colors, StatusColors } from '@/constants/theme';
import type { ScoreStatus } from '@/shared/labs/types';
import { signedChange } from '@/shared/ui/format';

export type { AreaId, ScoreStatus } from '@/shared/labs/types';

export const STATUS_COLOR: Record<ScoreStatus, string> = StatusColors;

// Normal CDF approximation, spec u8 AC 2.
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

export function percentileForAge(score: number, mean = 200, sd = 22): number {
  if (!(sd > 0)) return score > mean ? 99 : score < mean ? 1 : 50;
  return Math.min(99, Math.max(1, Math.round(50 * (1 + erf((score - mean) / (sd * Math.SQRT2))))));
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'TH' : (['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH');
  return `${n}${suffix}`;
}

export function scoreChange(now: number, previous: number): { change: number; label: string; color: string } {
  const change = now - previous;
  const label = signedChange(change);
  if (change > 0) return { change, label, color: StatusColors.excellent };
  if (change < 0) return { change, label, color: StatusColors.poor };
  return { change: 0, label, color: Colors.dark.muted };
}
