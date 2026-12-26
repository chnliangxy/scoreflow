import type { Bar, Note } from './model.ts'
type Pixel = (x: number, y: number) => number
type Staff = { y: number; d: number }

// The two staves print a key change at the same x, one space lower in bass.
// Test the two verticals independently: naturals have staggered ends.
export function inlineKey(left: number, right: number, a: Staff, b: Staff, pixel: Pixel, previous: number) {
  const d = a.d
  const sharp = [0, 1.5, -0.5, 1, 2.5, 0.5, 2],
    flat = [2, 0.5, 2.5, 1, 3, 1.5, 3.5]
  const stop = Math.min(right, left + 18 * d)
  function pair(at: number, v: number, natural: boolean) {
    const line = (x: number, lo: number, hi: number) =>
      [a, b].every((s, i) => {
        const start = Math.round(s.y + (v + i + lo) * s.d),
          end = Math.round(s.y + (v + i + hi) * s.d)
        let gaps = 0
        for (let y = start; y <= end; y++) if (!pixel(x, y)) gaps++
        return gaps <= Math.floor(0.12 * (end - start + 1))
      })
    for (let x = Math.round(at); x < Math.min(stop, at + 1.65 * d); x++) {
      if (!line(x, -1.22, natural ? 0.55 : 1.18)) continue
      for (let u = x + Math.ceil(0.29 * d); u <= x + 0.72 * d; u++) {
        if (!line(u, natural ? -0.54 : -1.18, 1.2)) continue
        if (natural && (line(x, 0.94, 1.28) || line(u, -1.28, -0.94))) continue
        if (!natural && line(x, -1.9, 1.9)) continue
        if (
          ![a, b].every((s, i) =>
            [-1, 1].every((sign) =>
              [0.33, 0.46, 0.58, 0.67].some((offset) =>
                pixel((x + u) / 2, s.y + (v + i + sign * offset) * s.d),
              ),
            ),
          )
        )
          continue
        return u
      }
    }
  }
  let at = left + d * 0.28,
    cancel = 0
  const old = previous > 0 ? sharp : flat
  for (const v of old) {
    const x = pair(at, v, true)
    if (!x) break
    cancel++
    at = x + d * 0.28
  }
  let count = 0
  for (const v of sharp) {
    const x = pair(at, v, false)
    if (!x) break
    count++
    at = x + d * 0.28
  }
  if (!count) {
    for (const v of flat) {
      let found = false
      for (let x = Math.round(at); x < Math.min(stop, at + d * 1.4); x++) {
        if (
          ![a, b].every((s, i) => {
            const ink = (dx: number, dy: number) => pixel(x + dx * d, s.y + (v + i + dy) * s.d)
            return (
              [-1.6, -1.3, -0.9, -0.6, -0.3, 0.28].every((y) => ink(0, y)) &&
              !ink(0, 0.85) &&
              !ink(0.26, -0.84) &&
              ink(0.26, -0.32) &&
              ink(0.26, 0.32) &&
              [0.42, 0.54, 0.64].some((u) => ink(u, -0.12) && ink(u, 0.08))
            )
          })
        )
          continue
        at = x + 0.84 * d
        count--
        found = true
        break
      }
      if (!found) break
    }
  }
  if ((!count && !cancel) || (!cancel && Math.abs(count) === 1 && previous === count)) return
  return { count, end: at + 0.17 * d }
}

// A slashed grace has a small solid head, a short stem and crossing diagonal
// strokes. Anchor it to the following note so flags and fingerings stay out.
export function graceHeads(
  bar: Bar,
  a: Staff,
  b: Staff,
  pixel: Pixel,
  pitch: (pt: { x: number; y: number }) => number,
) {
  const mid = (a.y + 4 * a.d + b.y) / 2
  const result: { grace: Note; anchor: Note }[] = []
  for (const anchor of bar.notes) {
    const s = anchor.y < mid ? a : b,
      d = s.d
    if (anchor.added || anchor.grace || (anchor.headW ?? 0) > 1.4 * d) continue
    const cy = Math.round(((anchor.y - s.y) * 2) / d)
    outer: for (const delta of [1, -1, 2, -2, 0, 3, -3, 4, -4]) {
      const y = s.y + ((cy + delta) * d) / 2
      for (
        let x = Math.round(anchor.x - 1.12 * d);
        x >= Math.max(bar.x + 0.32 * d, anchor.x - 2.75 * d);
        x--
      ) {
        const ink = (u: number, v: number) => pixel(x + u * d, y + v * d)
        if (
          !ink(0, -0.16) ||
          !ink(0, 0.16) ||
          !ink(-0.19, 0.1) ||
          !ink(0.18, -0.1) ||
          ink(0, -0.4) ||
          ink(0, 0.4) ||
          ink(-0.51, 0.15)
        )
          continue
        if (bar.notes.some((n) => Math.abs(n.x - x) < d * 0.75 && Math.abs(n.y - y) < d * 0.7)) continue
        for (let stem = Math.round(x + 0.2 * d); stem <= x + 0.46 * d; stem++) {
          let len = 0
          while (len < 3.5 * d && pixel(stem, y - len)) len++
          if (len < 1.65 * d || len > 3.25 * d) continue
          const hit = (u: number, v: number) => pixel(stem + u * d, y - len + v * d)
          const near = (u: number, v: number) => [-0.1, 0, 0.1].some((t) => hit(u, v + t))
          // Slash rises across the stem, flag descends to its right.
          if (
            ![0.83, 1, 1.17, 1.34].some(
              (k) => near(-0.22, k + 0.18) && near(0.26, k - 0.22) && near(0.57, k - 0.48),
            )
          )
            continue
          if (!near(0.2, 0.55) || ![0.85, 1, 1.15, 1.3].some((t) => near(0.52, t))) continue
          result.push({
            grace: {
              x,
              y,
              m: pitch({ x, y }),
              t: 0,
              d: 0.125,
              headW: d * 0.68,
              headH: d * 0.58,
              grace: true,
            },
            anchor,
          })
          break outer
        }
      }
    }
  }
  return result
}
