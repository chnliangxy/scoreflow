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
  const step = Math.max(1, Math.floor(d / 16))
  for (let k = -10; k <= 18; k++) {
    const y = staff.y + (k * d) / 2
    let first = -1,
      last = -1
    const finish = () => {
      if (first < 0) return
      const x = (first + last) / 2
      first = -1
      for (const dir of [-1, 1]) {
        for (let i = Math.round(0.44 * d); i <= d * 0.72; i++) {
          let j = Math.round(0.22 * d)
          while (j <= 1.65 * d && pixel(x - dir * i, y + dir * j)) j++
          if (j > 1.65 * d) return
        }
      }
      heads.push({ x, y, k })
    }
    for (let x = Math.round(left); x < right; x += step) {
      if (!pixel(x - 0.62 * d, y - 0.16 * d) || !pixel(x + 0.62 * d, y - 0.16 * d)) continue
      if (!pixel(x - 0.62 * d, y + 0.16 * d) || !pixel(x + 0.62 * d, y + 0.16 * d)) continue
      if (pixel(x, y - 0.16 * d) || pixel(x, y + 0.16 * d)) continue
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
      if (inside > 1 || outside > 1 || edges < 4 || flanks < 7) continue
      if (first >= 0 && x - last > d * 0.5) finish()
      if (first < 0) first = x
      last = x
    }
    finish()
  }
  return heads
}
