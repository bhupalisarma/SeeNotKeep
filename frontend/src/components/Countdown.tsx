import { useEffect } from 'react';
import { formatCountdown } from '../lib/format';
import { useNow } from './useNow';

/**
 * Expiry Countdown: text-only, 1 s tick. role="timer" is not announced on every tick.
 * onExpire fires once when the time runs out, so the page can re-check the real state
 * instead of trusting the clock.
 */
export function Countdown({ to, variant = 'long', className, onExpire }: {
  to: string;
  variant?: 'long' | 'short';
  className?: string;
  onExpire?: () => void;
}) {
  const now = useNow(1000);
  const text = formatCountdown(to, now, variant);
  const expired = text === 'EXPIRED';
  useEffect(() => {
    if (expired) onExpire?.();
  }, [expired, onExpire]);
  return (
    <span role="timer" className={className} data-testid="countdown">
      {text}
    </span>
  );
}
