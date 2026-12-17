import { describe, expect, it, vi } from 'vitest';
import { ACKNOWLEDGE, raiseEvent, type EventDef } from './events';
import { blockingEvents, endMonth, newGame, respond } from './game';
import { currentStage, STAGES, stagesDone } from './roadmap';
import { stream } from './rng';
import { resolveStatus } from './status';
import type { EventKind } from './state';
import type { MonthPhase } from './systems';

const calls: string[] = [];

const testMoment: EventDef = {
  // A kind no built-in definition uses, as a new system's event would be.
  kind: 'testMoment' as EventKind,
  weight: () => 0,
  create: () => ({
    title: 'A moment',
    body: 'Something big happened.',
    character: 'press',
    tone: 'good',
    tier: 'modal',
    choices: [],
    data: {},
    luck: null,
  }),
  apply: (s, _e, choice) => {
    s.ops.cash += choice === ACKNOWLEDGE ? 1 : 0;
  },
};

vi.mock('./systems', () => ({
  monthSteps: () => {
    const step = (phase: MonthPhase) => () => {
      calls.push(phase);
    };
    return {
      afterSales: [step('afterSales')],
      afterBuilds: [step('afterBuilds')],
      afterEvents: [step('afterEvents')],
    };
  },
  systemEvents: () => [testMoment],
}));

describe('system registry', () => {
  it('runs monthly steps once each, in phase order', () => {
    calls.length = 0;
    endMonth(newGame('sprig', 7));
    expect(calls).toEqual(['afterSales', 'afterBuilds', 'afterEvents']);
  });

  it('shows a moment with no choices until acknowledged, then resolves it via its def', () => {
    const s = newGame('sprig', 7);
    const event = raiseEvent(s, testMoment, stream(s.seed, 'test'));
    expect(blockingEvents(s).map((e) => e.id)).toEqual([event.id]);
    const after = respond(s, event.id, ACKNOWLEDGE);
    expect(blockingEvents(after)).toEqual([]);
    expect(after.ops.cash).toBe(s.ops.cash + 1);
  });
});

describe('roadmap and status', () => {
  it('addresses stages by id', () => {
    const s = newGame('sprig', 7);
    expect(STAGES[0]).toBe('idea');
    expect(stagesDone(s).idea).toBe(true);
    expect(currentStage(s)).toBe('research');
  });

  it('resolves status in one place', () => {
    const s = newGame('sprig', 7);
    expect(resolveStatus(s)).toBe('playing');
    s.ops.cash = -1;
    expect(resolveStatus(s)).toBe('lost');
  });
});
