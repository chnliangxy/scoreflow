import type { Bar, Note } from './model.ts'

type Pixel = (x: number, y: number) => number

// The stem of a flat ends just below the bowl. Music fonts range from
// nearly rectangular bowls to narrow, pointed ones. Probe the opening,
// both shoulders and the outer curve, away from the centre staff line.
export function flatAt(x: number, y: number, d: number, pixel: Pixel) {
  const ink = (u: number, v: number) => pixel(x + u * d, y + v * d)
  if (![-1.4, -1.1, -0.8, -0.5, -0.25, 0, 0.32].every((v) => ink(0, v))) return false
  if (ink(0, 0.85) || ink(0.32, -0.8) || ink(0.2, -0.17) || ink(0.2, 0.13)) return false
  if (![-1, 1].every((side) => [0.29, 0.35, 0.41, 0.47, 0.53].some((v) => ink(0.23, side * v)))) return false
  return [0.41, 0.48, 0.55, 0.62, 0.69].some((u) => ink(u, -0.15) && ink(u, 0.06))
}

// Look for two narrow uprights and two substantial cross strokes. A grace
// note's slashed flag can cross its stem but lacks the second upright.
export function accidental(x: number, y: number, d: number, left: number, pixel: Pixel) {
  // Double sharp: four solid corners joined by a narrow diagonal cross.
  // Sample off the centre line so that a staff rule cannot fill the gaps.
  for (let i = Math.max(Math.ceil(left + 0.45 * d), Math.round(x - 1.65 * d)); i <= x - 0.93 * d; i++) {
    const ink = (u: number, v: number) => pixel(i + u * d, y + v * d)
    if (!ink(0, 0) || !ink(-0.29, -0.29) || !ink(0.29, 0.29)) continue
    if (
      [-1, 1].every(
        (v) =>
          !ink(0, 0.33 * v) &&
          !ink(0, 0.66 * v) &&
          [-1, 1].every((u) => ink(u * 0.29, v * 0.29) && ink(u * 0.21, v * 0.22) && ink(u * 0.12, v * 0.12)),
      )
    )
      return 2
  }
  const lines: { x: number; top: number; bottom: number }[] = []
  const lo = Math.max(Math.ceil(left + 0.16 * d), Math.round(x - 2.25 * d))
  for (let i = lo; i <= x - 0.64 * d; i++) {
    if (!pixel(i, y)) continue
    let top = 0,
      bottom = 0
    while (top < 2.4 * d && pixel(i, y - top - 1)) top++
    while (bottom < 2 * d && pixel(i, y + bottom + 1)) bottom++
    if (top + bottom < 1.75 * d || top < 0.58 * d || bottom < 0.38 * d) continue
    lines.push({ x: i, top: top / d, bottom: bottom / d })
  }
  for (const a of lines) {
    if (a.top < 1.1 || a.bottom < 0.57) continue
    for (const b of lines) {
      const width = (b.x - a.x) / d
      if (width < 0.27 || width > 0.73 || b.bottom < 1.08 || b.top < 0.57) continue
      const sharp = a.bottom > 1.1 && b.top > 1.08
      if (!sharp && (a.bottom > 1.06 || b.top > 1.06)) continue
      if (sharp && a.top > 1.9 && b.bottom > 1.9) continue
      const mid = (a.x + b.x) / 2
      if (pixel(mid, y - 0.19 * d) && pixel(mid, y + 0.19 * d)) continue
      const band = (side: number) => {
        let longest = 0,
          run = 0
        for (let j = Math.round(0.22 * d); j <= 0.8 * d; j++) {
          run = pixel(mid, y + side * j) ? run + 1 : 0
          longest = Math.max(run, longest)
        }
        return longest >= 0.2 * d
      }
      if (band(-1) && band(1)) return sharp ? 1 : 0
    }
  }
  for (const a of lines.reverse()) {
    if (a.top < 1.4 || a.bottom > 0.8 || x - a.x < 1.15 * d || x - a.x > 1.95 * d) continue
    if (!flatAt(a.x, y, d, pixel)) continue
    // A double flat has two independent bowls at the same staff position.
    for (let u = Math.ceil(Math.max(left + 0.16 * d, a.x - 1.05 * d)); u < a.x - 0.54 * d; u++)
      if (flatAt(u, y, d, pixel)) return -2
    return -1
  }
}

export function applyAccidentals(
  bar: Bar,
  d: number,
  pixel: Pixel,
  written: (n: Note) => { staff: number; natural: number; octave: number; pitch?: number },
) {
  const changes = new Map<number, number>()
  for (const n of [...bar.notes].sort((a, b) => a.x - b.x)) {
    if (n.added) continue
    const { staff, natural, octave, pitch } = written(n)
    const key = staff * 128 + natural
    const sign = accidental(n.x, n.y, d, bar.x, pixel)
    if (sign !== undefined) {
      n.writtenAlter = sign
      changes.set(key, sign)
    } else delete n.writtenAlter
    const alteration = changes.get(key)
    // Use the current clef and key, even for cached PDF heads. An explicit
    // alteration replaces the key signature instead of stacking on it.
    if (!n.changed && !n.mute) n.m = alteration === undefined ? (pitch ?? n.m) : natural + octave + alteration
  }
}
