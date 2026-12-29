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
          (ink(-0.31, 0.36) && ink(-0.31, -0.36)) ||
          ink(-0.7, 0.16)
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
        if (next.x - prev.x < 0.72 * d || Math.abs(next.tip - prev.tip) > 0.62 * d) continue
        if (
          [0.28, 0.5, 0.72].every((t) => {
            const x = prev.x + t * (next.x - prev.x),
              y = prev.tip + t * (next.tip - prev.tip)
            return [0.04, 0.13, 0.22].some((v) => pixel(x, y + v * d))
          })
        )
          chain.push(next)
      }
      if (chain.length < 3) continue
      const last = chain[chain.length - 1]
      const anchor = bar.notes.find(
        (n) =>
          n.x - last.x > 0.39 * d && n.x - last.x < 1.56 * d && Math.abs(n.y - last.y) < 3 * d && !n.mute,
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
