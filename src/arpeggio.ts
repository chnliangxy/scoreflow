import type { Bar } from './model.ts'
type Pixel = (x: number, y: number) => number

// Follow a narrow, isolated stroke through the chord. A wavy line
// oscillates once per staff space. Ignore rows crossed by ledger lines.
function wave(x: number, top: number, bottom: number, d: number, pixel: Pixel) {
  const radius = Math.round(0.47 * d)
  let sin = 0,
    cos = 0,
    sum = 0,
    s = 0,
    c = 0,
    count = 0
  let last = -1,
    maxGap = 0
  const rows = Math.round(bottom - top + d)
  for (let j = 0; j < rows; j++) {
    const y = top - d / 2 + j
    let width = 0,
      offset = 0,
      first = radius,
      lastInk = -radius
    for (let k = -radius; k <= radius; k++)
      if (pixel(x + k, y)) {
        width++
        offset += k
        first = Math.min(first, k)
        lastInk = k
      }
    if (
      lastInk - first + 1 > width + 1 ||
      width < d * 0.13 ||
      width > d * 0.53 ||
      pixel(x - radius, y) ||
      pixel(x + radius, y)
    )
      continue
    maxGap = Math.max(maxGap, j - last - 1)
    last = j
    const phase = (2 * Math.PI * j) / d
    const centre = offset / width / d
    sin += Math.sin(phase) * centre
    cos += Math.cos(phase) * centre
    sum += centre
    s += Math.sin(phase)
    c += Math.cos(phase)
    count++
  }
  return (
    maxGap < 0.48 * d &&
    rows - last - 1 < 0.48 * d &&
    count >= rows * 0.55 &&
    (Math.hypot(sin - (s * sum) / count, cos - (c * sum) / count) * 2) / count > 0.06
  )
}

export function markArpeggios(bar: Bar, d: number, mid: number, pixel: Pixel) {
  const groups = new Map<number, Bar['notes']>()
  for (const n of bar.notes) {
    delete n.roll
    if (n.mute) continue
    const key = n.y < mid ? n.t : -1 - n.t
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(n)
  }
  for (const notes of groups.values()) {
    if (notes.length < 2) continue
    notes.sort((a, b) => a.y - b.y)
    const top = notes[0].y,
      bottom = notes.at(-1)!.y
    if (bottom - top < d) continue
    const left = Math.min(...notes.map((n) => n.x))
    for (let x = Math.round(left - d); x >= Math.max(bar.x + d * 0.4, left - 3.7 * d); x--) {
      if (!wave(x, top, bottom, d, pixel)) continue
      const step = Math.min(0.09, (Math.min(...notes.map((n) => n.d)) * 0.45) / (notes.length - 1))
      notes
        .sort((a, b) => a.m - b.m)
        .forEach((n, i) => {
          n.roll = i * step
        })
      break
    }
  }
}
