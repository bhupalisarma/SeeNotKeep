export type PresetId = 'landlord' | 'airbnb' | 'hotel' | 'hr';

export interface Preset {
  id: PresetId;
  label: string;
  /** Exactly one of days / years is set. */
  days?: number;
  years?: number;
  maxViews: number | null;
}

export const PRESETS: readonly Preset[] = [
  { id: 'landlord', label: 'Landlord', years: 1, maxViews: null },
  { id: 'airbnb', label: 'Airbnb', days: 2, maxViews: 3 },
  { id: 'hotel', label: 'Hotel', days: 1, maxViews: 3 },
  { id: 'hr', label: 'HR / Job', days: 30, maxViews: 5 },
];

export interface LinkSettings {
  expiresAt: Date;
  maxViews: number | null;
}

/** Latest allowed expiry: one calendar year from now (backend allows up to 366 days). */
export function maxExpiry(now: Date): Date {
  const d = new Date(now);
  d.setFullYear(d.getFullYear() + 1);
  return d;
}

export function presetSettings(preset: Preset, now: Date): LinkSettings {
  const expiresAt = preset.years ? maxExpiry(now) : new Date(now.getTime() + (preset.days ?? 0) * 86_400_000);
  return { expiresAt, maxViews: preset.maxViews };
}

/**
 * Custom expiry: end of the chosen local day (yyyy-mm-dd), clamped to one year from now.
 * Returns an error string for past/invalid dates or a view limit below 1.
 */
export function customSettings(dateStr: string, maxViews: number | null, now: Date): LinkSettings | string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return 'Choose an expiry date.';
  const endOfDay = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  if (Number.isNaN(endOfDay.getTime()) || endOfDay.getTime() <= now.getTime()) return 'Expiry must be in the future.';
  const max = maxExpiry(now);
  if (maxViews !== null && (!Number.isInteger(maxViews) || maxViews < 1)) return 'View limit must be at least 1.';
  return { expiresAt: endOfDay > max ? max : endOfDay, maxViews };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** dd-MMM-yyyy in local time, e.g. 05-Mar-2026. */
export function formatWatermarkDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`;
}

/** yyyy-mm-dd in local time, for <input type="date"> bounds. */
export function toDateInputValue(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "For {recipient} · {purpose} · {dd-MMM-yyyy}"; blanks show as "…" in the live preview. */
export function watermarkText(recipient: string, purpose: string, date: Date): string {
  return `For ${recipient.trim() || '…'} · ${purpose.trim() || '…'} · ${formatWatermarkDate(date)}`;
}

/** "19 DEC 2026" (local time), for mono summary lines. */
export function formatExpiryShort(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
}

/**
 * Mono summary of the chosen access settings, from the real preset/custom logic:
 * "EXPIRES 19 DEC 2026 · 3 VIEWS", "EXPIRES 16 DEC 2027 · NO VIEW LIMIT".
 */
export function accessSummary(settings: LinkSettings): string {
  const views = settings.maxViews === null
    ? 'NO VIEW LIMIT'
    : `${settings.maxViews} VIEW${settings.maxViews === 1 ? '' : 'S'}`;
  return `EXPIRES ${formatExpiryShort(settings.expiresAt)} · ${views}`;
}

/** "16 Dec 2027" (local time), for body copy. */
export function formatDateHuman(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Link-ready body copy, adapted to unlimited views and singular. */
export function stopsWorkingText(maxViews: number | null, expiresAt: Date): string {
  const date = formatDateHuman(expiresAt);
  if (maxViews === null) return `Send this link to them. It stops working on ${date}.`;
  const views = `${maxViews} view${maxViews === 1 ? '' : 's'}`;
  return `Send this link to them. It stops working after ${views} or on ${date}, whichever comes first.`;
}
