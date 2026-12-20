/**
 * Smooth, deterministic noise for values that wander a little (I-155's stand-in): a value in
 * [-1, 1] for a key at a time, drifting from one random point to the next every `periodSeconds`.
 * It hashes the key and the period's index, so it draws nothing from the simulation's RNG and the
 * same world shows the same wobble.
 */
export function smoothNoise(key: string, time: number, periodSeconds: number): number {
  const position = Math.max(0, time) / periodSeconds;
  const index = Math.floor(position);
  const t = position - index;
  const eased = t * t * (3 - 2 * t);
  const from = pointOf(key, index);
  const to = pointOf(key, index + 1);
  return from + (to - from) * eased;
}

/**
 * A point in [-1, 1] for a key and an index: FNV-1a over both, then murmur3's final mix, since
 * FNV alone barely changes its high bits when only the last character differs.
 */
function pointOf(key: string, index: number): number {
  let hash = 0x811c9dc5;
  const text = `${key}#${index}`;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return ((hash >>> 0) / 0xffffffff) * 2 - 1;
}
