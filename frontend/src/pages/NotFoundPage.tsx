import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';

export default function NotFoundPage() {
  return (
    <section className="viewer viewer--narrow viewer--unavailable" aria-labelledby="nf-title">
      <div className="viewer__visual">
        <Stamp tone="muted" impact>404 · No record</Stamp>
      </div>
      <div className="viewer__head">
        <h1 id="nf-title" className="h1-page">There’s no page here.</h1>
        <p className="body-2">
          If someone sent you a link, check that you copied all of it, including everything after the # sign.
        </p>
      </div>
      <Link to="/" className="text-link">
        Go to Create
        <Icon icon={ArrowRight} size={16} />
      </Link>
    </section>
  );
}
