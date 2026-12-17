import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import type { LucideIcon } from 'lucide-react';
import { Icon } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'text' | 'danger';

interface CommonProps {
  variant?: ButtonVariant;
  icon?: LucideIcon;
  /** Full width at every size. */
  block?: boolean;
  /** Full width at ≤640px (default for primary and secondary). */
  mobileBlock?: boolean;
  children?: ReactNode;
  className?: string;
}

function classes({ variant = 'secondary', block, mobileBlock, className }: CommonProps): string {
  const stackOnPhone = mobileBlock ?? (variant === 'primary' || variant === 'secondary');
  return ['btn', `btn--${variant}`, block && 'btn--block', stackOnPhone && 'btn--mobile-block', className]
    .filter(Boolean)
    .join(' ');
}

export function Button({ variant, icon, block, mobileBlock, className, children, type = 'button', ...rest }:
  CommonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={classes({ variant, block, mobileBlock, className })} {...rest}>
      {icon && <Icon icon={icon} size={variant === 'primary' ? 18 : 16} />}
      {children}
    </button>
  );
}

/** A router link that looks like a button (for navigation actions). */
export function ButtonLink({ to, variant, icon, block, mobileBlock, className, children }: CommonProps & { to: string }) {
  return (
    <Link to={to} className={classes({ variant, block, mobileBlock, className })}>
      {icon && <Icon icon={icon} size={variant === 'primary' ? 18 : 16} />}
      {children}
    </Link>
  );
}
