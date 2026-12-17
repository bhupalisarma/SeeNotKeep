import { Lock } from 'lucide-react';
import { Icon } from './Icon';

/** Decorative stand-in for the unopened document: a redacted ID card with a Lock seal. */
export function SealedPlaceholder() {
  return (
    <div className="sealed" aria-hidden="true">
      <div className="sealed__card">
        <div className="sealed__photo" />
        <div className="sealed__lines">
          <span style={{ width: '72%' }} />
          <span style={{ width: '48%' }} />
          <span style={{ width: '60%' }} />
          <span style={{ width: '36%' }} />
        </div>
        <div className="sealed__strip" />
      </div>
      <span className="sealed__seal">
        <Icon icon={Lock} size={20} />
      </span>
    </div>
  );
}
