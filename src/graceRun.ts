import type { Bar, Note } from './model.ts'

type Staff = { y: number; d: number }
type Pixel = (x: number, y: number) => number

// Find compact, upward-stemmed ornaments by the stems first. Ordinary
// cues and finger numbers lack a connected beam and a run of tiny heads.
export function graceRuns(bar: Bar, staves: Staff[], pixel: Pixel) {
  const result: { anchor: Note; heads: Note[]; top: number; bottom: number }[] = []
  if (!bar.notes.length) return result
  for (const s of staves) {
    const { d } = s
    const stems: { x: number; y: number; tip: number }[] = []
    const end = bar.x + bar.w
    for (let x = Math.ceil(bar.x); x < end; x++) {
      for (let y = Math.round(s.y - 6 * d); y < s.y + 6 * d; y++) {
        if (!pixel(x, y)) continue
        const tip = y
        while (y < s.y + 6.4 * d && pixel(x, y + 1)) y++
        if (y - tip < 1.64 * d || y - tip > 3.42 * d) continue
        const cy = s.y + (Math.round(2 * ((y - s.y) / d - 0.08)) * d) / 2
        const ink = (dx: number, dy: number) => pixel(x + dx * d, cy + dy * d)
        if (
          !ink(-0.3, -0.14) ||
          !ink(-0.3, 0.14) ||
          !ink(-0.48, 0.1) ||
          (ink(-0.31, 0.36) && ink(-0.31, -0.36) && ink(-0.31, -0.47) && ink(-0.31, 0.47)) ||
          (ink(-0.7, 0.16) && ink(-0.7, -0.16) && ink(-0.7, -0.32) && !ink(-0.7, 0.42))
        )
          continue
        if (stems.some((t) => x - t.x < 0.3 * d && Math.abs(cy - t.y) < 0.28 * d)) continue
        stems.push({ x, y: cy, tip })
      }
    }
    for (let i = 0; i < stems.length; i++) {
      const chain = [stems[i]]
      for (let j = i + 1; j < stems.length; j++) {
        const prev = chain[chain.length - 1],
          next = stems[j]
        if (next.x - prev.x > 1.13 * d) break
        const close = next.x - prev.x < 0.72 * d
        // A steep broken chord can have very short horizontal gaps.
        // Require a change of staff step and the second band of the beam.
        if (next.x - prev.x < 0.45 * d || Math.abs(next.tip - prev.tip) > 0.8 * d) continue
        if (
          close &&
          (Math.abs(next.y - prev.y) < 0.4 * d ||
            Math.abs(next.y - prev.y) > 1.15 * d ||
            ![0.32, 0.62].every((t) =>
              [0.44, 0.54, 0.64, 0.74].some((v) =>
                pixel(prev.x + t * (next.x - prev.x), prev.tip + t * (next.tip - prev.tip) + v * d),
              ),
            ))
        )
          continue
        if (
          [0.28, 0.5, 0.72].every((t) => {
            const x = prev.x + t * (next.x - prev.x),
              y = prev.tip + t * (next.tip - prev.tip)
            return [0.04, 0.13, 0.22].some((v) => pixel(x, y + v * d))
          })
        )
          chain.push(next)
      }
      if (chain.length < 2) continue
      if (chain.length === 2) {
        // Two small heads need stronger evidence than a longer run:
        // two close stems and a narrow white gap between their beams.
        const [first, second] = chain
        if (second.x - first.x > d || Math.abs(first.y - second.y) > 1.1 * d) continue
        const sample = (t: number, v: number) =>
          pixel(first.x + t * (second.x - first.x), first.tip + t * (second.tip - first.tip) + v * d)
        if (![0.3, 0.5, 0.7].every((t) => sample(t, 0.15) && sample(t, 0.65))) continue
        if (![0.3, 0.5, 0.7].some((t) => [0.36, 0.41, 0.46].some((v) => !sample(t, v)))) continue
      }
      const last = chain[chain.length - 1]
      const anchor = bar.notes.find(
        (n) =>
          n.x - last.x > 0.24 * d && n.x - last.x < 1.56 * d && Math.abs(n.y - last.y) < 3 * d && !n.mute,
      )
      if (!anchor) continue
      const heads = chain.map(({ x, y }) => ({
        x: x - 0.28 * d,
        y,
        headW: 0.63 * d,
        headH: 0.56 * d,
        m: 0,
        t: 0,
        d: 0,
        grace: true,
      }))
      result.push({
        anchor,
        heads,
        top: Math.min(...chain.map((v) => v.tip)) - 0.25 * d,
        bottom: Math.max(...chain.map((v) => v.y)) + 0.36 * d,
      })
      i = stems.indexOf(last)
    }
  }
  return result
}
