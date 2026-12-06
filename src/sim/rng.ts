/** Serializable state of the seeded random generator (kept in SimState so saves and replays are exact). */
export interface RngState {
  value: number;
}

export function createRngState(seed: number): RngState {
  return { value: seed | 0 };
}

/**
 * Seeded pseudo-random generator (mulberry32). The only source of randomness allowed in src/sim (D012).
 */
export class Rng {
  constructor(private readonly state: RngState) {}

  /** Uniform float in [0, 1). */
  next(): number {
    this.state.value = (this.state.value + 0x6d2b79f5) | 0;
    let t = this.state.value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform integer in [0, count). */
  int(count: number): number {
    return Math.floor(this.next() * count);
  }

  /** True with the given probability (0..1). */
  chance(probability: number): boolean {
    return this.next() < probability;
  }
}
