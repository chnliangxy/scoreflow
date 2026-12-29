import { staffSpace } from './noteEdit.ts'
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
          // The ends of adjacent ledger lines can resemble the slopes
          // of a short tie. Require ink across the gap at its apex.
          if (
            span < 2 * d &&
            ![-0.08, 0, 0.08].some((v) => pixel(start + span / 2, a.y + side * d * (offset + rise + v)))
          )
            continue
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

// For faint or shallow ties, fit a curve from the visible apex. Both
// slopes need isolated ink so a horizontal rule cannot complete the arch.
function fittedArc(x: number, z: number, y: number, d: number, pixel: Pixel) {
  for (const side of [1, -1])
    for (const inset of [0.55, 0.8, 1.05]) {
      const s = x + inset * d,
        w = z - x - inset * d * 2
      if (w < 0.88 * d) continue
      for (let level = 0.25; level < 1.56; level += 0.06) {
        const v = y + side * level * d
        if (
          (pixel(s + 0.1 * w, v) && pixel(s + 0.9 * w, v)) ||
          !pixel(s + w / 2, v) ||
          pixel(s + w / 2, v + side * d * 0.2) ||
          pixel(s + w / 2, v - side * d * 0.2)
        )
          continue
        for (let r = 0.3; r < Math.min(level + 0.15, 1.1); r += 0.08) {
          let hit = 0,
            clear = 0,
            curved = [0, 0]
          for (let i = 1; i < 16; i++) {
            const t = i / 16,
              u = s + w * t,
              q = v - side * d * r * (2 * t - 1) ** 2
            for (const k of [0, 0.055, -0.055, 0.1, -0.1]) {
              if (!pixel(u, q + k * d)) continue
              hit++
              if (pixel(u, q - 0.21 * d) || pixel(u, q + 0.21 * d)) break
              clear++
              if (!pixel(u + (t < 0.5 ? 1 : -1) * w * 0.27, q + k * d)) curved[Number(t > 0.5)]++
              break
            }
            if (i - hit > 1) break
          }
          if (hit >= 14 && clear >= 9 && curved.every((c) => c >= 2)) return true
        }
      }
    }
  return false
}

// In tightly stacked grey chords a detector can centre a single head
// between two touching heads. Require ink at BOTH original positions.
function splitStack(bar: Bar, prev: Bar | undefined, d: number, grey: (n: Note, d: number) => boolean) {
  const expanded = new Set<Note>()
  const notes = bar.notes.flatMap((n) => {
    if (n.changed || n.added || n.mute || n.writtenAlter !== undefined || !grey(n, d)) return [n]
    const source = n.t ? bar : prev
    if (!source) return [n]
    // At a line break the same two grey heads can be detected as just
    // their midpoint, or as only the lower head. Project from the previous
    // system and check both positions against the original grey image.
    if (source.row !== bar.row) {
      const pair = source.notes
        .filter(
          (p) =>
            !p.mute &&
            !p.changed &&
            !p.added &&
            Math.abs(p.t + p.d - source.beats) < 0.02 &&
            Math.abs(p.m - n.m) <= 4,
        )
        .map((p) => ({ ...n, y: bar.y + (p.y - source.y), m: p.m }))
        .filter((h) => Math.abs(h.y - n.y) < 1.12 * d && grey(h, d))
      if (
        pair.length !== 2 ||
        Math.abs(Math.abs(pair[0].y - pair[1].y) - d) > 0.12 * d ||
        pair.some((h) => bar.notes.some((o) => o !== n && o.t === 0 && Math.abs(o.y - h.y) < 0.25 * d))
      )
        return [n]
      for (const h of pair) expanded.add(h)
      return pair
    }
    const end = n.t || source.beats
    const near = source.notes.filter(
      (p) => !p.mute && p.t < end && Math.abs(p.t + p.d - end) < 0.02 && Math.abs(p.y - n.y) < 0.68 * d,
    )
    if (near.some((p) => Math.abs(p.y - n.y) < 0.25 * d)) return [n]
    const latest = Math.max(...near.map((p) => p.t))
    const pair = near.filter((p) => p.t === latest && Math.abs(Math.abs(p.y - n.y) - 0.5 * d) < 0.12 * d)
    if (pair.length !== 2 || Math.abs(pair[0].y - pair[1].y) < 0.85 * d) return [n]
    const heads = pair.map((p) => ({ ...n, y: p.y, m: p.m }))
    if (
      !heads.every(
        (h) => grey(h, d) && !bar.notes.some((o) => o !== n && o.t === n.t && Math.abs(o.y - h.y) < d * 0.25),
      )
    )
      return [n]
    for (const h of heads) expanded.add(h)
    return heads
  })
  // Two midpoint detections can recover the same middle chord tone.
  if (expanded.size)
    bar.notes = notes.filter(
      (n, i) =>
        !expanded.has(n) ||
        !notes.slice(0, i).some((o) => expanded.has(o) && o.y === n.y && o.t === n.t && o.m === n.m),
    )
}

// A tie carries a written accidental past the barline. Check the
// vertical staff position before accepting a semitone difference.
function sameStep(a: Bar, p: Note, b: Bar, n: Note) {
  const lower = (bar: Bar, h: Note) => h.y > bar.y + bar.h / 2
  if (lower(a, p) !== lower(b, n)) return false
  const step = (bar: Bar, h: Note) => (h.y - bar.y - (lower(bar, h) ? bar.h : 0)) / staffSpace(bar)
  return Math.abs(step(a, p) - step(b, n)) < 0.28
}

