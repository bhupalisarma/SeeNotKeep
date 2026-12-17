import type { ReactNode } from 'react';

/**
 * Button to Progress. While busy the button keeps its size, turns --surface, shows the current
 * real step and a 3px amber bar scaled to `progress` (0..1). Uses aria-disabled (not disabled)
 * while busy so keyboard focus is not lost; the caller must ignore activations while busy.
 * The step is also announced through a polite live region.
 */
export function ProgressButton({ busy, stepLabel, progress, disabled, children }: {
  busy: boolean;
  stepLabel: string | null;
  progress: number;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="submit"
        className={['btn', 'btn--primary', 'btn--mobile-block', 'progress-btn', busy && 'is-busy'].filter(Boolean).join(' ')}
        disabled={disabled && !busy}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
      >
        <span className="progress-btn__label">{busy && stepLabel ? stepLabel : children}</span>
        <span className="progress-btn__bar" style={{ transform: `scaleX(${busy ? progress : 0})` }} aria-hidden="true" />
      </button>
      <p className="visually-hidden" aria-live="polite">{busy && stepLabel ? stepLabel : ''}</p>
    </>
  );
}
