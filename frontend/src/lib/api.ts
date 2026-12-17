export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** For 429: seconds from Retry-After, when the browser lets us read it. */
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

export const RATE_LIMIT_TITLE = 'Too many attempts';

/**
 * Seconds to wait from a Retry-After value (delta-seconds or HTTP-date), or null if absent or
 * unreadable. Cross-origin, browsers only expose it if the API lists it in
 * Access-Control-Expose-Headers.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Math.max(1, Number(v));
  const at = Date.parse(v);
  return Number.isNaN(at) ? null : Math.max(1, Math.ceil((at - now) / 1000));
}

/** "Wait 20 seconds and try again." / "Wait 2 minutes and try again." / "Wait a minute and try again." */
export function rateLimitHint(seconds: number | null): string {
  if (seconds === null) return 'Wait a minute and try again.';
  if (seconds <= 90) return `Wait ${seconds} second${seconds === 1 ? '' : 's'} and try again.`;
  return `Wait ${Math.ceil(seconds / 60)} minutes and try again.`;
}

async function toApiError(res: Response): Promise<ApiError> {
  if (res.status === 429) {
    // Never show the server's raw rate-limit text.
    const seconds = parseRetryAfter(res.headers.get('Retry-After'));
    return new ApiError(429, 'RATE_LIMITED', `${RATE_LIMIT_TITLE}. ${rateLimitHint(seconds)}`, seconds);
  }
  let code = 'HTTP_' + res.status;
  let message = 'Request failed.';
  try {
    const body = await res.json();
    if (typeof body?.error === 'string') code = body.error;
    if (typeof body?.message === 'string' && res.status !== 500) message = body.message;
  } catch {
    /* non-JSON body */
  }
  return new ApiError(res.status, code, message);
}

export interface CreateShareRequest {
  ciphertext: Uint8Array;
  ivBase64: string;
  recipient: string;
  purpose: string;
  expiresAt: Date;
  maxViews: number | null;
}

export interface CreateShareResponse {
  id: string;
  manageToken: string;
  expiresAt: string;
}

export async function createShare(req: CreateShareRequest): Promise<CreateShareResponse> {
  const form = new FormData();
  form.append('blob', new Blob([req.ciphertext as BlobPart], { type: 'application/octet-stream' }), 'blob.bin');
  form.append('iv', req.ivBase64);
  form.append('recipient', req.recipient);
  form.append('purpose', req.purpose);
  form.append('expiresAt', req.expiresAt.toISOString());
  if (req.maxViews !== null) form.append('maxViews', String(req.maxViews));

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/shares`, { method: 'POST', body: form });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. If it was idle it may take up to a minute to wake up; try again.');
  }
  if (!res.ok) throw await toApiError(res);
  return res.json();
}

export type ShareStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'LIMIT_REACHED' | 'NOT_FOUND';
const TERMINAL: readonly ShareStatus[] = ['EXPIRED', 'REVOKED', 'LIMIT_REACHED', 'NOT_FOUND'];

function isShareStatus(v: unknown): v is ShareStatus {
  return v === 'ACTIVE' || (TERMINAL as readonly unknown[]).includes(v);
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. If it was idle it may take up to a minute to wake up; try again.');
  }
}

/** Reads the status body that 404/410 responses carry, if present. */
async function statusFromBody(res: Response): Promise<ShareStatus | null> {
  try {
    const body = await res.clone().json();
    return isShareStatus(body?.status) ? body.status : null;
  } catch {
    return null;
  }
}

export interface StatusResponse {
  status: ShareStatus;
  expiresAt: string | null;
}

/** Status check. Never counts a view. */
export async function getShareStatus(id: string): Promise<StatusResponse> {
  const res = await request(`/api/s/${encodeURIComponent(id)}`);
  if (res.ok || res.status === 404) {
    const body = await res.json().catch(() => null);
    if (isShareStatus(body?.status)) return { status: body.status, expiresAt: body.expiresAt ?? null };
    if (res.status === 404) return { status: 'NOT_FOUND', expiresAt: null };
  }
  throw await toApiError(res);
}

export type OpenResponse =
  | { ok: true; iv: string; blob: string }
  | { ok: false; status: Exclude<ShareStatus, 'ACTIVE'> };

/** Consumes one view. Call only on an explicit user action. */
export async function openShare(id: string): Promise<OpenResponse> {
  const res = await request(`/api/s/${encodeURIComponent(id)}/open`, { method: 'POST' });
  if (res.ok) {
    const body = await res.json();
    if (typeof body?.iv !== 'string' || typeof body?.blob !== 'string') throw new ApiError(res.status, 'BAD_RESPONSE', 'Unexpected server response.');
    return { ok: true, iv: body.iv, blob: body.blob };
  }
  if (res.status === 404 || res.status === 410) {
    const status = await statusFromBody(res);
    if (status && status !== 'ACTIVE') return { ok: false, status };
    if (res.status === 404) return { ok: false, status: 'NOT_FOUND' };
  }
  throw await toApiError(res);
}

export interface AccessLogEntry {
  viewedAt: string;
  ip: string | null;
  userAgent: string | null;
  result: 'OK' | 'EXPIRED' | 'REVOKED' | 'LIMIT_REACHED';
}

export interface ShareDetails {
  id: string;
  status: Exclude<ShareStatus, 'NOT_FOUND'>;
  expiresAt: string;
  maxViews: number | null;
  viewCount: number;
  createdAt: string;
  revokedAt: string | null;
  recipient: string;
  purpose: string;
  logs: AccessLogEntry[];
}

const MANAGE_HEADER = 'X-Manage-Token';

/** Owner view. Returns null when the share is gone or the token is wrong (both 404 by design). */
export async function getShareDetails(id: string, manageToken: string): Promise<ShareDetails | null> {
  const res = await request(`/api/shares/${encodeURIComponent(id)}`, { headers: { [MANAGE_HEADER]: manageToken } });
  if (res.status === 404) return null;
  if (!res.ok) throw await toApiError(res);
  return res.json();
}

/** Revokes a share. Returns false when the share is gone or the token is wrong. */
export async function revokeShare(id: string, manageToken: string): Promise<boolean> {
  const res = await request(`/api/shares/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { [MANAGE_HEADER]: manageToken } });
  if (res.status === 404) return false;
  if (!res.ok) throw await toApiError(res);
  return true;
}
