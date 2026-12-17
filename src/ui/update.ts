import type { GameState } from '../engine/state';

/** Apply a game action to the current state. Panels change the game only through this. */
export type Update = (fn: (g: GameState) => GameState) => void;
