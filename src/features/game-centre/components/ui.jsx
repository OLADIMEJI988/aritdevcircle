// Small shared building blocks. They reuse the site's existing visual language:
// #0E0E0E canvas, #fc4f7b / #FF4F76 pink, pink-bordered cards with a soft glow,
// rounded-full pill buttons, Inter Tight text.

import React from 'react';
import { Link } from 'react-router-dom';
import flash from '../../../assets/flash.svg';
import innerbg from '../../../assets/eventcardinnerbg.webp';
const hash = (str) => [...str].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7); // stable colour per name
import { btn } from '../theme';

/* ----- Buttons (match "Join it's Free" / "Join the Circle Now") ----- */
export function Button({ variant, size, className = '', to, ...props }) {
  if (to) return <Link to={to} className={btn(variant, size, className)} {...props} />;
  return <button className={btn(variant, size, className)} {...props} />;
}

/* ----- Cards ----- */
export function Card({ feature = false, className = '', children, ...rest }) {
  if (feature) {
    return (
      <div
        className={`relative overflow-hidden rounded-2xl border border-[#FF4F76] ${className}`}
        style={{ backgroundImage: `url(${innerbg})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
        {...rest}
      >
        <div className="absolute inset-0 bg-black/65 pointer-events-none" />
        <div className="relative z-10">{children}</div>
      </div>
    );
  }
  return (
    <div className={`rounded-2xl border border-[#313131] bg-[#141414]/80 backdrop-blur-sm ${className}`} {...rest}>
      {children}
    </div>
  );
}

/** The outlined pill with the lightning icon used above each page title. */
export function Eyebrow({ children }) {
  return (
    <div className="p-[1px] border border-[#fc4f7b] rounded-full w-fit mx-auto">
      <div className="rounded-full flex justify-center items-center gap-2 px-4 py-2">
        <img src={flash} alt="" className="h-[20px]" />
        <p className="text-white text-[15px]">{children}</p>
      </div>
    </div>
  );
}

export function SectionTitle({ children, aside }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 mb-4">
      <h2 className="min-w-0 flex-1 basis-32 text-white text-[22px] lg:text-[26px] font-medium tracking-wide">{children}</h2>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}

/* ----- Avatar ----- */
const AVATAR_BG = [
  'linear-gradient(135deg,#DF496A,#BF435E)', 'linear-gradient(135deg,#1d4f91,#0d2f5c)',
  'linear-gradient(135deg,#7c3aed,#4c1d95)', 'linear-gradient(135deg,#0f766e,#134e4a)',
  'linear-gradient(135deg,#c2410c,#7c2d12)', 'linear-gradient(135deg,#475569,#1e293b)',
];
export function Avatar({ name = '?', url, size = 40, ring = false, className = '' }) {
  const initials = name.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  const style = { width: size, height: size, fontSize: Math.max(11, size * 0.38) };
  const cls = `shrink-0 rounded-full object-cover select-none ${ring ? 'ring-2 ring-[#fc4f7b]' : ''} ${className}`;
  if (url) return <img src={url} alt="" style={style} className={cls} />;
  return (
    <span aria-hidden="true" style={{ ...style, background: AVATAR_BG[hash(name) % AVATAR_BG.length] }} className={`${cls} inline-flex items-center justify-center font-semibold text-white`}>
      {initials}
    </span>
  );
}

/* ----- Status pill ----- */
const STATUS = {
  available: { label: 'Open now', cls: 'border-[#fc4f7b] text-[#fc4f7b]', dot: 'bg-[#fc4f7b] animate-pulse' },
  scheduled: { label: 'Starting soon', cls: 'border-sky-400 text-sky-300', dot: 'bg-sky-400 animate-pulse' },
  draft: { label: 'Draft', cls: 'border-[#555] text-[#BBBABA]', dot: 'bg-[#777]' },
  in_progress: { label: 'In progress', cls: 'border-amber-400 text-amber-300', dot: 'bg-amber-400 animate-pulse' },
  completed: { label: 'Completed', cls: 'border-emerald-400 text-emerald-300', dot: 'bg-emerald-400' },
  ended: { label: 'Game ended', cls: 'border-[#7d7d7d] text-[#E3E3E3]', dot: 'bg-[#9a9a9a]' },
  closed: { label: 'Closed', cls: 'border-[#555] text-[#BBBABA]', dot: 'bg-[#777]' },
  missed: { label: 'Missed', cls: 'border-[#555] text-[#BBBABA]', dot: 'bg-[#777]' },
};
export function StatusPill({ status }) {
  const s = STATUS[status] || STATUS.closed;
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[13px] tracking-wide ${s.cls}`}>
      <span className={`h-2 w-2 rounded-full ${s.dot}`} /> {s.label}
    </span>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={`animate-pulse rounded-xl bg-white/5 ${className}`} />;
}

export function ErrorNote({ error, onRetry }) {
  return (
    <Card className="p-6 text-center">
      <p className="text-[#E3E3E3]">{error?.message || 'Something went wrong.'}</p>
      {onRetry && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>Try again</Button>}
    </Card>
  );
}

/** Calm, on-brand empty state. Used wherever the backend legitimately returns nothing. */
export function EmptyState({ icon: Icon, title, children, action, compact = false }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? 'px-4 py-8' : 'px-6 py-12'}`}>
      {Icon && (
        <span className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full border border-[#fc4f7b]/60 bg-[#fc4f7b]/10">
          <Icon size={26} className="text-[#fc4f7b]" aria-hidden="true" />
        </span>
      )}
      <p className={`${compact ? 'text-[17px]' : 'text-[22px]'} font-medium text-white`}>{title}</p>
      {children && <div className="mt-2 max-w-[440px] text-[14px] leading-6 text-[#BBBABA]">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
