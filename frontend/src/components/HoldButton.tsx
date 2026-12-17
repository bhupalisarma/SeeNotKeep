import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

export const HOLD_MS = 1200;

/**
 * Hold to Confirm. Press and hold (pointer) or hold Enter/Space (keyboard) for HOLD_MS; releasing
 * early cancels. The fill is a CSS transition on scaleX (linear HOLD_MS in, 150 ms back out); the
 * completion is driven by a timer, so with reduced motion (transitions off) the hold time is the
 * same and the fill simply jumps. A plain click does nothing.
 */
export function HoldButton({ label, ariaLabel, busyLabel, busy, onConfirm, className }: {
  label: string;
  ariaLabel: string;
  busyLabel: string;
  busy: boolean;
  onConfirm: () => void;
  className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hintId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);

  const start = () => {
    if (busy || holding) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  const cancel = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); // no click activation; key repeat is ignored by start()
    if (!e.repeat) start();
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') cancel();
  };

  return (
    <>
      <button
        type="button"
        className={['btn', 'btn--danger', 'hold-btn', holding && 'is-holding', className].filter(Boolean).join(' ')}
        aria-label={busy ? busyLabel : ariaLabel}
        aria-describedby={hintId}
        aria-disabled={busy || undefined}
        onPointerDown={onPointerDown}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={cancel}
        onContextMenu={(e) => e.preventDefault()} /* long-press menu on touch */
        data-testid="hold-revoke"
      >
        <span className="hold-btn__fill" aria-hidden="true" />
        <span className="hold-btn__label">{busy ? busyLabel : label}</span>
      </button>
      <span id={hintId} className="visually-hidden">
        Press and hold for about one second to confirm. Release early to cancel. This can’t be undone.
      </span>
    </>
  );
}
