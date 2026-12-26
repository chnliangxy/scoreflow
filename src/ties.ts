import type { Bar, Note } from './model.ts'
type Pixel = (x: number, y: number) => number

// Trace a thin arch between two heads. Require ink on both slopes and
// whitespace inside the arch so staff lines and beams cannot act as ties.
export function tieArc(a: Note, b: Note, d: number, pixel: Pixel) {
  if (Math.abs(a.y - b.y) > 0.2 * d || b.x - a.x < 1.65 * d) return false
  for (const side of [-1, 1]) {
    for (const inset of [0.42, 0.7, 0.95]) {
      const start = a.x + inset * d,
        span = b.x - a.x - 2 * inset * d
      if (span < 0.8 * d) continue
      for (const offset of [0, 0.25, 0.5, 0.75])
        for (const rise of [0.4, 0.6, 0.8, 1]) {
          let hits = 0,
            clear = 0,
            curved = 0
          for (let i = 1; i < 12; i++) {
            const t = i / 12,
              x = start + t * span,
              y = a.y + side * d * (offset + 4 * rise * t * (1 - t))
            for (const delta of [0, -0.065, 0.065]) {
              const v = y + delta * d
              if (!pixel(x, v)) continue
              hits++
              if (!pixel(x - span * 0.24, v) || !pixel(x + span * 0.24, v)) curved++
              break
            }
            if (!pixel(x, y - side * d * 0.23) && !pixel(x, y + side * d * 0.23)) clear++
          }
          if (hits >= 10 && clear >= 7 && curved >= 5) return true
        }
    }
  }
  return false
}

export function markTies(bars: Bar[], spaces: number[], pixel: Pixel, grey: (n: Note, d: number) => boolean) {
  for (const [i, bar] of bars.entries()) {
    const d = spaces[bar.row],
      prev = bars[i - 1]
    for (const n of bar.notes) {
      if (n.added || n.changed) continue
      delete n.tie
      const continuation = grey(n, d)
      // A displaced second in a grey chord can sit across the stem.
      if (continuation && n.t) {
        const anchor = bar.notes.find(
          (p) =>
            p.t === 0 &&
            grey(p, d) &&
            Math.abs(Math.abs(p.y - n.y) - d / 2) < d * 0.15 &&
            Math.abs(n.x - p.x - d * 1.1) < d * 0.2,
        )
        if (anchor) {
          n.t = 0
          n.d = anchor.d
        }
      }
      const source = n.t ? bar : prev
      if (!source) continue
      const end = n.t || source.beats
      // Rolled chords can have staggered starts. A grey continuation
      // fixes the release of the most recent matching key in that voice.
      const prior = source.notes
        .filter(
          (p) =>
            (p.m === n.m ||
              (continuation && source === prev && source.row === bar.row && Math.abs(p.m - n.m) <= 2)) &&
            !p.mute &&
            p.t < end &&
            (source.row !== bar.row || Math.abs(p.y - n.y) < d * 0.25),
        )
        .sort((a, b) => b.t - a.t)[0]
      if (!prior) continue
      const shaded = continuation && (!grey(prior, spaces[source.row]) || prior.tie)
      if (shaded) {
        n.m = prior.m
        if (!prior.changed && !prior.added) prior.d = end - prior.t
      }
      if (
        Math.abs(prior.t + prior.d - end) < 0.02 &&
        (shaded || (source.row === bar.row && tieArc(prior, n, d, pixel)))
      )
        n.tie = true
    }
  }
}
