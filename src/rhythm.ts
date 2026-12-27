import type { Bar, Note } from './model.ts'

type Stem = { x: number; tip: number; dir: number; length: number }
type Pixel = (x: number, y: number) => number

// All distances are in staff spaces. Search the outer edge of the head for
// the continuous vertical stroke. Do not stop at intervening staff lines.
function stemOf(n: Note, d: number, pixel: Pixel): Stem | undefined {
  let best: Stem | undefined
  for (const dir of [1, -1]) {
    const start = Math.round(n.y + dir * d * 0.27)
    for (let i = Math.round(d * 0.34); i <= Math.ceil(d * 0.68); i++) {
      const x = Math.round(n.x) - dir * i
      let length = 0
      while (length < d * 14 && pixel(x, start + dir * length)) length++
      if (length < d * 1.24) continue
      if (!best || best.length < length) best = { x, dir, tip: start + dir * (length - 1), length }
    }
  }
  return best
}

// Count the thick strokes crossing the end of a stem on each side. Short
// secondary beams (mixed eighths and sixteenths) can occupy just one side.
function beamCount(stem: Stem, d: number, pixel: Pixel) {
  const { x, tip, dir } = stem
  const count = (side: number, offset: number) => {
    let level = 0
    for (let i = -Math.round(0.28 * d); i <= d * 2.3; i++) {
      if (!pixel(x + side * d * offset, tip - dir * i)) continue
      const start = i
      while (i < d * 2.45 && pixel(x + side * d * offset, tip - dir * (i + 1))) i++
      if (i - start + 1 < d * 0.235) continue
      const center = (start + i) / 2 / d
      if (Math.abs(center - (0.22 + level * 0.74)) > 0.37) break
      level++
      if (level >= 3) break
    }
    return level
  }
  let beams = 0
  for (const side of [-1, 1]) {
    const samples = [0.21, 0.32, 0.45, 0.59].map((v) => count(side, v)).sort((a, b) => b - a)
    beams = Math.max(beams, samples[2])
  }
  if (beams) return beams
  // A detached flag curves inward as it leaves the stem. Its second curl
  // distinguishes an isolated sixteenth from an eighth.
  const curls = (offset: number) => {
    const centers: number[] = []
    for (let i = 0; i < d * 2.4; i++) {
      if (!pixel(x + d * offset, tip - dir * i)) continue
      const a = i
      while (i < d * 2.4 && pixel(x + d * offset, tip - dir * (i + 1))) i++
      if (i - a + 1 >= d * 0.23 && i - a + 1 <= d * 0.88) centers.push((a + i) / 2 / d)
    }
    return centers
  }
  const near = curls(0.25)
  const far = curls(0.69)
  if (near[0] >= 0.34 && near[0] <= 1.26 && far[0] - near[0] > 0.23 && far[0] - near[0] < 1) {
    return near[1] - near[0] < 1.14 && far[1] - far[0] < 1.16 ? 2 : 1
  }
  return 0
}

// A dot has blank space around it. Check for a small isolated component
// beside the note, including the adjacent space for a head on a staff line.
function findDots(n: Note, d: number, pixel: Pixel) {
  for (const dy of [0, -0.5, 0.5]) {
    const y = Math.round(n.y + d * dy)
    const dots: { x: number; y: number }[] = []
    for (let x = Math.round(n.x + 0.71 * d); x <= (dots.length ? dots[0].x + 0.8 * d : n.x + 1.46 * d); x++) {
      if (!pixel(x, y)) continue
      const start = x
      while (x < n.x + 3 * d && pixel(x + 1, y)) x++
      if (x - start + 1 < d * 0.24 || x - start + 1 > d * 0.54) continue
      const mid = (x + start) / 2
      let up = y,
        down = y
      while (up > y - 0.65 * d && pixel(mid, up - 1)) up--
      while (down < y + 0.65 * d && pixel(mid, down + 1)) down++
      if (down - up + 1 < 0.23 * d || down - up + 1 > 0.56 * d) continue
      const cy = (up + down) / 2
      let border = 0
      for (let a = 0; a < 16; a++) {
        const theta = (a * Math.PI) / 8
        border += pixel(mid + 0.3 * d * Math.cos(theta), cy + 0.3 * d * Math.sin(theta))
      }
      if (border > 1) continue
      const first = dots[0]
      if (first && (mid - first.x < 0.48 * d || mid - first.x > d || Math.abs(cy - first.y) > 0.14 * d))
        continue
      dots.push({ x: mid, y: cy })
      if (dots.length === 2) return dots
    }
    if (dots.length) return dots
  }
  return []
}

