import { labsReportSchema } from './schema';
import { LabsError, type LabsReport } from './types';

export interface TransportRequest {
  method: 'GET';
  url: string;
}
export interface TransportResponse {
  status: number;
  body: string;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export const FETCH_TIMEOUT_MS = 15_000;

// One GET per call, no retry (spec 06 AC 1).
export class LabsApiClient {
  constructor(
    readonly baseUrl: string,
    private transport: Transport,
  ) {}

  async getReport(): Promise<LabsReport> {
    let res: TransportResponse;
    try {
      res = await this.transport({ method: 'GET', url: `${this.baseUrl.replace(/\/$/, '')}/v1/report` });
    } catch (e) {
      throw e instanceof LabsError ? e : new LabsError('offline');
    }
    if (res.status < 200 || res.status > 299) throw new LabsError('server');
    return parseLabsReport(res.body);
  }
}

// Abort after 15 s or a network TypeError maps to offline (spec 06 AC 3).
export const fetchTransport: Transport = async ({ method, url }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    // no-store keeps the report out of the native HTTP disk cache, which is unencrypted.
    const res = await fetch(url, { method, headers: { 'Cache-Control': 'no-store' }, signal: controller.signal });
    return { status: res.status, body: await res.text() };
  } catch {
    throw new LabsError('offline');
  } finally {
    clearTimeout(timer);
  }
};

// Errors carry only the reason, never the body or a Zod issue (spec 06 AC 1, AC 2).
export function parseLabsReport(body: string): LabsReport {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new LabsError('invalid');
  }
  const result = labsReportSchema.safeParse(raw);
  if (!result.success) throw new LabsError('invalid');
  return result.data;
}
