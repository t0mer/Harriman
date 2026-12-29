import type { ReactNode } from 'react';

/**
 * Text supplied by a service (titles, release names, user names). It is attacker-controllable,
 * so it is only ever rendered as a React text node, and `dir="auto"` lets Hebrew or Arabic read
 * right to left without flipping the layout.
 */
export function T({ children, className }: { children: ReactNode; className?: string }) {
  return <span dir="auto" className={className}>{children}</span>;
}
