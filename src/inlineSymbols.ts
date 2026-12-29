import { accidental, flatAt } from './accidentals.ts'
import type { Bar, Note } from './model.ts'
type Pixel = (x: number, y: number) => number
type Staff = { y: number; d: number }

// A single-measure first ending has a thin roof over the bar and
// downstrokes at BOTH barlines. A slur, beam or ledger line lacks the hooks.
export function firstEnding(bar: Bar, upper: Staff, pixel: Pixel) {
  const { d, y } = upper
  const left = Math.round(bar.x),
    right = Math.round(bar.x + bar.w)
  if (bar.w < 6 * d) return false
  for (let top = Math.max(1, Math.floor(y - 9 * d)); top < y - 2 * d; top++) {
    let n = 0
    for (let i = 1; i <= 24; i++) n += pixel(left + ((right - left) * i) / 25, top)
    if (n < 23) continue
    const hook = (x: number) => {
      for (let j = Math.round(x - d * 0.7); j <= x + d * 0.7; j++) {
        if (!pixel(j, top) || pixel(j, top - 0.35 * d)) continue
        if ([0.35, 0.65, 1, 1.35, 1.7].every((u) => pixel(j, top + u * d))) return true
      }
      return false
    }
    if (hook(left) && hook(right)) return true
  }
  return false
}

// The bass positions are one space lower, even when the bass clef
// appears on the upper staff. Normalise both staves to treble positions.
export function keySignature(
  left: number,
  right: number,
  staves: (Staff & { treble: boolean })[],
  pixel: Pixel,
  previous?: number,
) {
  const header = previous === undefined
  const staffs = staves.map(({ y, d, treble }) => ({ y: treble ? y : y + d, d }))
  const d = staffs[0].d
  const sharp = [0, 1.5, -0.5, 1, 2.5, 0.5, 2],
    flat = [2, 0.5, 2.5, 1, 3, 1.5, 3.5]
  const stop = Math.min(right, left + 18 * d)
  // Test the two uprights independently. Naturals have staggered ends.
  function pair(at: number, v: number, natural: boolean) {
    const line = (x: number, lo: number, hi: number) =>
      staffs.every((s) => {
        const start = Math.round(s.y + (v + lo) * s.d),
          end = Math.round(s.y + (v + hi) * s.d)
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
        // Stacked thirds in both hands can mimic the two uprights of
        // a sharp. Its centre must be open on at least one side of the rule.
        if (staffs.some((s) => [-0.19, 0.19].every((dy) => pixel((x + u) / 2, s.y + (v + dy) * s.d))))
          continue
        if (
          !staffs.every((s) =>
            [-1, 1].every((sign) =>
              [0.33, 0.46, 0.58, 0.67].some((offset) => pixel((x + u) / 2, s.y + (v + sign * offset) * s.d)),
            ),
          )
        )
          continue
        return u
      }
    }
  }
  let at = left + d * (header ? 3.7 : 0.28),
    cancel = 0
  if (!header) {
    for (const v of previous > 0 ? sharp : flat) {
      const x = pair(at, v, true)
      if (!x) break
      cancel++
      at = x + d * 0.28
    }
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
        if (!staffs.every((s) => flatAt(x, s.y + v * s.d, s.d, pixel))) continue
        at = x + 0.84 * d
        count--
        found = true
        break
      }
      if (!found) break
    }
  }
  if ((!count && !cancel) || (!cancel && Math.abs(count) === 1 && previous === count)) return
  return { count, end: at + (header && count > 0 ? 0.27 : 0.17) * d }
}

// A slashed grace has a small solid head, a short stem and crossing diagonal
// strokes. Anchor it to the following note so flags and fingerings stay out.
export function graceHeads(bar: Bar, a: Staff, b: Staff, pixel: Pixel) {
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
          // A crossbar and upright of a sharp can look like a grace
          // head and stem. Do not use the same ink for both symbols.
          if (anchor.x - x < 1.9 * d && accidental(anchor.x, anchor.y, d, bar.x, pixel) !== undefined)
            continue
          result.push({
            grace: {
              x,
              y,
              m: 0,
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
