/** "1.8 MB", "820 KB" (binary units, matching the 5 MB = 5 × 1024² upload limit). */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Splits a positive duration into whole days, hours, minutes, seconds. */
function parts(ms: number) {
  const total = Math.floor(ms / 1000);
  return { d: Math.floor(total / 86_400), h: Math.floor((total % 86_400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Mono countdown to an expiry. Long: "364D 23H 59M 08S" (days omitted under a day: "05H 04M 03S").
 * Short: "1D 23H", "5H 04M", "12M", "<1M". Returns "EXPIRED" once the time has passed.
 */
export function formatCountdown(expiresAt: string, now: Date, variant: 'long' | 'short' = 'long'): string {
  const ms = Date.parse(expiresAt) - now.getTime();
  if (Number.isNaN(ms) || ms <= 0) return 'EXPIRED';
  const { d, h, m, s } = parts(ms);
  if (variant === 'short') {
    if (d > 0) return `${d}D ${h}H`;
    if (h > 0) return `${h}H ${pad(m)}M`;
    return m > 0 ? `${m}M` : '<1M';
  }
  const hms = `${pad(h)}H ${pad(m)}M ${pad(s)}S`;
  return d > 0 ? `${d}D ${hms}` : hms;
}

/**
 * Mono views value: "0 / 3", or "2 / NO LIMIT" when unlimited. ("∞" is not in the self-hosted
 * IBM Plex Mono subsets, so unlimited is spelled out.)
 */
export function formatViewCount(used: number, maxViews: number | null): string {
  return `${used} / ${maxViews === null ? 'NO LIMIT' : maxViews}`;
}

/** Status column labels (mono, uppercased by CSS). */
export const STATUS_MONO: Record<string, string> = {
  ACTIVE: 'Active',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
  LIMIT_REACHED: 'Limit reached',
  NOT_FOUND: 'Not found',
};

/** Access-log result labels. Only OK is a successful view; the rest were blocked. */
export const LOG_RESULT: Record<string, { label: string; blocked: boolean }> = {
  OK: { label: 'Viewed', blocked: false },
  EXPIRED: { label: 'Blocked · expired', blocked: true },
  REVOKED: { label: 'Blocked · revoked', blocked: true },
  LIMIT_REACHED: { label: 'Blocked · limit reached', blocked: true },
};

/** "RESTORED 1 · ALREADY HERE 2 · SKIPPED 1 INVALID" (zero parts after the first are omitted). */
export function restoreSummary(added: number, alreadyHere: number, skipped: number): string {
  const parts = [`Restored ${added}`];
  if (alreadyHere > 0) parts.push(`Already here ${alreadyHere}`);
  if (skipped > 0) parts.push(`Skipped ${skipped} invalid`);
  return parts.join(' · ').toUpperCase();
}

/** "17 DEC 2026 14:32" in local time, for access-log entries. */
export function formatLogTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Short browser description from a User-Agent: "Chrome · Windows", "Safari · iOS".
 * Order matters: Edge and Opera also claim Chrome; Chrome also claims Safari.
 * Unknown agents fall back to the first 40 characters; empty gives "—".
 */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return '—';
  const browser =
    /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
      : /OPR\/|Opera/.test(ua) ? 'Opera'
        : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
          : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
            : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
              : /Safari\//.test(ua) && /Version\//.test(ua) ? 'Safari'
                : null;
  const os =
    /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Android/.test(ua) ? 'Android'
        : /Windows/.test(ua) ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
            : /CrOS/.test(ua) ? 'ChromeOS'
              : /Linux/.test(ua) ? 'Linux'
                : null;
  if (!browser) return ua.length > 40 ? ua.slice(0, 40) + '…' : ua;
  return os ? `${browser} · ${os}` : browser;
}
