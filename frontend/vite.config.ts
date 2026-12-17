import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import vercel from './vercel.json' with { type: 'json' };

// `vite preview` (used by the e2e tests) serves the same security headers as production on
// Vercel, so the tests run under the real Content-Security-Policy.
const productionHeaders: Record<string, string> = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)')!.headers.map((h) => [h.key, h.value]),
);

/** The only API origin the production CSP lets the app connect to (connect-src). */
const PRODUCTION_API_ORIGIN = 'https://seenotkeep-api.onrender.com';

// The e2e tests talk to a mock API on another origin (E2E_API_ORIGIN). Swap just that origin in
// connect-src; the rest of the policy is served exactly as in production.
function previewHeaders(): Record<string, string> {
  const testOrigin = process.env.E2E_API_ORIGIN;
  if (!testOrigin) return productionHeaders;
  const csp = productionHeaders['Content-Security-Policy'];
  if (!csp.includes(`connect-src 'self' ${PRODUCTION_API_ORIGIN};`)) {
    throw new Error('vercel.json connect-src no longer matches PRODUCTION_API_ORIGIN');
  }
  return {
    ...productionHeaders,
    'Content-Security-Policy': csp.replace(`connect-src 'self' ${PRODUCTION_API_ORIGIN};`, `connect-src 'self' ${testOrigin};`),
  };
}

/**
 * Adds <link rel="preload"> for the self-hosted fonts used above the fold, with their hashed
 * build names. React renders only after the JS bundle loads, so preloaded fonts are normally ready
 * by first paint and text does not shift when they swap in (layout shift). Build only.
 */
function preloadFonts(): Plugin {
  const wanted = /(space-grotesk-latin-(400|500|600)|ibm-plex-mono-latin-(400|500))-normal-[\w-]+\.woff2$/;
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml(_html, ctx) {
      return Object.keys(ctx.bundle ?? {})
        .filter((file) => wanted.test(file))
        .sort()
        .map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${file}`, crossorigin: '' },
          injectTo: 'head' as const,
        }));
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadFonts()],
  server: {
    // Projects on a Windows drive under WSL (/mnt/c/...) get no file-change events, so the dev
    // server would keep serving stale modules. VITE_POLL=1 switches the watcher to polling.
    watch: process.env.VITE_POLL
      ? { usePolling: true, interval: 300, ignored: ['**/e2e/.dist/**', '**/test-results/**', '**/playwright-report/**'] }
      : undefined,
  },
  preview: { headers: previewHeaders() },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