function dotFactor(count: number) {
  return count === 2 ? 1.75 : count === 1 ? 1.5 : 1
}

export function rhythmMark(n: Note, d: number, pixel: Pixel) {
  const whole = (n.headW ?? 0) > 1.4 * d
  const stem = whole ? undefined : stemOf(n, d, pixel)
  // A staff or ledger line can fill the innermost samples at scan resolution.
  // Check both sides of the slanted opening a little farther out as well.
  const hollow =
    whole ||
    (!pixel(n.x - 0.14 * d, n.y + 0.1 * d) && !pixel(n.x + 0.14 * d, n.y - 0.1 * d)) ||
    (!pixel(n.x - 0.2 * d, n.y + 0.14 * d) && !pixel(n.x + 0.2 * d, n.y - 0.14 * d))
  const beams = stem && !hollow ? beamCount(stem, d, pixel) : 0
  const dots = findDots(n, d, pixel)
  const duration = (hollow ? (stem ? 2 : 4) : 1 / 2 ** beams) * dotFactor(dots.length)
  return { n, stem, beams, dots, hollow, duration }
}
type Mark = ReturnType<typeof rhythmMark>
type Column = { x: number; notes: Mark[]; lengths: number[] }

// A beam corner can look like another head at the opposite end of the
// same stem. Keep the head whose stem actually terminates in the beams.
function beamCorner(mark: Mark, marks: Mark[], d: number) {
  const stem = mark.stem
  if (!stem || mark.n.changed || mark.n.added) return false
  return marks.some(
    (other) =>
      other.stem &&
      other.stem.dir !== stem.dir &&
      Math.abs(other.stem.x - stem.x) < 0.19 * d &&
      Math.abs(other.stem.tip - mark.n.y) < 0.78 * d &&
      other.beams > mark.beams &&
      Math.abs(other.n.y - stem.tip) < 0.78 * d,
  )
}

