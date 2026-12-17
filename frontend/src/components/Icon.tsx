import type { LucideIcon } from 'lucide-react';

export type IconSize = 14 | 16 | 18 | 20;

/**
 * The only way icons are rendered: lucide outline icons, stroke 1.5, approved sizes.
 * Decorative by default (aria-hidden); pass `label` when the icon alone carries meaning.
 */
export function Icon({ icon: Glyph, size = 16, label, className }: {
  icon: LucideIcon;
  size?: IconSize;
  label?: string;
  className?: string;
}) {
  return (
    <Glyph
      size={size}
      strokeWidth={1.5}
      className={className}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
    />
  );
}
