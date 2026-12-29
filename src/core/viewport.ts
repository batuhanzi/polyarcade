/** Same condition as the `@media (max-height: 480px) and (min-aspect-ratio: 3/2)` rules in the game styles */
export const isSidewaysPhone = (): boolean =>
  window.matchMedia('(max-height: 480px) and (min-aspect-ratio: 3/2)').matches;

/** The main pointer is a finger, so there is no hover, right-click or keyboard to rely on */
export const isTouch = (): boolean => window.matchMedia('(pointer: coarse)').matches;
