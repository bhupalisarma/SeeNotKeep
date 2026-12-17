import { describe, expect, it } from 'vitest';

const NOW = new Date('2026-12-16T12:00:00Z');

describe('formatFileSize', () => {
  it('uses MB with one decimal above 1 MB, KB below', async () => {
    const { formatFileSize } = await import('./format');
    expect(formatFileSize(1.8 * 1024 * 1024)).toBe('1.8 MB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatFileSize(820 * 1024)).toBe('820 KB');
    expect(formatFileSize(10)).toBe('1 KB');
  });
});

describe('formatCountdown', () => {
  it('long form: D H M S, zero-padded, days only when present', async () => {
    const { formatCountdown } = await import('./format');
    const in_ = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
    expect(formatCountdown(in_(364 * 86_400_000 + 23 * 3_600_000 + 59 * 60_000 + 8_000), NOW)).toBe('364D 23H 59M 08S');
    expect(formatCountdown(in_(2 * 86_400_000 + 3 * 3_600_000 + 4 * 60_000 + 5_000), NOW)).toBe('2D 03H 04M 05S');
    expect(formatCountdown(in_(5 * 3_600_000 + 4 * 60_000 + 3_000), NOW)).toBe('05H 04M 03S');
    expect(formatCountdown(in_(999), NOW)).toBe('00H 00M 00S');
  });

  it('short form for list rows', async () => {
    const { formatCountdown } = await import('./format');
    const in_ = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
    expect(formatCountdown(in_(86_400_000 + 23 * 3_600_000 + 5 * 60_000), NOW, 'short')).toBe('1D 23H');
    expect(formatCountdown(in_(5 * 3_600_000 + 4 * 60_000), NOW, 'short')).toBe('5H 04M');
    expect(formatCountdown(in_(12 * 60_000 + 30_000), NOW, 'short')).toBe('12M');
    expect(formatCountdown(in_(30_000), NOW, 'short')).toBe('<1M');
  });

  it('returns EXPIRED at or after expiry and for bad input', async () => {
    const { formatCountdown } = await import('./format');
    expect(formatCountdown(NOW.toISOString(), NOW)).toBe('EXPIRED');
    expect(formatCountdown(new Date(NOW.getTime() - 1).toISOString(), NOW, 'short')).toBe('EXPIRED');
    expect(formatCountdown('nope', NOW)).toBe('EXPIRED');
  });
});

describe('formatViewCount', () => {
  it('shows used / limit, spelling out NO LIMIT for unlimited', async () => {
    const { formatViewCount } = await import('./format');
    expect(formatViewCount(0, 3)).toBe('0 / 3');
    expect(formatViewCount(2, null)).toBe('2 / NO LIMIT');
  });
});

describe('my links formatting', () => {
  it('restore summary omits zero parts after RESTORED', async () => {
    const { restoreSummary } = await import('./format');
    expect(restoreSummary(1, 2, 1)).toBe('RESTORED 1 · ALREADY HERE 2 · SKIPPED 1 INVALID');
    expect(restoreSummary(3, 0, 0)).toBe('RESTORED 3');
    expect(restoreSummary(0, 2, 0)).toBe('RESTORED 0 · ALREADY HERE 2');
  });

  it('describes common user agents', async () => {
    const { describeUserAgent } = await import('./format');
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome · Windows');
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge · Windows');
    expect(describeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari · iOS');
    expect(describeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1')).toBe('Chrome · iOS');
    expect(describeUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox · macOS');
    expect(describeUserAgent('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet · Android');
    expect(describeUserAgent('curl/8.5.0')).toBe('curl/8.5.0');
    expect(describeUserAgent('')).toBe('—');
    expect(describeUserAgent(null)).toBe('—');
  });

  it('formats log times in local time', async () => {
    const { formatLogTime } = await import('./format');
    expect(formatLogTime(new Date(2026, 11, 7, 9, 5).toISOString())).toBe('07 DEC 2026 09:05');
    expect(formatLogTime('bad')).toBe('—');
  });
});
