// Small inline clefs, sampled in eighths of a staff space. Skip staff
// lines and check both strokes and the open spaces inside the glyph.
const treble = [
  [2, 7, 8, 9, 10],
  [5, 6, 7, 11],
  [10, 9, 10],
  [13, 6, 7, 8],
  [17, 3, 4, 5],
  [19, 2, 3, 7, 8, 10, 11, 12],
  [22, 1, 2, 5, 14],
  [26, 3, 7, 13],
  [28, 6, 7, 8, 9],
  [34, 4, 5, 6, 7],
  [37, 6, 7, 8],
]
const bass = [
  [6, 4, 5, 6, 7],
  [9, 2, 3, 4, 9, 10, 11, 14],
  [11, 2, 3, 4, 5, 9, 10, 11],
  [13, 9, 10, 11, 14],
  [15, 8, 9, 10],
  [17, 7, 8, 9],
  [20, 5],
  [22, 2, 3],
]
export function clefChanges(
  s: { x: number; y: number; d: number; end: number },
  pixel: (x: number, y: number) => number,
) {
  const changes: { x: number; high: boolean }[] = []
  const unit = s.d / 8
  for (const [high, mask] of [
    [true, treble],
    [false, bass],
  ] as const) {
    const samples = mask.flatMap(([row, ...cols]) =>
      Array.from({ length: 15 }, (_, i) => ({ row, i, on: cols.includes(i) })).filter(
        ({ i, on }) => on || ((high || i < 13) && cols.every((c) => Math.abs(c - i) > 1)),
      ),
    )
    let last = -Infinity,
      best = 0
    for (let x = Math.round(s.x + 4 * s.d); x < s.end - 14 * unit; x++)
      for (const shift of high ? [0] : [0, 0.45, -0.45]) {
        let errors = 0
        for (const { row, i, on } of samples) {
          if (
            Boolean(pixel(x + i * unit, s.y + (row + shift) * unit)) !== on &&
            ++errors > samples.length * 0.18
          )
            break
        }
        if (errors > samples.length * 0.18) continue
        if (x - last > s.d) {
          best = Infinity
          changes.push({ x, high })
        }
        if (errors < best) {
          changes[changes.length - 1].x = x + 7 * unit
          best = errors
        }
        last = x
      }
  }
  return changes.sort((a, b) => a.x - b.x)
}
