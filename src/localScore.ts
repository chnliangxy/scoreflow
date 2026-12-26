import { outerSteps, hasLedgerSupport, ledgers } from './ledger.ts'
import { inlineKey, graceHeads } from './inlineSymbols.ts'
import { markArpeggios } from './arpeggio.ts'
import { markTies } from './ties.ts'
import { clefChanges } from './clefs.ts'
import { applyAccidentals } from './accidentals.ts'
import { wholeHeads, stackedWholes } from './wholeHeads.ts'
import { timeBar, fitPickup } from './rhythm.ts'
import { readMeter, tempoMark } from './meter.ts'
import type { Bar, Note } from './model.ts'
export type Shape = { x: number; y: number; w: number; h: number }
type Staff = { x: number; end: number; y: number; d: number }
function runs(a: number, b: number, ok: (i: number) => boolean) {
  const out: number[] = []
  for (let i = a; i <= b; i++) {
    if (!ok(i)) continue
    let j = i
    while (i < b && ok(i + 1)) i++
    out.push((j + i) / 2)
  }
  return out
}
function staffRows(data: Uint8ClampedArray, w: number, h: number, paths: Shape[], relaxed = false) {
  const projection = new Uint32Array(h)
  const starts = new Uint32Array(h),
    ends = new Uint32Array(h)
  for (let i = 0; i < h; i++) {
    let start = 0
    let gap = 0
    for (let x = 0; x < w; x++) {
      const j = (i * w + x) * 4
      if (data[j + 1] >= 241 || data[j + 3] < 128) {
        if (!relaxed || ++gap > w * 0.003) start = x + 1
        continue
      }
      gap = 0
      if (x - start > projection[i]) {
        projection[i] = x - start
        starts[i] = start
        ends[i] = x
      }
    }
  }
  // A long beam can touch a staff line and shift the center of its ink
  // band. Only use rows spanning nearly the full local width of that band.
  const lines: number[] = []
  const minimum = w * (relaxed ? 0.16 : 0.28)
  for (let y = 0; y < h; y++) {
    if (projection[y] <= minimum) continue
    const start = y
    let peak = projection[y]
    while (y + 1 < h && projection[y + 1] > minimum) peak = Math.max(peak, projection[++y])
    lines.push(...runs(start, y, (j) => projection[j] >= peak * 0.9))
  }
  const result: Staff[] = []
  for (let i = 0; i + 4 < lines.length; i++) {
    // Reject short, intervening beams without imposing a full-page width
    // threshold on narrow systems at the end of a piece.
    const group = [lines[i]]
    const width = projection[Math.round(lines[i])]
    let next = i + 1
    while (next < lines.length && next <= i + 7 && group.length < 5) {
      const y = lines[next++]
      if (projection[Math.round(y)] >= width * 0.55) group.push(y)
    }
    if (group.length < 5) continue
    const d = (group[4] - group[0]) / 4
    if (d < 5 || d > w * 0.033 || group.some((y, j) => Math.abs(y - group[0] - d * j) > d * 0.09 + 0.5))
      continue
    const limits = group.map((y) => {
      const j = Math.round(y)
      return [starts[j], ends[j]]
    })
    const median = (n: number) => limits.map((pair) => pair[n]).sort((a, b) => a - b)[2]
    const vector = group.map((y) =>
      paths.find((p) => p.w > w * 0.31 && p.h < d * 0.25 && Math.abs(p.y + p.h / 2 - y) < d * 0.12),
    )
    if (vector.every((p) => !!p)) {
      const [a, , , , b] = vector as Shape[]
      result.push({ x: a.x, end: a.x + a.w, y: a.y + a.h / 2, d: (b.y + b.h / 2 - a.y - a.h / 2) / 4 })
    } else result.push({ x: median(0), end: median(1), y: group[0], d })
    i = next - 1
  }
  return result
}
function midi(step: number, key: number) {
  const degree = ((step % 7) + 7) % 7
  const order = key > 0 ? [3, 0, 4, 1, 5, 2, 6] : [6, 2, 5, 1, 4, 0, 3]
  return (
    60 +
    12 * Math.floor(step / 7) +
    [0, 2, 4, 5, 7, 9, 11][degree] +
    (order.indexOf(degree) < Math.abs(key) ? Math.sign(key) : 0)
  )
}
function binary(data: Uint8ClampedArray, w: number, h: number) {
  const ink = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++)
    ink[i] = Number(data[i * 4 + 1] < 196 && data[i * 4] - data[i * 4 + 1] < 110 && data[i * 4 + 3] > 128)
  return ink
}

