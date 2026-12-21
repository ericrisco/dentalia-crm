/** Small seeded generator (mulberry32): the same seed always tells the same story. */
export function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    chance: (probability: number) => next() < probability,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    /** Picks an entry whose second element is its weight. */
    weighted<T>(
      entries: readonly (readonly [T, number, ...string[]])[] | readonly (readonly [T, number, string?])[],
    ) {
      const total = entries.reduce((sum, entry) => sum + entry[1], 0);
      let point = next() * total;
      for (const entry of entries) if ((point -= entry[1]) < 0) return entry;
      return entries[0]!;
    },
  };
}
export type Random = ReturnType<typeof random>;
