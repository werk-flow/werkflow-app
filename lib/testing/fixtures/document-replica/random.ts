// A seeded random source (mulberry32), so one seed always yields the same
// replica documents byte for byte. Never Math.random: a fixture that changes
// between runs proves nothing.

export type Random = {
  /** An integer in [min, max]. */
  integer: (min: number, max: number) => number;
  pick: <const Values extends readonly [unknown, ...unknown[]]>(values: Values) => Values[number];
  chance: (probability: number) => boolean;
};

export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const integer = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    integer,
    pick: (values) => values[integer(0, values.length - 1)] ?? values[0],
    chance: (probability) => next() < probability,
  };
}
