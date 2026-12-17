import { useState } from 'react';

const STEPS = [-5, -1, 1, 5] as const;

/** The price control: ±£1 and ±£5 steps around a box you can type a price into. */
export function PriceStepper({
  price,
  onPrice,
}: {
  price: number;
  onPrice: (price: number) => void;
}) {
  // What is in the box while you type; null shows the current price.
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    const n = Number(typed);
    if (typed !== null && Number.isFinite(n) && n >= 1) onPrice(n);
    setTyped(null);
  };
  const stepButton = (step: number) => (
    <button
      key={step}
      type="button"
      className="btn price-step"
      aria-label={`${step < 0 ? 'Lower' : 'Raise'} price by £${Math.abs(step)}`}
      disabled={price + step < 1}
      onClick={() => {
        setTyped(null);
        onPrice(price + step);
      }}
    >
      {step < 0 ? '−' : '+'}
      {Math.abs(step)}
    </button>
  );
  return (
    <div className="stepper price-stepper">
      {STEPS.filter((s) => s < 0).map(stepButton)}
      <label className="price-box">
        <span aria-hidden="true">£</span>
        <input
          className="big-number"
          inputMode="numeric"
          aria-label="Price in pounds"
          value={typed ?? String(price)}
          onChange={(e) => {
            setTyped(e.target.value.replace(/[^\d]/g, ''));
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setTyped(null);
          }}
        />
      </label>
      {STEPS.filter((s) => s > 0).map(stepButton)}
    </div>
  );
}
