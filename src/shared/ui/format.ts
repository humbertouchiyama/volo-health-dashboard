export const DASH = '—';

const pad = (value: number) => String(value).padStart(2, '0');

export const thousands = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const hoursMinutes = (minutes: number) => `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;

export const orDash = (value: number | null, format: (value: number) => string = String) => (value === null ? DASH : format(value));

export function wallTime(time: string): string {
  const [hours, minutes] = time.split(':');
  return `${Number(hours) % 12 || 12}:${minutes} ${Number(hours) < 12 ? 'AM' : 'PM'}`;
}

// Instants read as local wall time.
export function clockTime(instant: string): string {
  const date = new Date(instant);
  return wallTime(`${date.getHours()}:${pad(date.getMinutes())}`);
}

export function signedChange(n: number): string {
  if (n > 0) return `+${n}`;
  return n < 0 ? `−${Math.abs(n)}` : '±0';
}
