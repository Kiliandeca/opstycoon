/** A phone, upright or on its side (D212). The same condition is in the CSS modules' media queries. */
const SMALL_SCREEN = '(max-width: 640px), (max-height: 500px)';

export function isSmallScreen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(SMALL_SCREEN).matches;
}