// Printed heads at the same x form one attack, but the two hands can
// release at different times. A complete staff provides strong anchors.
function onsetTimes(columns: Column[], beats: number) {
  const anchors = columns.map(() => [-1, -1])
  for (const hand of [0, 1]) {
    const total = columns.reduce((sum, c) => sum + (c.lengths[hand] || 0), 0)
    if (total !== beats || !columns[0].lengths[hand]) continue
    let t = 0
    columns.forEach((c, i) => {
      if (c.lengths[hand]) {
        anchors[i][hand] = t
        t += c.lengths[hand]
      }
    })
  }
  const exact = anchors.map(([a, b]) => (a >= 0 ? a : b))
  if (exact.every((t, i) => t >= 0 && (!i || t > exact[i - 1]) && (anchors[i][1] < 0 || anchors[i][1] === t)))
    return exact

  // A run can cross staves underneath a held note. Check the merged
  // durations as well before resolving incomplete voices.
  let sum = 0
  const run = columns.map((c) => {
    const t = sum
    sum += Math.min(c.lengths[0] || Infinity, c.lengths[1] || Infinity)
    return t
  })
  if (sum === beats && anchors.every((pair, i) => pair.every((t) => t < 0 || t === run[i]))) return run

  // Fit both voices to one clock. Allow space for rests and missed heads.
  // Engraved spacing is only a weak tie breaker, never the note value.
  let ticks = 4
  while (
    ticks * beats < columns.length ||
    columns.some((c) => c.lengths.some((v) => !Number.isInteger(v * ticks)))
  )
    ticks *= 2
  const end = Math.round(beats * ticks)
  type State = { last: number; due: number[]; cost: number; prev?: State }
  let states: State[] = [{ last: -1, due: [-1, -1], cost: 0 }]
  const loss = (delta: number) => (delta === 0 ? 0 : 1 + Math.min(4, (Math.abs(delta) / ticks) * 2))
  const first = columns[0].x,
    span = columns.at(-1)!.x - first
  for (const [index, c] of columns.entries()) {
    const next = new Map<number, State>()
    const last = end - (columns.length - index)
    const estimated = span > 0 ? ((c.x - first) / span) * (beats - 0.5) : 0
    for (const prev of states) {
      for (let t = prev.last + 1; t <= (index === 0 ? 0 : last); t++) {
        let cost = prev.cost + 0.08 * (t / ticks - estimated) ** 2
        const due = [...prev.due]
        for (const hand of [0, 1]) {
          if (!c.lengths[hand]) continue
          if (anchors[index][hand] >= 0) cost += 4 * loss(t - anchors[index][hand] * ticks)
          if (due[hand] >= 0) cost += loss(t - due[hand])
          due[hand] = t + c.lengths[hand] * ticks
          if (due[hand] > end) cost += loss(due[hand] - end)
        }
        const key = due[0] * (end + ticks * 8 + 3) + due[1]
        if ((next.get(key)?.cost ?? Infinity) > cost) next.set(key, { cost, last: t, due, prev })
      }
    }
    states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 48)
  }
  const finish = (s: State) => s.cost + s.due.reduce((sum, t) => sum + (t < 0 ? 0 : loss(end - t) * 0.65), 0)
  let best = states.sort((a, b) => finish(a) - finish(b))[0]
  const times = []
  while (best.prev) {
    times.push(best.last / ticks)
    best = best.prev
  }
  return times.reverse()
}

// Seconds in a chord straddle the stem. The displaced head can even
// "see" a backwards stem through the other heads. Use the projecting
// stroke to assign its rhythm, keeping the printed coordinates for taps.
function alignSeconds(marks: Mark[], d: number, pixel: Pixel) {
  const positions = new Map<Mark, number>()
  for (const shifted of marks) {
    if ((shifted.n.headW ?? 0) > 1.4 * d) continue
    for (const normal of marks) {
      const { stem } = normal
      if (!stem || positions.has(normal)) continue
      const dx = ((normal.n.x - shifted.n.x) * stem.dir) / d
      const dy = Math.abs(normal.n.y - shifted.n.y) / d
      if (dx < 0.8 || dx > 1.38 || dy < 0.3 || dy > 0.7) continue
      if (Math.abs(stem.x - (normal.n.x + shifted.n.x) / 2) > 0.19 * d) continue
      if ((stem.tip - shifted.n.y) * stem.dir < 1.2 * d) continue
      // A stroke ending at another head is the inside of the chord.
      if (
        marks.some(
          (o) =>
            Math.abs(o.n.x - shifted.n.x) < 0.3 * d &&
            (stem.tip - o.n.y) * stem.dir < 0.65 * d &&
            Math.abs(stem.tip - o.n.y) < 0.75 * d,
        )
      )
        continue
      if (shifted.stem && Math.abs(shifted.stem.x - stem.x) > 0.23 * d) continue
      const back = shifted.stem
      if (
        back &&
        back.dir !== stem.dir &&
        !marks.some((o) => Math.abs(o.n.x - normal.n.x) < 0.3 * d && Math.abs(o.n.y - back.tip) < 0.8 * d)
      )
        continue
      if (![0.15, 0.45, 0.8].every((t) => pixel(stem.x, shifted.n.y + t * stem.dir * d))) continue
      positions.set(shifted, normal.n.x)
      shifted.stem = stem
      shifted.beams = normal.beams
      shifted.duration = normal.duration
      break
    }
  }
  return (m: Mark) => positions.get(m) ?? m.n.x
}

