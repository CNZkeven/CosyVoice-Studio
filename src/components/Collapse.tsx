import type { ReactNode } from 'react';

/**
 * Animated collapse container. Grid-template-rows 0fr→1fr gives a true height
 * animation without measuring anything, so it works for variable content and
 * plays the same on open and close. Content stays mounted (state inside the
 * body survives a fold, unlike the old {open && ...} unmount pattern).
 */
export function Collapse({ open, children, ariaId }: {
  open: boolean;
  children: ReactNode;
  ariaId?: string;
}) {
  return (
    <div className={`collapse ${open ? 'open' : ''}`} aria-hidden={!open} id={ariaId}>
      <div className="collapse-inner">{children}</div>
    </div>
  );
}
