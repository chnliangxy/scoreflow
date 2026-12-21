// A short ease-in/out with a definite stop, independent of refresh rate.
export function shiftPosition(start: number, target: number, elapsedMs: number) {
  const duration = Math.min(320, 200 + Math.abs(target - start) * 0.28)
  if (elapsedMs >= duration) return target
  const t = Math.max(0, elapsedMs / duration)
  return start + (target - start) * t * t * (3 - 2 * t)
}