// A repeat sign has two isolated dots in the middle spaces on both
// staves. Check the same horizontal position to reject clefs and chords.
function repeatDots(
  edge: number,
  direction: number,
  a: Staff,
  b: Staff,
  pixel: (x: number, y: number) => number,
) {
  for (let distance = Math.round(a.d * 0.45); distance <= a.d * 1.8; distance++) {
    const x = edge + direction * distance
    if (
      [a, b].every(({ y, d }) =>
        [1.5, 2.5].every((space) => {
          const at = (dx: number, dy: number) => pixel(x + dx * d, y + (space + dy) * d)
          return (
            at(0, 0) &&
            at(0, 0.08) &&
            at(0, -0.08) &&
            !at(-0.36, 0) &&
            !at(0.36, 0) &&
            !at(0, -0.34) &&
            !at(0, 0.34)
          )
        }),
      )
    )
      return true
  }
  return false
}

// Decode both new imports and the original positions saved by older versions.
function setTiming(
  ink: Uint8Array,
  w: number,
  h: number,
  a: Staff,
  b: Staff,
  bar: Bar,
  written: ReturnType<typeof pitchReader>,
  key: number,
  signatureEnd = bar.x,
) {
  const meter = readMeter(ink, w, h, a, b, bar.x, bar.x + bar.w)
  if (meter) {
    bar.signature = meter.signature
    bar.beats = meter.beats
    bar.notes = bar.notes.filter((n) => n.changed || n.added || n.x > meter.end)
  }
  const pixel = (x: number, y: number) => ink[Math.round(y) * w + Math.round(x)] || 0
  const left = repeatDots(bar.x, 1, a, b, pixel)
  const right = repeatDots(bar.x + bar.w, -1, a, b, pixel)
  if (left || right) bar.repeat = left && right ? 'BOTH' : left ? 'LEFT' : 'RIGHT'
  timeBar(bar, a.d, (a.y + 4 * a.d + b.y) / 2, pixel)
  const ornaments = graceHeads(bar, a, b, pixel, (pt) => written(pt, key).pitch)
  const mid = (a.y + 4 * a.d + b.y) / 2
  for (const { grace, anchor } of ornaments) {
    if (bar.notes.some((n) => n.grace && Math.abs(n.x - grace.x) < 0.6 * a.d)) continue
    const delay = Math.min(0.125, anchor.d / 3)
    if (anchor.t >= delay) {
      grace.t = anchor.t - delay
    } else {
      grace.t = anchor.t
      const lower = anchor.y >= mid
      for (const n of bar.notes.filter(
        (n) => n.t === grace.t && !n.changed && !n.added && n.y >= mid === lower,
      )) {
        n.t += delay
        n.d = Math.max(0.01, n.d - delay)
      }
    }
    grace.d = delay
    bar.notes.push(grace)
  }
  bar.notes.sort((l, r) => l.x - r.x)
  applyAccidentals({ ...bar, x: signatureEnd }, a.d, pixel, written)
  markArpeggios(bar, a.d, (a.y + 4 * a.d + b.y) / 2, pixel)
}

// Grey hollow continuations have white centres and can be crossed by
// black ledger lines. Inspect the two thick arcs away from the centre.
function greyRim(data: Uint8ClampedArray, w: number, x: number, y: number, d: number) {
  let hits = 0
  for (const side of [-1, 1])
    for (const u of [-0.1, 0, 0.1, 0.2, 0.3]) {
      const v = data[(Math.round(y + side * 0.36 * d) * w + Math.round(x - side * u * d)) * 4 + 1]
      if (v > 50 && v < 180) hits++
    }
  return hits >= 7
}

// A black staff line may cut through a grey hollow head. Sample the
// whole oval, excluding white paper, to distinguish shading from edge antialiasing.
function shadedHead(data: Uint8ClampedArray, w: number, { x, y }: Note, d: number) {
  let grey = 0,
    dark = 0
  for (let i = -5; i <= 5; i++)
    for (let j = -4; j <= 4; j++) {
      const v = data[(Math.round(y + j * d * 0.1) * w + Math.round(x + i * d * 0.1)) * 4 + 1]
      if (v < 55) dark++
      else if (v < 185) grey++
    }
  return grey >= 17 && grey > dark * 1.15
}

function finishTies(
  bars: Bar[],
  staffs: Staff[],
  data: Uint8ClampedArray,
  w: number,
  pixel: (x: number, y: number) => number,
  firstPage: boolean,
) {
  const cache = new Map<Note, boolean>()
  markTies(
    bars,
    staffs.filter((_, i) => i % 2 === 0).map((s) => s.d),
    pixel,
    (note, d) => {
      const known = cache.get(note)
      if (known !== undefined) return known
      const grey = shadedHead(data, w, note, d)
      cache.set(note, grey)
      return grey
    },
    firstPage,
  )
}

function outsideTempo(n: Note, tempo: ReturnType<typeof tempoMark>) {
  return (
    !tempo ||
    n.changed ||
    n.added ||
    n.x < tempo.left ||
    n.x > tempo.right ||
    n.y < tempo.top ||
    n.y > tempo.bottom
  )
}

