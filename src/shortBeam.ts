// A short right stem can meet a descending triple beam less than one
// space below the head. Trace all three strokes and their white channels.
export function shortTripleBeam(x: number, y: number, d: number, pixel: (x: number, y: number) => number) {
  if (d < 10) return false
  for (let cx = Math.round(x + 0.43 * d); cx <= x + 0.65 * d; cx++) {
    let length = 0
    while (length < d * 1.6 && pixel(cx, y + length)) length++
    if (length < 0.78 * d || length > 1.5 * d) continue
    for (const slope of [0.3, 0.4, 0.5]) {
      for (const start of [0.75, 0.85, 0.95, 1.05]) {
        if (
          [0.16, 0.42, 0.68].every((u) => {
            const at = (v: number) => pixel(cx + u * d, y + (start + u * slope + v) * d)
            return at(0) && at(0.7) && at(1.4) && (!at(0.35) || !at(1.05))
          })
        )
          return true
      }
    }
  }
  return false
}
