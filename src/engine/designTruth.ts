/**
 * The design choices against the hidden truth: what each material and manufacturing method
 * would really have given in this world, next to the one chosen. Used by the post-mortem's
 * truth reveal and its design lessons.
 */

import { chosenMaterial, materialTruth } from './design';
import { chosenMethod, methodTruth } from './manufacturing';
import type { Lesson } from './postmortem';
import { productById } from './products';
import type { GameState } from './state';

export interface DesignOption {
  id: string;
  name: string;
  chosen: boolean;
  unitCost: number;
  defect: number;
  wtp: number;
  shipping: number;
  /** Tooling to pay before the first unit; 0 for tool-free methods. */
  tooling: number;
  /** Profit per unit at the price people would pay, after factory, breakages, shipping and
   * tooling spread over the units sold (at least 1,000). */
  margin: number;
}

export interface DesignTruth {
  materials: DesignOption[];
  /** Methods for the chosen material; empty if no material was chosen. */
  methods: DesignOption[];
}

const ONE = { unitCost: 1, defect: 1, wtp: 1, shipping: 1 };
const clampDefect = (d: number) => Math.min(0.35, Math.max(0.005, d));
const fmt = (n: number) => `€${Math.round(n).toLocaleString('en-GB')}`;

export function designTruth(s: GameState): DesignTruth {
  const product = productById(s.productId);
  const material = chosenMaterial(s);
  const method = chosenMethod(s);
  const mat = material ? materialTruth(s, material) : ONE;
  const meth = method ? methodTruth(s, method) : ONE;
  const volume = Math.max(1_000, s.stats.unitsSold);
  // The product's own truth, with every later edit (price rises, fixes) kept.
  const base = {
    unitCost: s.world.unitCost / mat.unitCost / meth.unitCost,
    defect: s.world.defect / mat.defect / meth.defect,
    wtp: s.world.wtp / mat.wtp,
  };

  const option = (
    id: string,
    name: string,
    chosen: boolean,
    m: typeof mat,
    x: { unitCost: number; defect: number },
    tooling: number,
  ): DesignOption => {
    const unitCost = chosen ? s.world.unitCost : base.unitCost * m.unitCost * x.unitCost;
    const defect = chosen ? s.world.defect : clampDefect(base.defect * m.defect * x.defect);
    const wtp = chosen ? s.world.wtp : base.wtp * m.wtp;
    const shipping = product.shippingPerUnit * m.shipping;
    const margin = wtp * (1 - defect) - unitCost - shipping - tooling / volume;
    return { id, name, chosen, unitCost, defect, wtp, shipping, tooling, margin };
  };

  const methodTooling = method?.toolingCost ?? 0;
  return {
    materials: product.materials.map((m) =>
      option(m.id, m.name, m.id === material?.id, materialTruth(s, m), meth, methodTooling),
    ),
    methods: material
      ? product.methods.map((m) =>
          option(m.id, m.name, m.id === method?.id, mat, methodTruth(s, m), m.toolingCost),
        )
      : [],
  };
}

/** The option with the best true margin. */
export function bestOption(options: readonly DesignOption[]): DesignOption | undefined {
  return options.reduce<DesignOption | undefined>(
    (a, b) => (a && a.margin >= b.margin ? a : b),
    undefined,
  );
}

/** Post-mortem lessons about the design: tooling bought on guesses, a costly material. */
export function designLessons(s: GameState): Lesson[] {
  const lessons: Lesson[] = [];
  const first = s.design.firstTooling;
  if (first?.demandUntested && (s.status === 'lost' || s.design.toolingBought > 1)) {
    lessons.push({
      big: fmt(first.cost),
      title: 'on tooling before anyone had bought one',
      body: `You paid for tooling in month ${first.month}, before a single sale, while what customers would pay, how many there were or what they cost to reach was still a guess.`,
      lesson:
        'Prove demand cheaply first. A small batch costs more per unit, but nothing up front.',
      severity: 15_000 + first.cost,
    });
  }

  const truth = designTruth(s);
  const chosen = truth.materials.find((m) => m.chosen);
  const top = bestOption(truth.materials);
  if (chosen && top && !top.chosen) {
    const gap = top.margin - chosen.margin;
    if (gap > Math.max(1.5, 0.1 * Math.abs(top.margin))) {
      const why =
        chosen.defect > top.defect * 1.5 && chosen.defect > 0.06
          ? `far fewer units would have broken (${pctText(top.defect)} against ${pctText(chosen.defect)})`
          : top.unitCost < chosen.unitCost
            ? `each unit would have cost ${fmt(chosen.unitCost - top.unitCost)} less to make`
            : `people would have paid about ${fmt(top.wtp - chosen.wtp)} more for it`;
      lessons.push({
        big: `${fmt(gap)} a unit`,
        title: `lost by choosing ${chosen.name.toLowerCase()}`,
        body: `In ${top.name.toLowerCase()}, ${why}. Each sale would have earned about ${fmt(top.margin)} instead of ${fmt(chosen.margin)}.`,
        lesson: 'Judge a material on margin per unit, breakages included, not on looks alone.',
        severity: gap * Math.max(1_000, s.stats.unitsSold),
      });
    }
  }
  return lessons;
}

function pctText(share: number): string {
  return `${Math.round(share * 100)}%`;
}
