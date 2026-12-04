export const DASH = '—';

const pad = (value: number) => String(value).padStart(2, '0');

export const thousands = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const hoursMinutes = (minutes: number) => `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;

export const orDash = (value: number | null, format: (value: number) => string = String) => (value === null ? DASH : format(value));

// Instants read as local wall time.
export function clockTime(instant: string): string {
  const date = new Date(instant);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
