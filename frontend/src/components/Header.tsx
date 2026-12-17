import { Link, NavLink, useLocation } from 'react-router';
import { Eye, Lock, X } from 'lucide-react';
import { Button } from './Button';
import { useHeaderClose } from './HeaderAction';
import { Icon } from './Icon';

export function Logo() {
  return (
    <Link to="/" className="logo">
      <span className="logo__mark"><Icon icon={Eye} size={16} /></span>
      <span className="logo__word">SeeNotKeep</span>
    </Link>
  );
}

const TABS = [
  { to: '/', label: 'Create' },
  { to: '/links', label: 'My links' },
] as const;

/**
 * Owner pages: logo + segmented nav (Tab Pill Glide: the active pill slides with transform).
 * Recipient pages (/s/:id): logo + "ENCRYPTED DOCUMENT" label, no nav.
 */
export function Header() {
  const { pathname } = useLocation();
  const recipient = pathname.startsWith('/s/');
  const active = TABS.findIndex((t) => t.to === pathname);
  const onClose = useHeaderClose();

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Logo />
        {recipient && onClose ? (
          <Button variant="secondary" icon={X} mobileBlock={false} className="header-close" onClick={onClose}>
            <span className="hide-phone">Close document</span>
            <span className="show-phone">Close</span>
          </Button>
        ) : recipient ? (
          <span className="mono-label recipient-tag">
            <Icon icon={Lock} size={14} />
            <span className="hide-phone">Encrypted document</span>
            <span className="show-phone">Encrypted</span>
          </span>
        ) : (
          <nav aria-label="Main">
            <div className="seg" data-active={active === -1 ? 'none' : active}>
              <span className="seg__pill" aria-hidden="true" />
              {TABS.map((t) => (
                <NavLink key={t.to} to={t.to} end className="seg__tab">
                  {t.label}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
