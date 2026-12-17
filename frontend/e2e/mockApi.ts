import type { Page, Route } from '@playwright/test';

export const API = 'https://api.test';

export type Status = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'LIMIT_REACHED';

interface LogEntry {
  viewedAt: string;
  ip: string;
  userAgent: string;
  result: 'OK' | Exclude<Status, 'ACTIVE'>;
}

interface StoredShare {
  blob: Uint8Array;
  iv: string;
  fields: Record<string, string>;
  status: Status;
  manageToken: string;
  viewCount: number;
  logs: LogEntry[];
  /** Expiry reported by the status endpoint (default: 24 h from the request). */
  expiresAt?: string;
}

/**
 * In-memory stand-in for the backend. Records exactly what the browser uploads so tests can
 * decrypt it and inspect the bytes the real server would store.
 */
export class MockApi {
  readonly shares = new Map<string, StoredShare>();
  openCalls = 0;
  statusCalls = 0;
  /** Delay before answering POST /api/shares (lets tests observe the upload step). */
  uploadDelayMs = 0;
  /** If set, POST /api/shares answers with this HTTP status instead of creating a share. */
  failUploadWith: number | null = null;
  /** If set, GET /api/s/{id} answers with this HTTP status. */
  failStatusWith: number | null = null;
  /** Retry-After sent with failStatusWith (like the real backend's 429). */
  retryAfter: string | null = null;
  /** Whether Retry-After is listed in Access-Control-Expose-Headers (the real backend does). */
  exposeRetryAfter = true;
  /** Delay before answering POST /api/s/{id}/open. */
  openDelayMs = 0;
  /** Every request the page sent to the API: URL, headers and body as latin1 text. */
  readonly requestLog: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  private nextId = 1;

  static async install(page: Page): Promise<MockApi> {
    const api = new MockApi();
    await page.route(`${API}/**`, (route) => api.handle(route));
    return api;
  }

  /** Adds a share directly (for viewer tests that do not go through the create page). */
  seed(id: string, share: Pick<StoredShare, 'blob' | 'iv'> & Partial<StoredShare>): void {
    this.shares.set(id, { fields: {}, status: 'ACTIVE', manageToken: 'tok-' + id, viewCount: 0, logs: [], ...share });
  }

  manageCalls = 0;

  async handle(route: Route): Promise<void> {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    this.requestLog.push({ url: req.url(), headers: req.headers(), body: req.postDataBuffer()?.toString('latin1') ?? '' });
    const reply = (status: number, body?: unknown, extra: Record<string, string> = {}) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          ...extra,
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type, X-Manage-Token',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Cache-Control': 'no-store',
        },
        body: body === undefined ? '' : JSON.stringify(body),
      });

    if (method === 'OPTIONS') return reply(200);

    if (method === 'POST' && path === '/api/shares') {
      if (this.uploadDelayMs) await new Promise((r) => setTimeout(r, this.uploadDelayMs));
      if (this.failUploadWith) return reply(this.failUploadWith, { error: 'INTERNAL_ERROR', message: 'Unexpected error' });
      const form = await new Response(req.postDataBuffer() as BodyInit | null, {
        headers: { 'content-type': req.headers()['content-type'] },
      }).formData();
      const blob = new Uint8Array(await (form.get('blob') as Blob).arrayBuffer());
      const fields = Object.fromEntries([...form].filter(([k]) => k !== 'blob').map(([k, v]) => [k, String(v)]));
      const id = `00000000-0000-4000-8000-${String(this.nextId++).padStart(12, '0')}`;
      this.shares.set(id, { blob, iv: fields.iv, fields, status: 'ACTIVE', manageToken: 'tok-' + id, viewCount: 0, logs: [] });
      return reply(201, { id, manageToken: 'tok-' + id, expiresAt: fields.expiresAt });
    }

    const m = /^\/api\/s\/([^/]+)(\/open)?$/.exec(path);
    if (m) {
      const share = this.shares.get(m[1]);
      const expiresAt = share?.expiresAt ?? new Date(Date.now() + 86_400_000).toISOString();
      if (method === 'GET' && !m[2]) {
        this.statusCalls++;
        if (this.failStatusWith) {
          const extra: Record<string, string> = {};
          if (this.retryAfter) extra['Retry-After'] = this.retryAfter;
          if (this.exposeRetryAfter) extra['Access-Control-Expose-Headers'] = 'Retry-After';
          return reply(this.failStatusWith, { error: 'RATE_LIMITED', message: 'Too many requests. Try again in 20 s.' }, extra);
        }
        return share ? reply(200, { status: share.status, expiresAt }) : reply(404, { status: 'NOT_FOUND', expiresAt: null });
      }
      if (method === 'POST' && m[2]) {
        this.openCalls++;
        if (this.openDelayMs) await new Promise((r) => setTimeout(r, this.openDelayMs));
        if (!share) return reply(404, { status: 'NOT_FOUND' });
        const log = (result: LogEntry['result']) =>
          share.logs.unshift({ viewedAt: new Date().toISOString(), ip: '203.0.113.7', userAgent: req.headers()['user-agent'] ?? '', result });
        if (share.status !== 'ACTIVE') {
          log(share.status);
          return reply(410, { status: share.status });
        }
        share.viewCount++;
        log('OK');
        return reply(200, { iv: share.iv, blob: Buffer.from(share.blob).toString('base64') });
      }
    }
    const manage = /^\/api\/shares\/([^/]+)$/.exec(path);
    if (manage && (method === 'GET' || method === 'DELETE')) {
      this.manageCalls++;
      const share = this.shares.get(manage[1]);
      if (!share || req.headers()['x-manage-token'] !== share.manageToken) {
        return reply(404, { error: 'NOT_FOUND', message: 'Share not found' });
      }
      if (method === 'DELETE') {
        share.status = 'REVOKED';
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      return reply(200, {
        id: manage[1], status: share.status, expiresAt: share.fields.expiresAt ?? new Date(Date.now() + 864e5).toISOString(),
        maxViews: share.fields.maxViews ? Number(share.fields.maxViews) : null, viewCount: share.viewCount,
        createdAt: new Date().toISOString(), revokedAt: share.status === 'REVOKED' ? new Date().toISOString() : null,
        recipient: share.fields.recipient ?? 'R', purpose: share.fields.purpose ?? 'P', logs: share.logs,
      });
    }
    return reply(404, { error: 'NOT_FOUND', message: 'Not found' });
  }
}