export function timeBar(bar: Bar, d: number, mid: number, pixel: Pixel) {
  const marks = bar.notes.map((n) => rhythmMark(n, d, pixel))
  // A filled and an open head sharing a two-direction stem denote
  // simultaneous voices on one key. Keep the longer release.
  for (const m of [...marks]) {
    if (m.hollow || m.n.changed || m.n.added) continue
    const { x, y } = m.n
    for (const side of [-1, 1]) {
      const other = marks.find(
        (o) => o.hollow && Math.abs(o.n.y - y) < 0.2 * d && Math.abs(o.n.x - x - side * 1.08 * d) < 0.25 * d,
      )
      const centre = other?.n.x ?? x + side * 1.06 * d
      const shared = [0.45, 0.5, 0.55, 0.6].some((dx) =>
        [-1, 1].every((dir) => [0.6, 1, 1.4, 1.8].every((v) => pixel(x + side * dx * d, y + dir * v * d))),
      )
      if (!shared) continue
      if (
        !other &&
        ![-1, 1].every(
          (dir) => !pixel(centre - dir * 0.2 * d, y + dir * 0.15 * d) && pixel(centre, y + dir * 0.36 * d),
        )
      )
        continue
      if (other && (other.n.changed || other.n.added)) continue
      m.duration = 2 * dotFactor(other?.dots.length ?? 0)
      m.beams = 0
      if (other) marks.splice(marks.indexOf(other), 1)
      break
    }
  }
  const aligned = alignSeconds(marks, d, pixel)
  // Anchor displaced whole heads before sorting, even when the other
  // hand has a note between their printed x positions.
  const whole = marks.filter((m) => m.hollow && !m.stem)
  const shifted = new Map<Mark, number>()
  // Opposing voices can meet on one stem axis. Align the entire
  // down-stem chord without copying the other voice's duration.
  for (const right of marks) {
    const stem = right.stem
    if (!stem || stem.dir !== 1 || aligned(right) !== right.n.x) continue
    const left = marks.find(
      (o) =>
        o.stem?.dir === -1 &&
        Math.abs(o.stem.x - stem.x) < 0.16 * d &&
        Math.abs(right.n.x - o.n.x - 1.1 * d) < 0.26 * d &&
        Math.abs(right.n.y - o.n.y - 0.5 * d) < 0.17 * d &&
        o.stem.tip < o.n.y - 1.6 * d &&
        stem.tip > right.n.y + 1.6 * d,
    )
    if (!left) continue
    for (const m of marks)
      if (
        m.stem?.dir === 1 &&
        Math.abs(m.stem.x - stem.x) < 0.18 * d &&
        Math.abs(m.stem.tip - stem.tip) < 0.25 * d
      )
        shifted.set(m, left.n.x)
  }
  for (const right of whole) {
    const left = whole.find(
      (o) =>
        right.n.x - o.n.x > d * 0.7 &&
        right.n.x - o.n.x < d * 1.8 &&
        Math.abs(Math.abs(right.n.y - o.n.y) - d * 0.5) < 0.2 * d,
    )
    if (left)
      for (const m of whole) {
        if (Math.abs(m.n.x - right.n.x) < d * 0.35 && Math.abs(m.n.y - right.n.y) < 5 * d)
          shifted.set(m, left.n.x)
      }
  }
  const onsetX = (m: Mark) => shifted.get(m) ?? aligned(m)
  marks.sort((a, b) => onsetX(a) - onsetX(b))
  const columns: Column[] = []
  for (const mark of marks) {
    if (beamCorner(mark, marks, d)) continue
    const x = onsetX(mark)
    let column = columns.at(-1)
    if (!column || x - column.x > d * 0.55) {
      column = { x, notes: [], lengths: [0, 0] }
      columns.push(column)
    }
    column.notes.push(mark)
  }
  if (!columns.length) return
  bar.notes = []
  for (const c of columns) {
    for (const m of c.notes) {
      if (m.hollow && !m.stem) {
        const group = c.notes.filter((o) => o.hollow && !o.stem && Math.abs(m.n.y - o.n.y) < 5 * d)
        m.duration = 4 * dotFactor(Math.max(...group.map((o) => o.dots.length)))
      }
      const stem = m.stem
      if (stem) {
        const same = c.notes.filter(
          (o) =>
            o.stem &&
            o.stem.dir === stem.dir &&
            Math.abs(o.stem.x - stem.x) < 0.25 * d &&
            Math.abs(o.stem.tip - stem.tip) < 0.25 * d,
        )
        if (same.some((o) => o.hollow)) m.duration = 2
        const count = Math.max(...same.map((o) => o.dots.length))
        if (count) m.duration = (same.some((o) => o.hollow) ? 2 : 1 / 2 ** m.beams) * dotFactor(count)
      }
      let hand = m.n.y >= mid ? 1 : 0
      // A beamed arpeggio can extend past the midpoint between staves.
      if (stem && m.beams && Math.abs(m.n.y - mid) < d) {
        const neighbor = marks.find(
          (o) =>
            o.stem &&
            o.beams === m.beams &&
            o.stem.dir === stem.dir &&
            (o.n.y - mid) * stem.dir > (m.n.y - mid) * stem.dir &&
            Math.abs(o.stem.tip - stem.tip) < 0.42 * d &&
            Math.abs(o.stem.x - stem.x) < 5 * d &&
            Math.abs(o.stem.x - stem.x) > d &&
            [0.25, 0.5, 0.75].every((t) =>
              pixel(
                stem.x + t * (o.stem!.x - stem.x),
                stem.tip + t * (o.stem!.tip - stem.tip) - stem.dir * d * 0.22,
              ),
            ),
        )
        if (neighbor) hand = neighbor.n.y >= mid ? 1 : 0
      }
      c.lengths[hand] = Math.min(c.lengths[hand] || Infinity, m.duration)
    }
  }
  const times = onsetTimes(columns, bar.beats)
  columns.forEach((c, i) => {
    for (const { n, duration } of c.notes) {
      if (!n.changed && !n.added) {
        n.t = times[i]
        n.d = Math.min(duration, bar.beats - n.t)
      }
      bar.notes.push(n)
    }
  })
}

