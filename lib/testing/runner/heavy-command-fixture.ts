import { START_COST, type HeavyCommand } from './machine-room';

/** Running heavy commands that hold these bytes and may still take their whole cost. */
export const wholeCommands = (...held: readonly number[]): HeavyCommand[] =>
  held.map((bytes) => ({ held: bytes, cost: START_COST.heavy }));
