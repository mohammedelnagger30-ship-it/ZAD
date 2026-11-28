/** Shared so every programmatic scroll obeys the same OS-level motion choice
 * as the CSS transitions. `scrollIntoView({behavior:'smooth'})` is an animation
 * the CSS media query cannot reach, so it has to be decided in JS too. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