// A narrow opening measure can carry only the upbeat. Fit it after the
// following bars have inherited the printed meter and before resolving ties.
export function fitPickup(bars: Bar[], upper: number, lower: number, d: number, pixel: Pixel) {
  const [first, next] = bars
  if (!first || !next || first.row !== 0 || next.row !== 0 || first.w >= next.w * 0.84 || !first.notes.length)
    return
  if (first.notes.some((n) => n.changed || n.added || n.mute || n.grace || n.roll)) return
  const right = first.x + first.w
  // A tempo digit above the header can resemble an isolated whole note.
  const marks = first.notes
    .map((n) => rhythmMark(n, d, pixel))
    .filter(
      ({ n, stem }) =>
        stem ||
        n.y > upper - 2 * d ||
        n.x > first.x + 6 * d ||
        [-0.1, 0, 0.1].some((offset) =>
          [-0.6, 0, 0.6].every((u) => pixel(n.x + u * d, upper - d + offset * d)),
        ),
    )
  if (!marks.length) return
  const last = Math.max(...marks.map((m) => m.n.x))
  if (right - last > 4 * d) return
  // Preserve printed rests after the last attack, including a half rest
  // sitting directly on a line. Ignore the staff rules themselves.
  for (const top of [upper, lower]) {
    let wide = 0
    for (let x = Math.ceil(last + 1.35 * d); x < right - 0.38 * d; x++) {
      let ink = 0
      for (let y = Math.round(top); y <= top + 4 * d; y++) {
        const v = (y - top) / d
        if (Math.abs(v - Math.round(v)) > 0.15) ink += pixel(x, y)
      }
      wide = ink > 0.24 * d ? wide + 1 : 0
      if (ink > 0.42 * d || wide > 0.55 * d) return
    }
  }
  // Trace beams along their actual slope. At low resolution a staff rule
  // often touches the second beam, defeating a vertical run count.
  const connected = new Set<Mark>()
  for (const m of marks) {
    const a = m.stem
    if (!a || m.hollow) continue
    const other = marks.find((o) => o.stem?.dir === a.dir && o.stem.x > a.x + 1.1 * d)
    const b = other?.stem
    if (!other || !b || other.hollow || b.x - a.x > 6 * d || Math.abs(b.tip - a.tip) > 1.5 * d) continue
    const band = (v: number) => {
      let hits = 0
      for (let i = 1; i < 10; i++) {
        const t = i / 10,
          x = a.x + (b.x - a.x) * t,
          y = a.tip + (b.tip - a.tip) * t - a.dir * v * d
        if (pixel(x, y - 0.09 * d) && pixel(x, y + 0.09 * d)) hits++
      }
      return hits >= 7
    }
    if (!band(0.25)) continue
    const beams = band(0.99) || band(0.94) ? 2 : 1
    for (const mark of [m, other]) {
      connected.add(mark)
      if (mark.beams < beams) {
        mark.beams = beams
        mark.duration = dotFactor(mark.dots.length) / 2 ** beams
      }
    }
  }
  const heads = marks.filter(
    (m) =>
      connected.has(m) ||
      !m.stem ||
      !connected.size ||
      ![...connected].some(
        (o) =>
          o.stem!.dir !== m.stem!.dir &&
          Math.abs(o.stem!.x - m.stem!.x) < 0.2 * d &&
          Math.abs(o.stem!.tip - m.n.y) < 0.8 * d &&
          Math.abs(m.stem!.tip - o.n.y) < 0.8 * d,
      ),
  )
  const times = new Map<number, number>()
  for (const m of heads) times.set(m.n.t, Math.min(times.get(m.n.t) ?? Infinity, m.duration))
  const starts = new Map<number, number>()
  let length = 0,
    end = 0
  for (const [at, duration] of [...times].sort(([a], [b]) => a - b)) {
    starts.set(at, length)
    length += duration
  }
  for (const m of heads) end = Math.max(end, starts.get(m.n.t)! + m.duration)
  if (end > first.beats * 0.75 || end > length + 0.01) return
  // A sixteenth rest has two bulbs and a descending tail. Only look
  // immediately before the first head on its own staff.
  const n = heads[0].n,
    top = n.y < (upper + 4 * d + lower) / 2 ? upper : lower
  let rest = 0
  for (let x = Math.round(n.x - 4 * d); x < n.x - 1.25 * d; x++) {
    if (x < first.x + 0.5 * d) continue
    const hit = (u: number, v: number) => pixel(x + u * d, top + v * d)
    if (
      [1.4, 1.6].every((v) => hit(0, v) && hit(0.14, v)) &&
      hit(0.55, 1.72) &&
      hit(0.38, 2.31) &&
      !hit(-0.56, 1.5)
    ) {
      if (hit(-0.26, 2.45) && hit(-0.26, 2.58) && [0, 0.1, 0.2, 0.3].some((u) => hit(u, 3.28))) rest = 0.25
      else if (hit(0.12, 2.66)) rest = 0.5
      if (rest === 0.25) break
    }
  }
  if (end + rest >= first.beats) return
  first.beats = end + rest
  first.notes = heads.map(({ n, duration }) => {
    n.t = rest + starts.get(n.t)!
    n.d = duration
    return n
  })
}
