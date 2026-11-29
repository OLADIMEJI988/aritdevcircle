import React, { useEffect, useId, useRef } from "react";

/**
 * The hero's arcs with their avatars/logos as separate sprites, so the icons can travel
 * along the lines. At rest every icon sits exactly where it does in the original artwork.
 * Motion only starts once `running` is true (the parent flips it when the entry animation ends),
 * only while visible and while `media` matches, and never with reduced-motion.
 *
 * Icons flow along their line (neighbouring lines run in opposite directions), fade out at the
 * end of the line and fade back in at its start.
 */
const SPEED = 22; // artwork units per second
const FADE = 0.09; // fraction of the line used to fade out at the end / in at the start
const RAMP_S = 1.4; // seconds over which the end-of-line fade is phased in after start

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);

export default function HeroOrbit({ data, className = "", running = false, media = "(min-width: 0px)", label = "" }) {
  const svgRef = useRef(null);
  const pathRefs = useRef([]);
  const iconRefs = useRef([]);
  const holeRefs = useRef([]);
  const maskId = useId().replace(/:/g, "");
  const { width, height, lines, icons, color, opacity } = data;

  useEffect(() => {
    const svg = svgRef.current;
    if (!running || !svg) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const mq = window.matchMedia(media);

    // measure each line once
    const geo = lines.map((_, i) => {
      const p = pathRefs.current[i];
      return { p, len: p ? p.getTotalLength() : 0, dir: i % 2 === 0 ? 1 : -1, speed: SPEED * [1, 0.82, 1.12][i % 3] };
    });

    let raf = 0;
    let visible = true;
    let t0 = 0;

    const frame = (now) => {
      raf = 0;
      if (!t0) t0 = now;
      const tau = (now - t0) / 1000;
      const ramp = clamp01(tau / RAMP_S);
      icons.forEach((ic, k) => {
        const g = geo[ic.line];
        const el = iconRefs.current[k];
        if (!g || !el || !g.len) return;
        const L = g.len;
        const pad = L * 0.16; // gap before an icon re-enters, keeps icons from stacking
        const cycle = L + pad;
        const home = g.dir > 0 ? ic.t * L : (1 - ic.t) * L; // distance travelled along the flow at rest
        const travelled = home + g.speed * tau;
        const f = travelled % cycle;
        const wrapped = travelled >= cycle;
        const pos = g.dir > 0 ? f : L - f;
        const pt = g.p.getPointAtLength(Math.min(L, Math.max(0, pos)));
        // fade out at the end of the flow; fade in only after an icon has re-entered
        let a = 1;
        const out = f > L ? 0 : smooth(clamp01((L - f) / (L * FADE)));
        a = 1 - ramp * (1 - out);
        if (wrapped) a = Math.min(a, smooth(clamp01(f / (L * FADE))));
        el.setAttribute("transform", `translate(${(pt.x - ic.ax).toFixed(2)} ${(pt.y - ic.ay).toFixed(2)})`);
        el.setAttribute("opacity", a.toFixed(3));
        const hole = holeRefs.current[k];
        if (hole) { hole.setAttribute("cx", pt.x.toFixed(2)); hole.setAttribute("cy", pt.y.toFixed(2)); hole.setAttribute("fill-opacity", Math.min(1, a * 3).toFixed(3)); }
      });
      if (visible && mq.matches && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf && visible && mq.matches && !document.hidden) raf = requestAnimationFrame(frame); };

    const io = new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; kick(); });
    io.observe(svg);
    document.addEventListener("visibilitychange", kick);
    mq.addEventListener("change", kick);
    kick();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener("visibilitychange", kick);
      mq.removeEventListener("change", kick);
    };
  }, [running, media, lines, icons]);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={`overflow-visible ${className}`}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        {/* hides each line underneath the icon that sits on it, so no line shows through or sticks out */}
        <mask id={maskId} maskUnits="userSpaceOnUse" x="-50" y="-50" width={width + 100} height={height + 100}>
          <rect x="-50" y="-50" width={width + 100} height={height + 100} fill="#fff" />
          {icons.map((ic, k) => {
            const p = restPoint(lines[ic.line], ic);
            return <circle key={k} ref={(el) => { holeRefs.current[k] = el; }} cx={p.x} cy={p.y} r={ic.r} fill="#000" />;
          })}
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
      {lines.map((l, i) => (
        <path
          key={i}
          ref={(el) => { pathRefs.current[i] = el; }}
          d={l.d}
          fill="none"
          stroke={color}
          strokeOpacity={opacity}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      </g>
      {icons.map((ic, k) => {
        // resting position = the icon's place in the original artwork
        const L = lines[ic.line];
        return (
          <image
            key={k}
            ref={(el) => { iconRefs.current[k] = el; }}
            href={ic.src}
            width={ic.w}
            height={ic.h}
            transform={restTransform(L, ic)}
          />
        );
      })}
    </svg>
  );
}

// parse once per line: points of the polyline, with cumulative lengths
const cache = new WeakMap();
function restTransform(line, ic) {
  const p = restPoint(line, ic);
  return `translate(${(p.x - ic.ax).toFixed(2)} ${(p.y - ic.ay).toFixed(2)})`;
}
function restPoint(line, ic) {
  let c = cache.get(line);
  if (!c) {
    const pts = [...line.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    c = { pts, cum };
    cache.set(line, c);
  }
  const target = ic.t * c.cum[c.cum.length - 1];
  let i = 1;
  while (i < c.cum.length - 1 && c.cum[i] < target) i++;
  const span = c.cum[i] - c.cum[i - 1] || 1;
  const f = (target - c.cum[i - 1]) / span;
  const x = c.pts[i - 1][0] + (c.pts[i][0] - c.pts[i - 1][0]) * f;
  const y = c.pts[i - 1][1] + (c.pts[i][1] - c.pts[i - 1][1]) * f;
  return { x, y };
}
