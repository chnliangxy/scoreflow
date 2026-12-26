import { outerSteps, hasLedgerSupport } from './ledger.ts'
type Staff = { x: number; y: number; d: number; end: number }
type WholeHead = { x: number; y: number; k: number }

// Whole notes have wide, heavy flanks and a narrow tilted opening. Sample
// above and below the centre so both staff and ledger lines can cross it.
export function wholeHeads(
  pixel: (x: number, y: number) => number,
  staff: Staff,
  left: number,
  right: number,
): WholeHead[] {
  const { d } = staff
  if (d < 8) return []
  const heads: WholeHead[] = []
  const crowded: WholeHead[] = []
  const stemmed = new Set<WholeHead>()
  const step = Math.max(1, Math.floor(d / 16))
  for (let k = -outerSteps; k <= 8 + outerSteps; k++) {
    const y = staff.y + (k * d) / 2
    let first = -1,
      last = -1
    const finish = () => {
      if (first < 0) return
      const x = (first + last) / 2
      first = -1
      if (!hasLedgerSupport(x, y, k, staff, pixel)) return
      const head = { x, y, k }
      heads.push(head)
      for (const dir of [-1, 1]) {
        for (let i = Math.round(0.44 * d); i <= d * 0.72; i++) {
          let j = Math.round(0.22 * d)
          while (j <= 1.65 * d && pixel(x - dir * i, y + dir * j)) j++
          if (j > 1.65 * d) stemmed.add(head)
        }
      }
    }
    for (let x = Math.round(left); x < right; x += step) {
      if (!pixel(x - 0.62 * d, y - 0.16 * d) || !pixel(x + 0.62 * d, y - 0.16 * d)) continue
      if (!pixel(x - 0.62 * d, y + 0.16 * d) || !pixel(x + 0.62 * d, y + 0.16 * d)) continue
      if (!pixel(x - 0.5 * d, y - 0.17 * d) || pixel(x, y - 0.16 * d) || pixel(x, y + 0.16 * d)) continue
      let edges = 0,
        inside = 0,
        outside = 0,
        flanks = 0
      for (const sign of [-1, 1]) {
        inside += pixel(x + sign * 0.1 * d, y + sign * 0.27 * d)
        inside += pixel(x - sign * 0.08 * d, y + sign * 0.15 * d)
        for (const dx of [-0.25, 0, 0.25]) edges += pixel(x + dx * d, y + sign * 0.43 * d)
        for (const dx of [-0.89, 0.89]) outside += pixel(x + dx * d, y + sign * 0.17 * d)
        for (const dx of [-0.5, -0.41, 0.41, 0.5]) flanks += pixel(x + dx * d, y + sign * 0.24 * d)
      }
      if (inside > 1 || edges < 4 || flanks < 7) continue
      if (outside > 1) {
        // A displaced whole head can touch two stacked neighbours on one
        // side. Require a complete rim and opening before reconsidering it.
        if (outside === 2 && edges === 6 && flanks === 8 && !inside) crowded.push({ x, y, k })
        continue
      }
      if (first >= 0 && x - last > d * 0.5) finish()
      if (first < 0) first = x
      last = x
    }
    finish()
  }
  // Touching whole heads can form a solid vertical edge like a stem.
  const accepted = heads.filter(
    (h) =>
      !stemmed.has(h) ||
      heads.some((o) => !stemmed.has(o) && Math.abs(h.k - o.k) === 2 && Math.abs(h.x - o.x) < 0.2 * d),
  )
  for (const h of crowded) {
    if (!hasLedgerSupport(h.x, h.y, h.k, staff, pixel)) continue
    if (accepted.some((o) => o.k === h.k && Math.abs(o.x - h.x) < d)) continue
    for (const side of [-1, 1]) {
      if (
        ![-1, 1].every((delta) =>
          accepted.some((o) => o.k === h.k + delta && Math.abs((o.x - h.x) * side - 1.4 * d) < 0.2 * d),
        )
      )
        continue
      const peers = crowded.filter((o) => o.k === h.k && Math.abs(o.x - h.x) < d * 0.5)
      accepted.push({ ...h, x: (h.x + peers.at(-1)!.x) / 2 })
      break
    }
  }
  // Three or more touching whole notes can make *both* outer rims
  // continuous. Verify repeated white openings and independent top/bottom
  // rims rather than requiring a neighbouring head with a broken edge.
  // The space between a roll sign and two stacked heads can resemble
  // another opening. A genuine offset whole head sits a full head away.
  return stackedWholes(pixel, staff, left, right, accepted).filter(
    (h) =>
      ![-1, 1].every((delta) =>
        accepted.some((o) => o.k === h.k + delta && o.x - h.x > 0.75 * d && o.x - h.x < 1.15 * d),
      ),
  )
}

export function stackedWholes(
  pixel: (x: number, y: number) => number,
  staff: Staff,
  left: number,
  right: number,
  accepted: WholeHead[] = [],
) {
  const d = staff.d
  const stacks: WholeHead[] = []
  for (let k = -outerSteps; k <= 8 + outerSteps; k++) {
    const y = staff.y + (k * d) / 2
    for (let x = Math.ceil(left); x < right; x++) {
      if (!pixel(x - 0.5 * d, y - 0.17 * d) || pixel(x, y - 0.16 * d) || pixel(x, y + 0.16 * d)) continue
      const hit = (u: number, v: number) => pixel(x + u * d, y + v * d)
      if (
        ![-1, 1].every(
          (sign) =>
            hit(0.5 * sign, -0.17) && hit(0.5 * sign, 0.17) && hit(0.6 * sign, 0.12) && hit(0, sign * 0.46),
        )
      )
        continue
      if (hit(-0.91, -0.2) || hit(0.91, 0.2) || hit(-0.08, -0.24) || hit(0.08, 0.24)) continue
      if (hasLedgerSupport(x, y, k, staff, pixel)) stacks.push({ x, y, k })
    }
  }
  for (const h of stacks) {
    if (accepted.some((o) => o.k === h.k && Math.abs(o.x - h.x) < d)) continue
    const has = (delta: number) => stacks.some((o) => o.k === h.k + delta && Math.abs(o.x - h.x) < 0.19 * d)
    if ((has(-2) && has(2)) || (has(-2) && has(-4)) || (has(2) && has(4))) accepted.push(h)
  }
  return accepted
}
