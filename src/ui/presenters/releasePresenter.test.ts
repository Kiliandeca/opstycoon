import { describe, expect, it } from 'vitest';
import { isFeatureRelease } from '../../sim';
import { formatVersion } from './releasePresenter';

describe('versions (D199)', () => {
  it('are mostly fixes, with a new minor version now and then', () => {
    expect(formatVersion('website', 0)).toBe('v1.0.0');
    let features = 0;
    for (let release = 1; release <= 300; release++) {
      const [, minor, patch] = formatVersion('website', release).split('.').map(Number);
      const [, before, patchBefore] = formatVersion('website', release - 1)
        .split('.')
        .map(Number);
      if (isFeatureRelease('website', release)) {
        features++;
        expect([minor, patch]).toEqual([(before ?? 0) + 1, 0]);
      } else expect([minor, patch]).toEqual([before, (patchBefore ?? 0) + 1]);
    }
    expect(features / 300).toBeGreaterThan(0.12);
    expect(features / 300).toBeLessThan(0.28);
  });
});
