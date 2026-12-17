import { describe, expect, it } from 'vitest';
import { customSettings, formatWatermarkDate, presetSettings, PRESETS, watermarkText } from './presets';

const NOW = new Date(2026, 11, 16, 10, 0, 0); // 16 Dec 2026, local time
const DAY = 86_400_000;
const preset = (id: string) => PRESETS.find((p) => p.id === id)!;

describe('presets', () => {
  it('maps each preset to expiry and view limit', () => {
    const landlord = presetSettings(preset('landlord'), NOW);
    expect(landlord.maxViews).toBeNull();
    expect(landlord.expiresAt).toEqual(new Date(2027, 11, 16, 10, 0, 0));

    expect(presetSettings(preset('airbnb'), NOW)).toEqual({ expiresAt: new Date(NOW.getTime() + 2 * DAY), maxViews: 3 });
    expect(presetSettings(preset('hotel'), NOW)).toEqual({ expiresAt: new Date(NOW.getTime() + DAY), maxViews: 3 });
    expect(presetSettings(preset('hr'), NOW)).toEqual({ expiresAt: new Date(NOW.getTime() + 30 * DAY), maxViews: 5 });
  });

  it('keeps every preset within the backend limit of 366 days', () => {
    const leapNow = new Date(2027, 2, 1); // a span crossing 29 Feb 2028
    for (const p of PRESETS) {
      const s = presetSettings(p, leapNow);
      expect(s.expiresAt.getTime() - leapNow.getTime()).toBeLessThanOrEqual(366 * DAY);
    }
  });
});

describe('custom settings', () => {
  it('expires at the end of the chosen day with the chosen limit', () => {
    expect(customSettings('2026-12-20', 4, NOW)).toEqual({ expiresAt: new Date(2026, 11, 20, 23, 59, 59), maxViews: 4 });
    expect(customSettings('2026-12-20', null, NOW)).toMatchObject({ maxViews: null });
  });

  it('clamps to one year ahead', () => {
    expect(customSettings('2027-12-16', null, NOW)).toEqual({ expiresAt: new Date(2027, 11, 16, 10, 0, 0), maxViews: null });
  });

  it('rejects past dates, bad input and view limits below 1', () => {
    expect(typeof customSettings('2026-12-15', null, NOW)).toBe('string');
    expect(typeof customSettings('', null, NOW)).toBe('string');
    expect(typeof customSettings('2026-12-20', 0, NOW)).toBe('string');
    expect(typeof customSettings('2026-12-20', 1.5, NOW)).toBe('string');
  });
});

describe('watermark text', () => {
  it('formats as dd-MMM-yyyy', () => {
    expect(formatWatermarkDate(new Date(2026, 2, 5))).toBe('05-Mar-2026');
    expect(watermarkText(' Asha ', 'Hotel check-in', new Date(2026, 11, 16))).toBe('For Asha · Hotel check-in · 16-Dec-2026');
  });
});

describe('access summary line', () => {
  it('maps each preset to its mono summary', async () => {
    const { accessSummary } = await import('./presets');
    expect(accessSummary(presetSettings(preset('airbnb'), NOW))).toBe('EXPIRES 18 DEC 2026 · 3 VIEWS');
    expect(accessSummary(presetSettings(preset('hotel'), NOW))).toBe('EXPIRES 17 DEC 2026 · 3 VIEWS');
    expect(accessSummary(presetSettings(preset('hr'), NOW))).toBe('EXPIRES 15 JAN 2027 · 5 VIEWS');
    expect(accessSummary(presetSettings(preset('landlord'), NOW))).toBe('EXPIRES 16 DEC 2027 · NO VIEW LIMIT');
  });

  it('handles custom settings, singular view and zero-padded days', async () => {
    const { accessSummary } = await import('./presets');
    const custom = customSettings('2027-03-05', 1, NOW);
    expect(typeof custom).not.toBe('string');
    expect(accessSummary(custom as Exclude<typeof custom, string>)).toBe('EXPIRES 05 MAR 2027 · 1 VIEW');
  });
});

describe('link-ready copy', () => {
  it('adapts to view limits and unlimited views', async () => {
    const { stopsWorkingText } = await import('./presets');
    const d = new Date(2026, 11, 19);
    expect(stopsWorkingText(3, d)).toBe('Send this link to them. It stops working after 3 views or on 19 Dec 2026, whichever comes first.');
    expect(stopsWorkingText(1, d)).toBe('Send this link to them. It stops working after 1 view or on 19 Dec 2026, whichever comes first.');
    expect(stopsWorkingText(null, d)).toBe('Send this link to them. It stops working on 19 Dec 2026.');
  });
});
