import { describe, expect, it } from 'vitest';
import vercel from '../../vercel.json' with { type: 'json' };

const csp = vercel.headers
  .find((h) => h.source === '/(.*)')!
  .headers.find((h) => h.key === 'Content-Security-Policy')!.value;
const directive = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' '));

describe('production CSP (vercel.json)', () => {
  it('connects only to the app itself and the Render API', () => {
    expect(directive('connect-src')).toBe("connect-src 'self' https://seenotkeep-api.onrender.com");
  });

  it('keeps the other strict directives', () => {
    expect(directive('script-src')).toBe("script-src 'self'");
    expect(directive('font-src')).toBe("font-src 'self'");
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
  });
});
