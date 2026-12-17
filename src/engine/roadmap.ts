/** The roadmap stages, addressed by id. Insert a stage by adding its id and its done rule. */

import { fundingDone } from './funding';
import { manufacturingDone } from './manufacturing';
import type { GameState } from './state';

export const STAGES = [
  'idea',
  'research',
  'design',
  'prototype',
  'funding',
  'manufacturing',
  'firstBatch',
  'launch',
  'scale',
] as const;

export type StageId = (typeof STAGES)[number];

/** Whether each stage is complete. */
export function stagesDone(s: GameState): Record<StageId, boolean> {
  return {
    idea: true,
    research: (['wtp', 'market', 'cac'] as const).some(
      (f) => s.knowledge[f].source !== 'Gut feeling',
    ),
    design: s.design.material !== null,
    prototype: s.prototype.status === 'done',
    funding: fundingDone(s),
    manufacturing: manufacturingDone(s),
    firstBatch: s.stats.unitsOrdered > 0,
    launch: s.stats.launchMonth !== null,
    scale: s.ops.retailActive,
  };
}

/** The first stage not yet done, or null when every stage is done. */
export function currentStage(s: GameState): StageId | null {
  const done = stagesDone(s);
  return STAGES.find((id) => !done[id]) ?? null;
}
