import type { ReactNode } from 'react';

export type StampTone = 'accent' | 'muted' | 'danger';

/**
 * Rotated security stamp. Its text must always come from real state (API status, real expiry).
 * `impact` plays the entry animation once on mount; the resting style is the final state, so
 * with reduced motion (animations off) the stamp simply appears.
 */
export function Stamp({ tone, children, detail, impact = false, className }: {
  tone: StampTone;
  children: ReactNode;
  detail?: ReactNode;
  impact?: boolean;
  className?: string;
}) {
  return (
    <span className={['stamp', `stamp--${tone}`, impact && 'stamp--impact', className].filter(Boolean).join(' ')}>
      <span className="stamp__main">{children}</span>
      {detail && <span className="stamp__detail">{detail}</span>}
    </span>
  );
}
