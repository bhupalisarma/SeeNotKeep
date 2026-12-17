import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';

/** Label above a 48px input. */
export function TextField({ label, hint, id, className, ...input }: InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  hint?: ReactNode;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  return (
    <div className={['field', className].filter(Boolean).join(' ')}>
      <label className="field__label" htmlFor={inputId}>{label}</label>
      <input id={inputId} className="input" aria-describedby={hintId} {...input} />
      {hint && <p id={hintId} className="field__hint">{hint}</p>}
    </div>
  );
}
