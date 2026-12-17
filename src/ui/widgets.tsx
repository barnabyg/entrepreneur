import { animate } from 'motion';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { CharacterId } from '../engine/state';
import { CHARACTERS } from './characters';
import { pct, prefersReducedMotion } from './format';

/**
 * A number that rolls to its new value. On mount it counts up from `from` (if given) after
 * `delay` seconds. Under reduced motion it shows the value at once. `format` must be stable.
 */
export function AnimatedNumber({
  value,
  format,
  duration = 0.9,
  from,
  delay = 0,
}: {
  value: number;
  format: (n: number) => string;
  duration?: number;
  from?: number;
  delay?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(from ?? value);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    // `previous` tracks what is on screen, so a restarted effect continues from there.
    const start = previous.current;
    if (prefersReducedMotion() || start === value) {
      previous.current = value;
      node.textContent = format(value);
      return;
    }
    node.textContent = format(start);
    const controls = animate(start, value, {
      delay,
      duration,
      ease: 'easeOut',
      onUpdate: (v) => {
        previous.current = v;
        node.textContent = format(v);
      },
    });
    return () => {
      controls.stop();
    };
  }, [value, format, duration, delay]);
  return <span ref={ref}>{format(value)}</span>;
}

export function Avatar({ id, size = 44 }: { id: CharacterId; size?: number }) {
  const c = CHARACTERS[id];
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: size,
        height: size,
        borderRadius: '50%',
        background: c.bg,
        color: c.fg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: size * 0.32,
        fontFamily: 'var(--display)',
      }}
    >
      {c.initials}
    </span>
  );
}

/** The head of a funding route card: who offers it, what, how much and how long it takes. */
export function RouteHead({
  who,
  title,
  amount,
  time,
}: {
  who: CharacterId;
  title: string;
  amount: string;
  time: string;
}) {
  return (
    <div className="route-head">
      <Avatar id={who} size={32} />
      <div className="route-top">
        <strong>{title}</strong>
        <span className="route-amount">{amount}</span>
      </div>
      <span className="route-time">{time}</span>
    </div>
  );
}

/** Simple product illustrations, drawn rather than photographed. */
export function ProductArt({ id, size = 64 }: { id: string; size?: number }) {
  const stroke = 'currentColor';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      {id === 'sprig' && (
        <g stroke={stroke} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <rect x="18" y="26" width="28" height="30" rx="6" />
          <path d="M18 34h28" />
          <path d="M32 26V10" />
          <path d="M32 18c-6-6-12-4-12-4s0 8 12 8" />
          <path d="M32 14c5-5 11-3 11-3s-1 7-11 7" />
        </g>
      )}
      {id === 'lumo' && (
        <g stroke={stroke} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <rect x="22" y="14" width="20" height="36" rx="10" />
          <circle cx="32" cy="32" r="5" />
          <path d="M8 32h6M50 32h6M12 18l5 4M52 18l-5 4M12 46l5-4M52 46l-5-4" />
        </g>
      )}
      {id === 'snug' && (
        <g stroke={stroke} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 40c0-8 10-12 24-12s24 4 24 12v6H8z" />
          <circle cx="22" cy="18" r="3" />
          <circle cx="32" cy="14" r="3" />
          <circle cx="42" cy="18" r="3" />
          <path d="M28 24c2-2 6-2 8 0" />
        </g>
      )}
    </svg>
  );
}

/** Half-dial showing a chance, sweeping up to its value. Funding dialogs share it. */
export function ChanceGauge({
  chance,
  caption = 'approval chance',
}: {
  chance: number;
  caption?: string;
}) {
  const reduce = useReducedMotion();
  const colour = chance >= 0.5 ? '#5EEAD4' : chance >= 0.25 ? '#FDBA74' : '#FCA5A5';
  const arc = 'M 12 70 A 58 58 0 0 1 128 70';
  return (
    <div className="case-gauge" aria-label={`${caption} ${pct(chance)}`} role="img">
      <svg width="140" height="82" viewBox="0 0 140 82" aria-hidden="true">
        <path d={arc} fill="none" stroke="#3A3F45" strokeWidth="12" strokeLinecap="round" />
        <motion.path
          d={arc}
          fill="none"
          stroke={colour}
          strokeWidth="12"
          strokeLinecap="round"
          initial={{ pathLength: reduce ? chance : 0 }}
          animate={{ pathLength: Math.max(0.01, chance) }}
          transition={{ duration: reduce ? 0 : 0.9, ease: 'easeOut' }}
        />
      </svg>
      <strong style={{ color: colour }}>{pct(chance)}</strong>
      <span>{caption}</span>
    </div>
  );
}
