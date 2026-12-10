import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export type DropdownOpt = { value: string; label: string };

/**
 * Custom single-select dropdown. Replaces the native <select> on the history
 * filters: the whole pill is clickable (the native one only opened when the
 * text itself was hit, not the chevron), and the popup is drawn with the
 * app's surfaces instead of the OS menu, which clashed with the theme.
 */
export function Dropdown({ value, options, onChange, ariaLabel, disabled }: {
  value: string;
  options: DropdownOpt[];
  onChange: (v: string) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [dropRight, setDropRight] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open && ref.current) {
      // keep the popup on-screen for the filters that sit near the right edge
      const r = ref.current.getBoundingClientRect();
      setDropRight(r.left + 264 > window.innerWidth - 16);
    }
    setOpen((v) => !v);
  };

  const cur = options.find((o) => o.value === value) ?? options[0];

  return (
    <div className="cs-dd" ref={ref}>
      <button
        type="button"
        className={`cs-dd-btn ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={toggle}
      >
        <span className="cs-dd-label">{cur?.label}</span>
        <ChevronDown size={15} className="cs-dd-chev" />
      </button>
      {open && (
        <div
          className={`cs-dd-pop ${dropRight ? 'right' : ''}`}
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={o.value === value}
              className={`cs-dd-opt ${o.value === value ? 'sel' : ''}`}
              onClick={() => { onChange(o.value); setOpen(false); }}
            >
              <span className="cs-dd-opt-txt">{o.label}</span>
              {o.value === value && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
