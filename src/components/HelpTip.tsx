import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

const POP_W = 288;

/**
 * A small "?" that sits immediately after a heading and reveals its note only
 * when tapped. Long explanatory sentences used to live next to every title,
 * which made the UI noisy; they are now opt-in.
 *
 * The panel is portalled and positioned fixed so it can never be clipped by a
 * scrolling container or a card's rounded corner, and it flips above the button
 * when there is no room below.
 */
export function HelpTip({ text, label = '查看说明' }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const popId = useId();

  const place = useCallback(() => {
    const b = btnRef.current?.getBoundingClientRect();
    if (!b) return;
    const w = Math.min(POP_W, window.innerWidth - 24);
    const left = Math.max(12, Math.min(b.left - 12, window.innerWidth - w - 12));
    const below = b.bottom + 8;
    const h = popRef.current?.offsetHeight ?? 120;
    const top = below + h > window.innerHeight - 12 ? Math.max(12, b.top - h - 8) : below;
    setPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      btnRef.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  return (
    <span className="cs-help">
      <button
        ref={btnRef}
        type="button"
        className={`cs-help-btn ${open ? 'on' : ''}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        onClick={(e) => {
          // headings that own the button are usually collapsible: don't fold
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <CircleHelp size={16} />
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          id={popId}
          role="tooltip"
          className="cs-help-pop"
          style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
        >
          {text}
        </div>,
        // the M3 tokens live on #app, so the panel must stay inside it
        document.getElementById('app') || document.body,
      )}
    </span>
  );
}