export function retimePage(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bars: Bar[],
  initialBeats: number,
  firstPage = true,
) {
  const ink = binary(data, w, h)
  const staffs = staffRows(data, w, h, [])
  if (!staffs.length || staffs.length % 2 !== 0 || bars.at(-1)?.row !== staffs.length / 2 - 1)
    throw Error('谱行无法对齐')
  let beats = initialBeats
  const tools = symbols(data, ink, w)
  const tempo = tempoMark(ink, w, h, staffs[0])
  const readers = new Map<number, ReturnType<typeof pitchReader>>()
  let currentKey = 0,
    modulated = false
  const updated = bars.map((old) => {
    const bar = {
      ...old,
      beats,
      notes: old.notes
        .filter((n) => outsideTempo(n, tempo))
        .map((n) => ({ ...n }))
        .sort((a, b) => a.x - b.x),
    }
    const a = staffs[2 * bar.row],
      b = staffs[2 * bar.row + 1]
    if (!a || !b || Math.abs(a.y - 2 * a.d - bar.y) > a.d) throw Error('谱行位置已改变')
    let start = bar.x
    if (!readers.has(bar.row)) {
      readers.set(bar.row, pitchReader(a, b, tools))
      currentKey = tools.signature(a, !tools.treble(a, false)).count
      modulated = false
    } else {
      const change = inlineKey(bar.x, bar.x + bar.w, a, b, tools.black, currentKey)
      if (change) {
        currentKey = change.count
        modulated = true
        start = change.end
        bar.notes = bar.notes.filter((n) => n.added || n.changed || n.x > change.end)
      }
    }
    const written = readers.get(bar.row)!
    for (const n of bar.notes) {
      if (n.changed || n.added || n.mute) continue
      const pitch = written(n, currentKey).pitch
      if (modulated) n.m = pitch
      // Reapply octave changes once on cached vector pages, retaining
      // the existing alteration when only the register has changed.
      else if (Math.abs(Math.abs(pitch - n.m) - 12) <= 2) n.m += Math.sign(pitch - n.m) * 12
    }
    // Restore missing stacks in cached vector pages without replacing edited heads.
    for (const staff of [a, b]) {
      const mid = (a.y + 4 * a.d + b.y) / 2
      for (const { x, y } of stackedWholes(tools.black, staff, start, bar.x + bar.w)) {
        if ((staff === b) !== y >= mid) continue
        if (
          bar.notes.some((n) =>
            [n, n.printed].some(
              (pt) => pt && Math.abs(pt.x - x) < 0.8 * a.d && Math.abs(pt.y - y) < 0.7 * a.d,
            ),
          )
        )
          continue
        bar.notes.push({
          x,
          y,
          m: written({ x, y }, currentKey).pitch,
          t: 0,
          d: 4,
          headW: a.d * 1.52,
          headH: a.d,
        })
      }
    }
    bar.notes = bar.notes.filter(
      (n) => n.changed || n.added || n.mute || belongs(n, staffs, bar.row * 2, tools.black),
    )
    setTiming(ink, w, h, a, b, bar, written, currentKey, start)
    beats = bar.beats
    return bar
  })
  if (firstPage && updated.length > 1) fitPickup(updated, staffs[0].y, staffs[1].y, staffs[0].d, tools.black)
  finishTies(updated, staffs, data, w, tools.black, firstPage)
  return { bars: updated, tempo: tempo?.bpm }
}
export function readPage(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  paths: Shape[] = [],
  initialBeats = 4,
  firstPage = true,
) {
  // Off-page PDF drawing commands must never become scan loop bounds.
  paths = paths.filter((p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= w && p.y + p.h <= h)
  const ink = binary(data, w, h)
  let beats = initialBeats
  let staffs = staffRows(data, w, h, paths)
  // Short final systems and fine breaks in rasterized lines can leave an
  // unmatched staff. Retry the whole page before rejecting a broken pair.
  if (!staffs.length || staffs.length % 2) {
    const retry = staffRows(data, w, h, [], true)
    if (retry.length > staffs.length && retry.length % 2 === 0) staffs = retry
  }
  const bars: Bar[] = []
  const keys: number[] = []
  if (staffs.length % 2 !== 0) return { bars, keys, staffs, vectorHeads: 0, tempo: undefined }
  const tempo = staffs.length ? tempoMark(ink, w, h, staffs[0]) : undefined
  let vectorHeads = 0
  const tools = symbols(data, ink, w)
  const { black, stems, signature } = tools
  const sample = [...Array(16)].map((_, i) => {
    const t = (i * Math.PI) / 8
    return [Math.cos(t) * 0.54 + Math.sin(t) * 0.18, Math.sin(t) * 0.45 - Math.cos(t) * 0.21]
  })
  for (let r = 0; r + 1 < staffs.length; r += 2) {
    const a = staffs[r],
      b = staffs[r + 1],
      d = a.d
    if (Math.abs(b.d - d) > d * 0.13 || b.y - a.y > 26 * d || Math.abs(a.x - b.x) > d * 3)
      return { bars: [], keys, staffs, vectorHeads, tempo: undefined }

    const { count: key, right } = signature(a, !tools.treble(a, false))
    keys.push(key)
    const left = Math.round(a.x + right * d),
      end = Math.round(a.end)
    const dividers = paths.filter(
      (p) =>
        p.w < d * 0.25 &&
        p.y <= a.y + d * 0.25 &&
        p.y + p.h >= b.y + 3.75 * d &&
        p.y >= a.y - d &&
        p.x > left &&
        p.x < end,
    )
    const edges = [
      left,
      ...dividers.map((p) => p.x + p.w / 2),
      ...stems(left, end, a.y + 0.3 * d, b.y + 3.7 * d, 0.9),
      end,
    ].sort((u, v) => u - v)
    const cuts = edges.filter((x, i) => i === 0 || x - edges[i - 1] > d * 0.85)
    if (end - cuts.at(-1)! > d * 0.3) cuts.push(end)
    const written = pitchReader(a, b, tools)
    const notes: Note[] = []
    for (const s of [a, b]) {
      const lower = s === b

      const mid = (a.y + 4 * d + b.y) / 2
      for (const { x, y } of wholeHeads(black, s, left, end)) {
        if (lower ? y < mid : y >= mid) continue
        notes.push({
          x,
          y,
          m: written({ x, y }, key).pitch,
          t: 0,
          d: 4,
          headW: d * 1.52,
          headH: d,
        })
      }
      const pending: Note[] = []
      const crowded: { note: Note; score: number }[] = []
      for (let k = -outerSteps; k <= 8 + outerSteps; k++) {
        const y = s.y + (k * s.d) / 2
        if (lower ? y < mid : y >= mid) continue
        const candidates: { x: number; score: number; vector: boolean }[] = []
        const small: { x: number; score: number }[] = []
        const vectors = paths.filter(
          (p) =>
            Math.abs(p.y + p.h / 2 - y) < d * 0.18 &&
            p.w > d * 0.82 &&
            p.w < d * 1.55 &&
            p.h > d * 0.73 &&
            p.h < d * 1.26,
        )
        // Inspect path centres first (including stemless notes); scan remaining
        // positions to recover flattened music fonts and embedded bitmaps.
        const step = Math.max(1, Math.round(d / 14))
        for (let pos = -vectors.length; pos * step < end - left; pos++) {
          const vector = pos < 0 ? vectors[-pos - 1] : undefined
          const x = vector ? vector.x + vector.w / 2 : left + pos * step
          if (x < left || x >= end) continue
          if (!black(x, y - 0.22 * d) && !black(x, y + 0.22 * d)) continue
          if (!hasLedgerSupport(x, y, k, s, black)) continue
          let inside = 0,
            outside = 0,
            rim = 0
          for (const [u, v] of sample) {
            rim += black(x + d * u * 0.87, y + d * v * 0.87)
            inside += black(x + d * u * 0.71, y + d * v * 0.71)
            outside += black(x + d * u * 1.32, y + d * v * 1.32)
          }

          // Cue-sized accompaniment may use the full staff spacing with
          // heads at 70–85% scale. Retain only a filled, bounded ellipse.
          if (
            !vector &&
            inside >= 5 &&
            rim <= 12 &&
            outside <= 5 &&
            black(x, y - 0.15 * d) &&
            black(x, y + 0.15 * d)
          ) {
            let core = 0,
              edge = 0
            for (const [u, v] of sample) {
              core += black(x + d * u * 0.52, y + d * v * 0.52)
              edge += black(x + d * u * 1.1, y + d * v * 1.1)
            }
            if (
              core >= 15 &&
              edge <= (k % 2 ? 7 : 5) &&
              black(x - 0.28 * d, y + 0.13 * d) &&
              black(x + 0.28 * d, y - 0.13 * d)
            )
              small.push({ x, score: core * 2 - edge })
          }
          // Neighbouring heads and ledger lines darken the outer ring.
          // Require an open diagonal and both rims before discounting it.
          const openRim =
            rim >= 14 &&
            outside <= 10 &&
            !black(x - 0.2 * d, y + 0.14 * d) &&
            !black(x + 0.2 * d, y - 0.14 * d) &&
            black(x, y - 0.38 * d) &&
            black(x, y + 0.38 * d)
          const greyHead =
            rim >= 13 &&
            outside <= 11 &&
            greyRim(data, w, x, y, d) &&
            (!black(x - 0.2 * d, y + 0.15 * d) || !black(x + 0.2 * d, y - 0.15 * d))
          const hollow =
            greyHead ||
            openRim ||
            (rim >= 12 &&
              outside <= 6 &&
              (!black(x - 0.14 * d, y + 0.1 * d) || !black(x + 0.14 * d, y - 0.1 * d)))
          // A ledger and two touching heads can fill most of the outer
          // ring. Keep solid candidates for a second pass on shared stems.
          if (!hollow && inside === 16 && rim >= 14 && outside >= 9 && outside <= 12) {
            crowded.push({
              score: rim * 2 - outside,
              note: {
                x,
                y,
                m: written({ x, y }, key).pitch,
                t: 0,
                d: 1,
                headW: d * 1.08,
                headH: d * 0.94,
              },
            })
          }
          if (!hollow && (inside < 13 || outside > 9)) continue
          const score =
            (hollow ? rim : inside) * 2 - (openRim ? Math.min(outside, 4) : outside) + (vector ? 10 : 0)
          if (score < 24 && !greyHead) continue
          candidates.push({ x: vector ? vector.x + vector.w / 2 : x, score, vector: !!vector })
        }
        for (const c of candidates.sort((u, v) => v.score - u.score)) {
          const x = c.x
          if (notes.some((n) => Math.abs(n.x - x) < 0.8 * d && Math.abs(n.y - y) < 0.74 * d)) continue
          // The two terminals of an italic forte are joined by a
          // sloping stroke, unlike the vertical stem of a real head.
          if (
            (k <= -3 || k >= 11) &&
            !ledgers(x, y, s, k < 0 ? -1 : 1, black) &&
            forteTerminal(x, y, d, black)
          )
            continue
          let displaced = false
          if (!c.vector) {
            const up = stems(x + 0.32 * d, x + 0.67 * d, y - 1.74 * d, y - 0.23 * d, 0.88)
            const down = stems(x - 0.67 * d, x - 0.32 * d, y + 0.23 * d, y + 1.74 * d, 0.88)
            if (!up.length && !down.length) {
              // A displaced second touches the opposite edge of the stem.
              displaced = true
              if (
                !stems(x - 0.67 * d, x - 0.32 * d, y - 1.74 * d, y - 0.23 * d, 0.88).length &&
                !stems(x + 0.32 * d, x + 0.67 * d, y + 0.23 * d, y + 1.74 * d, 0.88).length
              )
                continue
            }
            // Beams are filled across both sides of the proposed head.
            if (
              black(x - 0.82 * d, y - 0.12 * d) &&
              black(x + 0.82 * d, y - 0.12 * d) &&
              black(x - 0.82 * d, y + 0.12 * d) &&
              black(x + 0.82 * d, y + 0.12 * d)
            )
              continue
          }
          if (c.vector) vectorHeads++
          const heads = displaced ? pending : notes
          heads.push({
            x,
            y,
            m: written({ x, y }, key).pitch,
            t: 0,
            d: 1,
            headW: d * 1.08,
            headH: d * 0.94,
          })
        }
        for (const { x } of small.sort((a, b) => b.score - a.score)) {
          if (notes.some((o) => Math.abs(o.x - x) < 0.85 * d && Math.abs(o.y - y) < 0.8 * d)) continue
          for (const dir of [-1, 1]) {
            const tip = y + dir * 1.85 * d,
              base = y + dir * 0.16 * d
            const cx = x - dir * 0.4 * d
            const stem = stems(cx - 0.1 * d, cx + 0.1 * d, Math.min(tip, base), Math.max(tip, base), 0.94)
            if (!stem.length) continue
            if (black(x + dir * 0.56 * d, y + 0.16 * d) || black(x + dir * 0.56 * d, y - 0.16 * d)) continue
            if (black(x, y - dir * 0.39 * d) && black(x, y + dir * 0.39 * d)) continue
            if (black(x - 0.36 * d, y - 0.34 * d) || black(x + 0.36 * d, y + 0.34 * d)) continue
            if (k < -1 || k > 9) {
              const dirY = k < 0 ? -1 : 1
              const count = Math.floor(Math.max(-k, k - 8) / 2)
              if (
                ledgers(x, y, s, dirY, black) < count &&
                ![-0.08, 0, 0.08].some((dy) =>
                  [-0.58, 0, 0.58].every((u) => black(x + u * d, s.y + ((dirY < 0 ? -1 : 5) + dy) * s.d)),
                )
              )
                continue
            }
            notes.push({
              x,
              y,
              m: written({ x, y }, key).pitch,
              t: 0,
              d: 1,
              headW: d * 0.86,
              headH: d * 0.74,
            })
            break
          }
        }
      }
      // Grow a stack one staff space at a time from either end. Several
      // consecutive heads can be obscured, so a displaced second alone
      // cannot be the only anchor. Never bridge a gap in the stem.
      const candidates = crowded.sort((a, b) => b.score - a.score)
      let grew = true
      while (grew) {
        grew = false
        for (const { note: n } of candidates) {
          if (notes.some((o) => Math.abs(o.x - n.x) < 0.8 * d && Math.abs(o.y - n.y) < 0.74 * d)) continue
          const anchor = notes.find(
            (o) => Math.abs(o.x - n.x) < 0.2 * d && Math.abs(Math.abs(o.y - n.y) - d) < 0.16 * d,
          )
          if (!anchor) continue
          for (const dir of [-1, 1]) {
            const x = anchor.x - dir * d * 0.56
            const start = dir === 1 ? Math.min(n.y, anchor.y) : Math.max(n.y, anchor.y)
            const tip = start + dir * d * 2.3
            if (!stems(x - 0.13 * d, x + 0.13 * d, Math.min(start, tip), Math.max(start, tip), 0.96).length)
              continue
            // The outer edge of the head must not be part of a solid beam.
            if ([-0.18, 0.18].every((v) => black(anchor.x + dir * 0.82 * d, n.y + v * d))) continue
            notes.push({ ...n, x: anchor.x })
            grew = true
            break
          }
        }
      }
      // Recover a filled inner head between two aligned chord tones.
      // Require the common stem, a solid core and clear outer flanks.
      for (const top of notes.slice()) {
        if (Math.abs(top.y - s.y) > 5 * d) continue
        const y = top.y + s.d
        if (!notes.some((o) => Math.abs(o.x - top.x) < 0.16 * d && Math.abs(o.y - y - s.d) < 0.1 * d))
          continue
        if (notes.some((o) => Math.abs(o.x - top.x) < 0.82 * d && Math.abs(o.y - y) < 0.74 * d)) continue
        const x = top.x
        if (
          ![-1, 1].some(
            (dir) =>
              stems(
                x + (dir * 0.56 - 0.16) * d,
                x + (dir * 0.56 + 0.16) * d,
                y - 0.92 * d,
                y + 0.92 * d,
                0.92,
              ).length,
          )
        )
          continue
        if (!sample.every(([u, v]) => black(x + u * 0.64 * d, y + v * 0.64 * d))) continue
        if (
          ![-1, 1].every(
            (dir) => !black(x + dir * 0.9 * d, y + 0.18 * d) && !black(x + dir * 0.9 * d, y - 0.18 * d),
          )
        )
          continue
        notes.push({ x, y, m: written({ x, y }, key).pitch, t: 0, d: 1, headW: d * 1.08, headH: d * 0.94 })
      }
      // Up-stem seconds are scanned before the normal head below them.
      for (const n of pending) {
        if (notes.some((o) => Math.abs(o.x - n.x) < 0.8 * d && Math.abs(o.y - n.y) < 0.74 * d)) continue
        if (
          notes.some(
            (o) =>
              Math.abs(Math.abs(o.y - n.y) - 0.5 * d) < 0.2 * d &&
              Math.abs(Math.abs(o.x - n.x) - 1.08 * d) < 0.3 * d,
          )
        )
          notes.push(n)
      }
    }
    let barKey = key
    for (let i = 1; i < cuts.length; i++) {
      const x = cuts[i - 1],
        width = cuts[i] - x
      if (width < d * 1.25) continue
      const change = i > 1 ? inlineKey(x, cuts[i], a, b, black, barKey) : undefined
      if (change) barKey = change.count
      const group = notes
        .filter(
          (n) =>
            n.x >= (change?.end ?? x) &&
            n.x < cuts[i] &&
            outsideTempo(n, tempo) &&
            belongs(n, staffs, r, black),
        )
        .sort((a, b) => a.x - b.x)
      const bar = { row: r / 2, x, y: a.y - 2 * d, w: width, h: b.y - a.y + 8 * d, beats, notes: group }
      if (barKey !== key) for (const n of group) n.m = written(n, barKey).pitch
      setTiming(ink, w, h, a, b, bar, written, barKey, change?.end)
      beats = bar.beats
      if (!bar.notes.length && width < 6 * d && cuts.length > 2) continue
      bars.push(bar)
    }
  }
  if (firstPage && bars.length > 1) fitPickup(bars, staffs[0].y, staffs[1].y, staffs[0].d, black)
  finishTies(bars, staffs, data, w, black, firstPage)
  if (!bars.some((bar) => bar.notes.length)) bars.length = 0
  return {
    bars,
    keys,
    staffs,
    vectorHeads,
    tempo: tempo?.bpm,
  }
}

function symbols(data: Uint8ClampedArray, ink: Uint8Array, w: number) {
  const black = (x: number, y: number) => ink[Math.round(y) * w + Math.round(x)] || 0
  function stems(x: number, end: number, y: number, bottom: number, ratio: number) {
    const a = Math.round(y),
      b = Math.round(bottom)
    return runs(Math.round(x), Math.round(end), (i) => {
      let n = 0
      for (let j = a; j <= b; j++) n += ink[j * w + i] || 0
      return n >= (b - a + 1) * ratio
    })
  }
  function signature(s: Staff, bass = false) {
    const { x, y, d } = s
    const peak = (u: number, v: number, height: number, range: number) =>
      stems(
        x + (u - range) * d,
        x + (u + range) * d,
        y + (v - height / 2) * d,
        y + (v + height / 2) * d,
        0.88,
      )
    let count = 0,
      right = 3.9
    for (const v of [0, 1.5, -0.5, 1, 2.5, 0.5, 2]) {
      const pair = peak(4.9 + count, v + (bass ? 1 : 0), 2.55, 0.44)
      if (pair.length < 2 || pair.at(-1)! - pair[0] < d * 0.2) break
      right = (pair.at(-1)! - x) / d + 0.55
      count++
    }
    if (!count)
      for (const v of [2, 0.5, 2.5, 1, 3, 1.5, 3.5]) {
        const stem = peak(4.5 - count, v - 0.6, 2.35, 0.36)
        if (!stem.length) break
        right = (stem[0] - x) / d + 0.94
        count--
      }
    return { count, right }
  }
  // Treble extends both above and below the stave. Bass has two
  // vertically aligned dots in the first two spaces. Blank headers retain
  // the conventional clef for the hand.
  function treble(s: Staff, lower: boolean) {
    const { x, y, d } = s
    let top = 0,
      bottom = 0,
      dots = 0
    for (let j = 0.8; j < 3.9; j += 0.08) {
      top += black(x + j * d, y - 0.55 * d)
      bottom += black(x + j * d, y + 5 * d)
      if (j > 3) dots += black(x + j * d, y + 0.5 * d) * black(x + j * d, y + 1.5 * d)
    }
    if (top >= 2 && bottom >= 2) return true
    if (dots >= 2) return false
    return !lower
  }
  // The two counters of the printed 8 are stacked above one another.
  // Requiring both keeps text, hairpins and dashed tempo lines out.
  function octaveStart(first: number, y: number, d: number) {
    for (let x = Math.round(first - 4 * d); x < first - 1.5 * d; x++) {
      const edges: number[] = []
      for (let j = Math.round(y - 1.55 * d); j <= y + 0.95 * d; j++) {
        if (!black(x, j)) continue
        const top = j
        while (j < y + 0.95 * d && black(x, j + 1)) j++
        edges.push(top, j)
      }
      for (let i = 1; i + 4 < edges.length; i += 2) {
        // A slur can split the lower loop into two smaller gaps.
        const bottom = edges[i + 3] - edges[i + 2] < 0.23 * d && i + 6 < edges.length ? i + 4 : i + 2
        const upper = (edges[i] + edges[i + 1]) / 2,
          lower = (edges[bottom] + edges[bottom + 1]) / 2
        if (Math.abs(upper - y + 0.68 * d) > 0.55 * d || Math.abs(lower - y - 0.15 * d) > 0.44 * d) continue
        if (
          ![i, bottom].every(
            (k) => edges[k + 1] - edges[k] >= 0.23 * d && edges[k + 1] - edges[k] <= 0.98 * d,
          )
        )
          continue
        if (
          [upper, lower].every((row) =>
            [-1, 1].every((sign) => {
              for (let dx = 1; dx <= 0.92 * d; dx++) if (black(x + dx * sign, row)) return true
              return false
            }),
          )
        )
          return x - 0.43 * d
      }
    }
  }

  function octave(s: Staff, minY = 0) {
    const { x, y, d, end } = s
    const ranges: { start: number; stop: number }[] = []
    for (let j = Math.max(Math.ceil(minY), Math.round(y - 8 * d)); j < y - 1.5 * d; j++) {
      let first = 0,
        prev = 0,
        last = 0,
        count = 0,
        regular = 0,
        thin = 0
      const finish = () => {
        if (count < 4 || regular < (count - 1) * 0.55 || thin < count * 0.55) return
        let start = octaveStart(first, j, d)
        // Finger numbers or a slur may cross the prefix. Accept a
        // partially obscured 8 only alongside a long run of thin dashes.
        if (start === undefined && count >= 10 && regular >= count * 0.8) {
          let text = 0
          for (let k = 1; k < 4 * d; k++) text += black(first - k, j - 0.45 * d)
          if (text >= d * 0.13) start = first - 3.7 * d
        }
        if (start === undefined) return
        // Adjacent pixel rows often describe the same printed dashes.
        const stop = last + 0.12 * d
        const duplicate = ranges.find((r) => Math.abs(r.start - start) < d)
        if (duplicate) duplicate.stop = Math.max(duplicate.stop, stop)
        else ranges.push({ start, stop })
      }
      for (let i = Math.round(x); i <= end; i++) {
        if (data[(j * w + i) * 4 + 1] > 242) continue
        const l = i
        while (i < end && data[(j * w + i + 1) * 4 + 1] <= 242) i++
        if (i - l < 0.39 * d || i - l > 0.85 * d) continue
        const gap = (l - prev) / d
        const close = Math.abs(gap - 0.91) <= 0.32
        if (!count || (!close && Math.abs(gap - 1.82) > 0.21 && Math.abs(gap - 2.73) > 0.24)) {
          finish()
          first = l
          count = regular = thin = 0
        } else if (close) regular++
        let above = 0,
          below = 0
        for (let k = l; k <= i; k++) {
          above += black(k, j - 0.16 * d)
          below += black(k, j + 0.16 * d)
        }
        const width = i - l + 1
        // A neighbouring slur may fill one side while leaving the other clear.
        if (
          above + below < 0.28 * width ||
          (Math.min(above, below) === 0 && Math.max(above, below) > 0.8 * width)
        )
          thin++
        count++
        last = i
        prev = l
      }
      finish()
    }
    return ranges
  }
  return { black, stems, signature, treble, octave }
}

function forteTerminal(x: number, y: number, d: number, black: (x: number, y: number) => number) {
  for (const dir of [1, -1]) {
    for (const start of [0.32, 0.42, 0.52, 0.62]) {
      for (const slope of [0.25, 0.35, 0.45]) {
        const ink = (u: number, v: number) => black(x - dir * u * d, y + dir * v * d)
        if (![0.45, 0.7, 0.95, 1.2, 1.45].every((v) => ink(start + slope * (v - 0.45), v))) continue
        if (!ink(start, 1.45) && !ink(start + slope, 0.6) && ink(start + 0.1, 0.8)) return true
      }
    }
  }
  return false
}

// Both systems may scan the same ledger head. Resolve ownership before
// timing, taking care not to clip the end of a longer neighbouring system.
function belongs(n: Note, staffs: Staff[], r: number, black: (x: number, y: number) => number) {
  const prev = staffs[r - 1],
    next = staffs[r + 2]
  // A distant neighbour may claim a head only if its own ledger
  // chain reaches that position. Otherwise retain the nearer staff.
  if (prev && n.x >= prev.x && n.x <= prev.end && n.y <= prev.y + (4 + outerSteps / 2 + 0.35) * prev.d) {
    const k = Math.round((2 * (n.y - prev.y)) / prev.d)
    if (hasLedgerSupport(n.x, n.y, k, prev, black)) return !upperSystem(n, prev, staffs[r], black)
  }
  if (next && n.x >= next.x && n.x <= next.end && n.y >= next.y - (outerSteps / 2 + 0.35) * next.d) {
    const k = Math.round((2 * (n.y - next.y)) / next.d)
    if (hasLedgerSupport(n.x, n.y, k, next, black)) return upperSystem(n, staffs[r + 1], next, black)
  }
  return true
}
function upperSystem(n: Note, above: Staff, below: Staff, black: (x: number, y: number) => number) {
  const up = (n.y - above.y) / above.d - 4,
    down = (below.y - n.y) / below.d
  if (up <= 0.6 || down <= 0.6) return up <= down
  const support = (s: Staff, dir: number) =>
    Math.max(...[-0.1, 0, 0.1].map((dx) => ledgers(n.x + dx * s.d, n.y, s, dir, black)))
  const a = support(above, 1)
  const b = support(below, -1)
  if (Math.abs(a - b) >= 1) return a > b
  if (Math.abs(up - down) > 0.55) return up < down
  // A low note typically has an up-stem; a high note a down-stem.
  for (const dir of [-1, 1]) {
    if (
      [0.44, 0.5, 0.55, 0.6].some((dx) =>
        [0.45, 0.8, 1.2, 1.6].every((dy) => black(n.x - dir * dx * above.d, n.y + dir * dy * above.d)),
      )
    )
      return dir < 0
  }
  return up <= down
}

function pitchReader(a: Staff, b: Staff, tools: ReturnType<typeof symbols>) {
  const high = [tools.treble(a, false), tools.treble(b, true)]
  const changes = [a, b].map((s) => clefChanges(s, tools.black))
  const oct = [tools.octave(a), tools.octave(b, a.y + 4 * a.d)]
  const mid = (a.y + 4 * a.d + b.y) / 2
  return (n: Pick<Note, 'x' | 'y'>, key = 0) => {
    let staff = n.y >= mid ? 1 : 0
    if (n.y > a.y + 5 * a.d && n.y < b.y - b.d) {
      const upper = ledgers(n.x, n.y, a, 1, tools.black),
        lower = ledgers(n.x, n.y, b, -1, tools.black)
      if (Math.max(upper, lower) >= 2 && upper !== lower) staff = lower > upper ? 1 : 0
    }
    const s = staff ? b : a
    const k = Math.round((2 * (n.y - s.y)) / s.d)
    const clef = changes[staff].findLast((c) => c.x < n.x)?.high ?? high[staff]
    const step = (clef ? 10 : -2) - k
    const octave = oct[staff].some((r) => n.x >= r.start && n.x < r.stop) ? 12 : 0
    const natural = midi(step, 0)
    return { staff, natural, octave, pitch: (key ? midi(step, key) : natural) + octave }
  }
}
