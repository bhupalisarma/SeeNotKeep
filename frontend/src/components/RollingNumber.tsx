import { useEffect, useRef, useState } from 'react';

/**
 * Rolling Numbers: when the value changes after the first render, the new value rolls up into
 * place (150 ms). The first value appears without motion; reduced motion disables the roll.
 */
export function RollingNumber({ value }: { value: number }) {
  const first = useRef(true);
  const [rolled, setRolled] = useState(false);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setRolled(true);
  }, [value]);
  return (
    <span className="roll">
      <span key={value} className={rolled ? 'roll__value is-rolling' : 'roll__value'} data-testid="views-used">
        {value}
      </span>
    </span>
  );
}
