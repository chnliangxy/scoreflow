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
// A lower bowl with the dots flanking the middle rule.
const lowBass = [
  [7, 5, 6],
  [9, 2, 8, 9, 13, 14],
  [10, 1, 2, 8, 9, 10, 13, 14],
  [12, 1, 2, 3, 4, 5, 9, 10, 11],
  [13, 1, 2, 3, 4, 9, 10, 11],
  [14, 2, 3, 8, 9, 10, 13, 14],
  [17, 8, 9],
  [19, 6, 7],
  [22, 2, 3],
]
// Larger change clefs have a lower treble hook and wider bass bowl.
// Keep a separate mask so the whitespace between strokes stays selective.
const tallTreble = [
  [-2, 9, 10, 11],
  [3, 7, 8, 12, 13],
  [6, 7, 8, 11, 12],
  [10, 8, 9, 10],
  [13, 5, 6, 7],
  [18, 2, 3, 4, 9, 10, 11],
  [21, 1, 2, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  [26, 2, 6, 10, 11, 15],
  [30, 6, 7, 8, 9, 10, 11],
  [34, 12],
  [37, 4, 5, 6, 7, 8, 12],
]
const wideBass = [
  [2, 5, 6, 7],
  [5, 2, 10, 11, 12, 15, 16],
  [7, 1, 2, 3, 4, 5, 11, 12],
  [10, 1, 2, 3, 4, 5, 11, 12],
  [12, 10, 11, 12, 15, 16],
  [14, 9, 10, 11],
  [18, 7, 8],
  [21, 4, 5],
  [22, 3, 4],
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
    [false, lowBass],
    [true, tallTreble],
    [false, wideBass],
  ] as const) {
    const samples = mask.flatMap(([row, ...cols]) =>
      Array.from({ length: mask === tallTreble || mask === wideBass ? 17 : 15 }, (_, i) => ({
        row,
        i,
        on: cols.includes(i),
      })).filter(({ i, on }) => on || ((high || i < 13) && cols.every((c) => Math.abs(c - i) > 1))),
    )
    const limit = samples.length * 0.18
    let last = -Infinity,
      best = 0
    for (let x = Math.round(s.x + 4 * s.d); x < s.end - 14 * unit; x++)
      for (const shift of high && mask === treble ? [0] : [0, 0.45, -0.45]) {
        let errors = 0
        for (const { row, i, on } of samples) {
          if (Boolean(pixel(x + i * unit, s.y + (row + shift) * unit)) !== on && ++errors > limit) break
        }
        if (errors > limit) continue
        if (!high) {
          // A cluster of stems can resemble the bowl, but a bass clef
          // also has two isolated dots to its right, one per staff space.
          const wide = mask === wideBass
          const dots = [-1, 0, 1].some((dx) => {
            const hit = (row: number) =>
              pixel(x + (dx + (wide ? 15.5 : 14)) * unit, s.y + (row + shift) * unit)
            return (
              (mask === lowBass ? [10, 14] : [wide ? 5 : 9, wide ? 11 : 13]).every((row) =>
                [-0.6, 0, 0.6].some((dy) => hit(row + dy)),
              ) &&
              !hit(wide ? 2 : 5) &&
              !hit(wide ? 14 : 18)
            )
          })
          if (!dots || (mask === lowBass && errors > samples.length * 0.13)) continue
          // A barline through the left edge of a compact bass clef fills
          // several samples that would be white on an isolated clef.
          if (
            mask === bass &&
            errors > samples.length * 0.14 &&
            ![0, 1, 2, 3].some((dx) => [3, 6, 18, 22, 27].every((v) => pixel(x + dx * unit, s.y + v * unit)))
          )
            continue
        }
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
  return changes
    .sort((a, b) => a.x - b.x)
    .filter((c, i) => !i || c.high !== changes[i - 1].high || c.x - changes[i - 1].x > s.d)
}
