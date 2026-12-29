type Staff = { y: number; d: number }
export const outerSteps = 17

// Ledger lines extend beyond both sides of the head. In the gap
// between staves they identify the parent staff even across the midpoint.
export function ledgers(
  x: number,
  y: number,
  s: Staff,
  dir: number,
  black: (x: number, y: number) => number,
  fromStaff = false,
) {
  const edge = s.y + (dir === 1 ? 4 * s.d : 0)
  let count = 0
  for (let k = 1; k <= Math.min(8, ((y - edge) * dir) / s.d + 0.18); k++) {
    const cy = edge + dir * k * s.d
    const line = [-0.1, -0.05, 0, 0.05, 0.1].some((v) =>
      [-0.72, -0.35, 0, 0.35, 0.72].every((u) => black(x + u * s.d, cy + v * s.d)),
    )
    if (line) count++
    // When deciding between the two staves, two distant lines on a
    // chord and a nearby beam must not add up to a chain of ledgers.
    else if (fromStaff && k <= 2) return 0
  }
  return count
}

// Far outside a staff, require a chain of ledger lines back to it.
// Tolerate one obscured line and small shifts caused by rasterisation.
export function hasLedgerSupport(
  x: number,
  y: number,
  k: number,
  s: Staff,
  black: (x: number, y: number) => number,
) {
  const steps = Math.max(-k, k - 8)
  if (steps <= 10) return true
  const dir = k < 0 ? -1 : 1
  const edge = s.y + (dir === 1 ? 4 * s.d : 0)
  return [-0.08, 0, 0.08].some((dx) => {
    const cx = x + dx * s.d
    return (
      ledgers(cx, edge + 2 * dir * s.d, s, dir, black) === 2 &&
      ledgers(cx, y, s, dir, black) >= Math.floor(steps / 2) - 1
    )
  })
}
