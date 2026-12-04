// Age difference shared by Scores and VOLO Age (spec u10).
export const AGE_COLOR = { younger: '#7FB8FF', older: '#F5B661' } as const;
export const ageDelta = (bioAge: number, age: number) => Math.round((bioAge - age) * 10) / 10;
export function signedTenth(n: number): string {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? '0.0' : `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}`;
}
