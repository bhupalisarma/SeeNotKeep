import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Icon } from './Icon';

const COPIED_MS = 1600;

/**
 * Icon Morph: Copy → Check + "Copied" for 1.6 s, then back. The two icons are stacked and
 * crossfade/scale (150 ms); with reduced motion they swap instantly.
 */
export function CopyButton({ text, onError, className, phoneLabel = 'Copy link' }: {
  text: string;
  onError: (message: string) => void;
  className?: string;
  phoneLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      onError('Copy failed. Select the link and copy it manually.');
    }
  }

  return (
    <>
      <button type="button" className={['btn', 'copy-btn', copied && 'is-copied', className].filter(Boolean).join(' ')} onClick={copy}>
        <span className="morph" aria-hidden="true">
          <Icon icon={Copy} size={16} className="morph__a" />
          <Icon icon={Check} size={16} className="morph__b" />
        </span>
        {copied ? (
          <span>Copied</span>
        ) : (
          <>
            <span className="hide-phone">Copy</span>
            <span className="show-phone">{phoneLabel}</span>
          </>
        )}
      </button>
      <span className="visually-hidden" aria-live="polite">{copied ? 'Link copied' : ''}</span>
    </>
  );
}
