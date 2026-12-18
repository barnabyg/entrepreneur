import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { CharacterId, MonthReport, Tone } from '../engine/state';
import { gbp, num, prefersReducedMotion } from './format';
import { Avatar } from './widgets';

const PLAYBACK_MS = 2600;

interface Coin {
  id: number;
  text: string;
  out: boolean;
  x: number;
  y: number;
}

/** The month plays out: days tick, cash rolls, sales pop. */
export function Playback({
  report,
  price,
  onDone,
}: {
  report: MonthReport;
  price: number;
  onDone: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const [coins, setCoins] = useState<Coin[]>([]);
  const done = useRef(false);
  const finish = useRef(onDone);
  useEffect(() => {
    finish.current = onDone;
  }, [onDone]);
  const sold = report.core.unitsWeb + report.core.unitsRetail;

  useEffect(() => {
    const end = () => {
      if (done.current) return;
      done.current = true;
      finish.current();
    };
    if (prefersReducedMotion()) {
      end();
      return;
    }
    // Timers rather than animation frames, so the month still ends in a background tab.
    const start = performance.now();
    let coinId = 0;
    let lastCoinAt = 0;
    const coinEvery =
      sold > 0 ? Math.max(120, PLAYBACK_MS / Math.min(18, Math.max(3, sold / 40))) : 700;
    const interval = window.setInterval(() => {
      const now = performance.now();
      const p = Math.min(1, (now - start) / PLAYBACK_MS);
      setProgress(p);
      if (now - lastCoinAt > coinEvery && p < 0.95) {
        lastCoinAt = now;
        const out = sold === 0 || coinId % 4 === 3;
        const id = coinId++;
        const coin: Coin = {
          id,
          out,
          text: out
            ? `−${gbp(report.core.overhead / 6)}`
            : `+${gbp(price * Math.max(1, Math.round(sold / 15)))}`,
          x: window.innerWidth * (0.35 + Math.random() * 0.4),
          y: 150 + Math.random() * 60,
        };
        setCoins((c) => [...c.slice(-14), coin]);
      }
    }, 40);
    const timeout = window.setTimeout(end, PLAYBACK_MS + 250);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [report, price, sold]);

  const day = Math.max(1, Math.ceil(progress * 30));
  const cash = report.startCash + (report.endCash - report.startCash) * progress;
  return (
    <>
      <div className="playback" role="status" aria-live="polite">
        <div className="playback-top">
          <strong style={{ fontFamily: 'var(--display)', fontSize: 18 }}>
            Month {report.month} · Day {day}
          </strong>
          <button
            type="button"
            className="btn btn-small btn-ghost-light"
            onClick={() => {
              if (!done.current) {
                done.current = true;
                onDone();
              }
            }}
          >
            Skip
          </button>
        </div>
        <div className="progress" aria-hidden="true">
          <div style={{ width: `${progress * 100}%` }} />
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 14,
            color: 'var(--night-text)',
          }}
        >
          <span>
            Sold <strong style={{ color: '#fff' }}>{num(sold * progress)}</strong>
          </span>
          <span>
            Cash <strong style={{ color: '#fff' }}>{gbp(cash)}</strong>
          </span>
        </div>
      </div>
      <AnimatePresence>
        {coins.map((c) => (
          <motion.span
            key={c.id}
            className={`coin ${c.out ? 'out' : ''}`}
            style={{ left: c.x, top: c.y }}
            initial={{ opacity: 0, y: 20, scale: 0.6 }}
            animate={{ opacity: [0, 1, 1, 0], y: -60, scale: 1 }}
            transition={{ duration: 1.3, ease: 'easeOut' }}
            aria-hidden="true"
          >
            {c.text}
          </motion.span>
        ))}
      </AnimatePresence>
    </>
  );
}

export interface ToastItem {
  id: number;
  title: string;
  body: string;
  tone: Tone;
  character: CharacterId;
  /** For a fold of toasts that did not fit: every title it holds. It opens the news log. */
  more?: readonly string[];
}

/** Toasts on screen at once. Keep the list this short (fold the rest): only shown toasts
 * count down. */
export const VISIBLE_TOASTS = 3;

/** How long a toast stays on screen. The next month end clears it sooner (see App). */
const TOAST_MS = 8000;

/** Dismiss one toast after a fixed time. Toasts sit under the dialog overlay (never over a
 * dialog's buttons), so the clock waits while a dialog is open. */
function ToastExpiry({ id, onDismiss }: { id: number; onDismiss: (id: number) => void }) {
  useEffect(() => {
    let t = 0;
    const arm = (ms: number) => {
      t = window.setTimeout(() => {
        if (document.querySelector('[role="dialog"]')) arm(1000);
        else onDismiss(id);
      }, ms);
    };
    arm(TOAST_MS);
    return () => {
      window.clearTimeout(t);
    };
  }, [id, onDismiss]);
  return null;
}

/** Bring the news log into view. */
function openNews(): void {
  const news = document.getElementById('news');
  news?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
  news?.focus({ preventScroll: true });
}

export function Toasts({
  items,
  onDismiss,
}: {
  items: readonly ToastItem[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence>
        {items.slice(0, VISIBLE_TOASTS).map((t) => (
          <motion.div
            key={t.id}
            className="toast"
            initial={{ opacity: 0, x: 60 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 60 }}
            transition={{ type: 'spring', stiffness: 300, damping: 26 }}
            style={{
              borderLeft: `4px solid ${t.tone === 'good' ? '#34D399' : t.tone === 'bad' ? '#FDBA74' : '#6B7078'}`,
            }}
          >
            <ToastExpiry id={t.id} onDismiss={onDismiss} />
            <Avatar id={t.character} size={32} />
            <div style={{ flex: 1 }}>
              <strong>{t.title}</strong>
              <p>{t.body}</p>
              {t.more && (
                <button
                  type="button"
                  className="btn btn-small btn-ghost-light"
                  title={t.more.join('\n')}
                  onClick={() => {
                    openNews();
                    onDismiss(t.id);
                  }}
                >
                  Open the news log
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn btn-small btn-ghost-light"
              aria-label="Dismiss"
              onClick={() => {
                onDismiss(t.id);
              }}
            >
              ×
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
