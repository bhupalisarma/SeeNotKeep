import type * as React from 'react';
import type { ReactNode } from 'react';

/** Ivory document surface holding the watermarked image; an optional stamp overlaps its top-right corner. */
export function DocumentFrame({ children, stamp, className, label, transitionName }: {
  children: ReactNode;
  stamp?: ReactNode;
  className?: string;
  label?: string;
  /** view-transition-name, for the Shared Layout Transition between pages. */
  transitionName?: string;
}) {
  return (
    <figure
      className={['doc-frame', className].filter(Boolean).join(' ')}
      aria-label={label}
      style={transitionName ? ({ viewTransitionName: transitionName } as React.CSSProperties) : undefined}
    >
      <div className="doc-frame__surface">{children}</div>
      {stamp && <div className="doc-frame__stamp">{stamp}</div>}
    </figure>
  );
}
