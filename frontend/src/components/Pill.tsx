import type { ButtonHTMLAttributes } from 'react';

/** Toggle pill (e.g. access presets). Selection is exposed with aria-pressed. */
export function Pill({ selected, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }) {
  return (
    <button type="button" aria-pressed={selected} className={['pill', className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </button>
  );
}
