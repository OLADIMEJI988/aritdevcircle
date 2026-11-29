import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

/**
 * Custom select (WAI-ARIA listbox pattern) in the site's design language.
 * Keyboard: Enter/Space/ArrowDown open; ArrowUp/Down, Home/End move; type a letter to jump;
 * Enter/Space select; Esc closes; Tab closes. Flips upward near the bottom of the viewport.
 *
 * options: [{ value, label, hint?, disabled? }]
 */
export default function Dropdown({ value, onChange, options, label, placeholder = 'Select…', className = '', align = 'left', disabled = false, id }) {
  const auto = useId();
  const uid = id || auto;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [up, setUp] = useState(false);
  const root = useRef(null);
  const btn = useRef(null);
  const list = useRef(null);
  const typed = useRef({ s: '', t: 0 });

  const enabled = useMemo(() => options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0), [options]);
  const selIndex = options.findIndex((o) => o.value === value);
  const selected = options[selIndex];

  const close = useCallback((refocus = true) => { setOpen(false); if (refocus) btn.current?.focus(); }, []);
  const openList = useCallback(() => {
    if (disabled || !options.length) return;
    const r = btn.current.getBoundingClientRect();
    setUp(window.innerHeight - r.bottom < 300 && r.top > window.innerHeight - r.bottom);
    setActive(selIndex >= 0 ? selIndex : enabled[0] ?? -1);
    setOpen(true);
  }, [disabled, options.length, selIndex, enabled]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('touchstart', onDoc); };
  }, [open]);

  useEffect(() => { // keep the active option in view
    if (open && active >= 0) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const move = (dir) => {
    const pos = enabled.indexOf(active);
    const next = enabled[Math.min(enabled.length - 1, Math.max(0, (pos < 0 ? (dir > 0 ? -1 : enabled.length) : pos) + dir))];
    if (next !== undefined) setActive(next);
  };
  const choose = (i) => { if (i < 0 || options[i]?.disabled) return; onChange(options[i].value); close(); };

  const onKeyDown = (e) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(1); break;
      case 'ArrowUp': e.preventDefault(); move(-1); break;
      case 'Home': e.preventDefault(); setActive(enabled[0]); break;
      case 'End': e.preventDefault(); setActive(enabled[enabled.length - 1]); break;
      case 'Enter': case ' ': e.preventDefault(); choose(active); break;
      case 'Escape': e.preventDefault(); close(); break;
      case 'Tab': setOpen(false); break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
          const now = Date.now();
          typed.current.s = now - typed.current.t > 700 ? e.key.toLowerCase() : typed.current.s + e.key.toLowerCase();
          typed.current.t = now;
          const hit = options.findIndex((o, i) => !o.disabled && String(o.label).toLowerCase().startsWith(typed.current.s) && i >= 0);
          if (hit >= 0) setActive(hit);
        }
    }
  };

  return (
    <div ref={root} className={`relative ${className}`}>
      <button
        ref={btn} type="button" id={uid} disabled={disabled}
        role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${uid}-list`} aria-label={label}
        aria-activedescendant={open && active >= 0 ? `${uid}-o${active}` : undefined}
        onClick={() => (open ? close(false) : openList())} onKeyDown={onKeyDown}
        className={`flex w-full items-center justify-between gap-3 rounded-full border bg-[#141414] py-2.5 pl-5 pr-4 text-left text-[15px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fc4f7b] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E0E] disabled:opacity-50
          ${open ? 'border-[#fc4f7b] shadow-[0_0_8px_rgba(255,79,118,0.35)]' : 'border-[#313131] hover:border-[#fc4f7b]/70'}`}
      >
        <span className={`truncate ${selected ? 'text-white' : 'text-[#7d7d7d]'}`}>{selected ? selected.label : placeholder}</span>
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-[#BBBABA] transition-transform ${open ? 'rotate-180 text-[#fc4f7b]' : ''}`} />
      </button>
      {open && (
        <ul
          ref={list} id={`${uid}-list`} role="listbox" aria-label={label} tabIndex={-1}
          className={`absolute z-50 max-h-[280px] min-w-full overflow-auto rounded-2xl border border-[#fc4f7b]/60 bg-[#141414] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.6)] ${up ? 'bottom-full mb-2' : 'top-full mt-2'} ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {options.map((o, i) => (
            <li
              key={o.value} id={`${uid}-o${i}`} data-i={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              onMouseEnter={() => !o.disabled && setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(i)}
              className={`flex cursor-pointer items-center justify-between gap-4 rounded-xl px-3.5 py-2.5 text-[15px] transition
                ${o.disabled ? 'cursor-not-allowed opacity-40' : ''} ${i === active ? 'bg-[#fc4f7b]/15 text-white' : 'text-[#E3E3E3]'}`}
            >
              <span className="min-w-0">
                <span className="block truncate">{o.label}</span>
                {o.hint && <span className="block truncate text-[12px] text-[#9a9a9a]">{o.hint}</span>}
              </span>
              {o.value === value && <Check size={16} className="shrink-0 text-[#fc4f7b]" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
