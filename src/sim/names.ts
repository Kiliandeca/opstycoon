import type { Rng } from './rng';

// Word lists for generated website domains (D019). Combined as <first><second><tld>.
const FIRST = [
  'shop',
  'pixel',
  'cloud',
  'snap',
  'green',
  'blue',
  'quick',
  'smart',
  'happy',
  'metro',
  'nova',
  'bright',
  'urban',
  'fresh',
  'lucky',
  'tiny',
  'swift',
  'hello',
  'sunny',
  'cozy',
] as const;
const SECOND = [
  'wave',
  'cart',
  'nest',
  'hub',
  'box',
  'stack',
  'leaf',
  'byte',
  'path',
  'loop',
  'spark',
  'dock',
  'mart',
  'feed',
  'desk',
  'trip',
  'craft',
  'bites',
  'pets',
  'notes',
] as const;
const TLDS = ['.com', '.io', '.net', '.app', '.dev', '.shop'] as const;

function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[Math.floor(rng.next() * items.length)];
  if (item === undefined) throw new Error('pick() needs a non-empty list');
  return item;
}

/** A random, plausible domain name (e.g. "pixelcart.io") not already in `taken`. Deterministic per RNG state. */
export function generateDomainName(rng: Rng, taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const name = `${pick(rng, FIRST)}${pick(rng, SECOND)}${pick(rng, TLDS)}`;
    if (!taken.has(name)) return name;
  }
  // Practically unreachable with 2,400 combinations; keeps the name unique anyway.
  const base = `${pick(rng, FIRST)}${pick(rng, SECOND)}`;
  let suffix = 2;
  while (taken.has(`${base}${suffix}.com`)) suffix++;
  return `${base}${suffix}.com`;
}