// The tied attack may itself inherit a sign from earlier in its measure.
// An unexplained pitch difference alone must never turn a slur into a tie.
function alteredAttack(bar: Bar, p: Note, d: number) {
  return (
    p.tie ||
    bar.notes.some(
      (q) =>
        q.writtenAlter !== undefined &&
        !q.changed &&
        !q.added &&
        !q.mute &&
        q.t <= p.t &&
        q.m === p.m &&
        Math.abs(q.y - p.y) < 0.25 * d,
    )
  )
}

// Pages are scanned independently. Resolve provisional ties only when
// both adjacent measures are available, before building the timeline.
export function linkPageTies(prev: Bar | undefined, next: Bar | undefined) {
  if (!prev || !next || [prev, next].some((b) => b.notes.some((n) => n.changed || n.added || n.mute))) return
  for (const n of next.notes) {
    if (!n.tie || n.t !== 0) continue
    const prior = prev.notes.filter((p) => {
      const gap = prev.beats - p.t - p.d
      return Math.abs(gap) < 0.02 || (gap > 0 && gap <= 0.25 && p.m === n.m && sameStep(prev, p, next, n))
    })
    const match =
      prior.find((p) => p.m === n.m) ??
      prior.find(
        (p) => n.writtenAlter === undefined && Math.abs(p.m - n.m) === 1 && sameStep(prev, p, next, n),
      )
    if (!match) {
      delete n.tie
      continue
    }
    n.m = match.m
    match.d = prev.beats - match.t
  }
}

export function markTies(
  bars: Bar[],
  spaces: number[],
  pixel: Pixel,
  grey: (n: Note, d: number) => boolean,
  firstPage = true,
) {
  for (const [i, bar] of bars.entries()) {
    const d = spaces[bar.row],
      prev = bars[i - 1]
    splitStack(bar, prev, d, grey)
    const heldColumn = bar.notes.every(
      (o) => grey(o, d) && o.x - bar.x < 7 * d && !o.changed && !o.added && !o.mute,
    )
    for (const n of bar.notes) {
      if (n.added || n.changed || n.mute) continue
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
      // Displaced, shaded whole notes can be assigned a late onset
      // even when the whole voice sustains from the preceding measure.
      if (
        continuation &&
        n.t &&
        prev &&
        prev.notes.some((p) => !p.mute && p.m === n.m && Math.abs(p.t + p.d - prev.beats) < 0.02) &&
        !bar.notes.some((o) => o.t < n.t && o.m === n.m) &&
        ((n.t <= 0.25 && n.x - bar.x < 8 * d) || heldColumn)
      ) {
        if (heldColumn) n.d = bar.beats
        n.t = 0
      }
      const source = n.t ? bar : prev
      if (!source) {
        // timeline validates the pitch and release against the preceding
        // page. An unmatched first note still sounds normally.
        if (!firstPage && continuation) n.tie = true
        continue
      }
      const end = n.t || source.beats
      // Rolled chords can have staggered starts. A grey continuation
      // fixes the release of the most recent matching key in that voice.
      const prior = source.notes
        .filter((p) => {
          if (p.mute || p.t >= end) return false
          const sameRow = source.row === bar.row
          if (sameRow && Math.abs(p.y - n.y) >= d * 0.25) return false
          if (p.m === n.m) return true
          if (p.changed || p.added || n.writtenAlter !== undefined) return false
          const distance = Math.abs(p.m - n.m)
          const adjacent = Math.abs(p.t + p.d - end) < 0.02
          if (!continuation)
            return sameRow && source === prev && adjacent && distance <= 2 && alteredAttack(source, p, d)
          if (!sameRow) return distance === 1 && adjacent && sameStep(source, p, bar, n)
          // A barline resets accidentals, and an octave line can end above a tie.
          return (source === prev && distance <= 2) || (distance % 12 === 0 && adjacent)
        })
        .sort((a, b) => b.t - a.t)[0]
      if (!prior) continue
      const shaded = continuation && (!grey(prior, spaces[source.row]) || prior.tie)
      if (shaded) {
        n.m = prior.m
        if (!prior.changed && !prior.added) prior.d = end - prior.t
      }
      if (prior.m !== n.m) {
        // A black head needs a clear tie. Never extend its predecessor
        // over a rest or let the accidental affect later attacks.
        if (!continuation && tieArc(prior, n, d, pixel)) {
          n.m = prior.m
          n.tie = true
        }
        continue
      }
      const gap = end - prior.t - prior.d
      if (Math.abs(gap) < 0.02 && (shaded || (source.row === bar.row && tieArc(prior, n, d, pixel)))) {
        n.tie = true
        continue
      }
      if (
        source.row !== bar.row ||
        prior.changed ||
        prior.added ||
        Math.abs(gap) > 0.5 ||
        n.x - prior.x > 12 * d ||
        n.x - prior.x < 2 * d
      )
        continue
      if (source.notes.some((o) => o.t > prior.t && o.t < end && Math.abs(o.y - n.y) < 3 * d)) continue
      if (fittedArc(prior.x, n.x, n.y, d, pixel)) {
        prior.d = end - prior.t
        n.tie = true
      }
    }
  }
}
