import { shortTripleBeam } from './shortBeam.ts'
import { halfRests, shortRests, restPlan } from './rests.ts'
import type { Bar, Note } from './model.ts'

type Stem = { x: number; tip: number; dir: number; length: number }
type Pixel = (x: number, y: number) => number

// All distances are in staff spaces. Search the outer edge of the head for
// the continuous vertical stroke. Do not stop at intervening staff lines.
function stemOf(n: Note, d: number, pixel: Pixel, reverse = false): Stem | undefined {
  let best: Stem | undefined
  for (const dir of [1, -1]) {
    const start = Math.round(n.y + dir * d * 0.27)
    for (let i = Math.round(d * 0.34); i <= Math.ceil(d * 0.68); i++) {
      const x = Math.round(n.x) + (reverse ? dir : -dir) * i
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
      // A corner of a double sharp may only touch the centre diagonally.
      // Check the other three corners and the white channel between them.
      if (
        [-1, 1].every(
          (v) =>
            !pixel(mid, cy + v * 0.34 * d) &&
            [-1, 1].every((u) => pixel(mid + u * 0.34 * d, cy + v * 0.34 * d)),
        )
      )
        continue
      if (
        [-1, 1].some((u) =>
          [-1, 1].some((v) => {
            const ink = (a: number, b: number) => pixel(mid + u * a * d, cy + v * b * d)
            return (
              ink(0.65, 0) &&
              ink(0, 0.65) &&
              ink(0.65, 0.65) &&
              !ink(0.33, 0) &&
              ink(0.33, 0.33) &&
              !ink(0.33, 0.65)
            )
          }),
        )
      )
        continue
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
    (!pixel(n.x - 0.2 * d, n.y + 0.14 * d) && !pixel(n.x + 0.2 * d, n.y - 0.14 * d)) ||
    // A tie crossing the opening can obscure its centre. Verify that
    // both ends of the opening are bounded by the heavy outer rim.
    [-1, 1].every(
      (sign) =>
        !pixel(n.x + sign * 0.3 * d, n.y - sign * 0.17 * d) &&
        !pixel(n.x + sign * 0.25 * d, n.y - sign * 0.205 * d) &&
        pixel(n.x + sign * 0.2 * d, n.y - sign * 0.36 * d) &&
        pixel(n.x - sign * 0.42 * d, n.y - sign * 0.1 * d),
    )
  const beams = hollow ? 0 : stem ? beamCount(stem, d, pixel) : shortTripleBeam(n.x, n.y, d, pixel) ? 3 : 0
  const dots = findDots(n, d, pixel)
  const duration = (hollow ? (stem ? 2 : 4) : 1 / 2 ** beams) * dotFactor(dots.length)
  return { n, stem, beams, dots, hollow, duration }
}
type Mark = ReturnType<typeof rhythmMark> & { hand?: number; independentTime?: number }
type Column = { x: number; notes: Mark[]; lengths: number[] }

// Trace ink along the slope, not just at the stem. Ledger lines or the
// beam of the other hand can merge two strokes at one end of a group.
function tracedBeam(a: Stem, b: Stem, levels: number, d: number, pixel: Pixel, maxRise = 1.4, maxGap = 5) {
  const gap = Math.abs(a.x - b.x)
  if (b.dir !== a.dir || Math.abs(a.tip - b.tip) > maxRise * d || gap < 1.15 * d || gap > maxGap * d)
    return false
  for (let j = 0; j < levels; j++) {
    if (
      ![0.2, 0.4, 0.6, 0.8].every((t) => {
        const x = a.x + t * (b.x - a.x),
          y = a.tip + t * (b.tip - a.tip)
        // A horizontal staff line may sit at the exact height of a
        // second beam. Require a band of ink thicker than a staff line.
        const center = Math.round(y - a.dir * (0.22 + j * 0.74) * d)
        if (!pixel(x, center)) return false
        let height = 1
        for (const sign of [-1, 1]) {
          for (let k = 1; k <= 0.25 * d && pixel(x, center + sign * k); k++) height++
        }
        return height >= 0.21 * d
      })
    )
      return false
  }
  return true
}

function restoreBeams(marks: Mark[], d: number, pixel: Pixel) {
  for (const a of marks) {
    const stem = a.stem
    if (!stem || a.hollow || a.dots.length || a.n.changed || a.n.added) continue
    // Flags curl to the right. An isolated left stroke near an up-stem
    // can be part of the tempo text above the first chord.
    if (
      a.beams === 1 &&
      stem.dir === -1 &&
      !marks.some((o) => o.stem && o.stem.x < stem.x - d && tracedBeam(stem, o.stem, 1, d, pixel)) &&
      ![0.15, 0.35, 0.55, 0.75, 1].some((v) => pixel(stem.x + 0.32 * d, stem.tip + v * d))
    ) {
      a.beams = 0
      a.duration = 1
    }
    for (const b of marks) {
      if (!b.stem || b.beams < 2 || b.beams <= a.beams || !tracedBeam(stem, b.stem, b.beams, d, pixel))
        continue
      // An interrupted secondary beam may stop at the intervening stem.
      const end = b.stem
      if (
        marks.some(
          (m) =>
            m.stem &&
            m.stem.dir === stem.dir &&
            Math.abs(stem.tip - m.stem.tip) < 1.5 * d &&
            m.stem.x > Math.min(stem.x, end.x) + 0.4 * d &&
            m.stem.x < Math.max(stem.x, end.x) - 0.4 * d,
        )
      )
        continue
      a.beams = b.beams
      a.duration = 1 / 2 ** a.beams
    }
  }
}

// A beam corner can look like another head at the opposite end of the
// same stem. Keep the head whose stem actually terminates in the beams.
function beamCorner(mark: Mark, marks: Mark[], d: number, pixel: Pixel) {
  const stem = mark.stem
  if (mark.n.changed || mark.n.added) return false
  // A beam corner need not have a detectable stem of its own.
  if (mark.beams <= 1 && (!mark.hollow || !stem)) {
    for (const other of marks) {
      const a = other.stem
      if (!a || !other.beams || other === mark || (stem && stem.dir === a.dir)) continue
      const depth = ((a.tip - mark.n.y) * a.dir) / d
      if (depth < -0.12 || depth > 1.26 || Math.abs(a.x - mark.n.x) > 0.72 * d) continue
      if (stem && Math.abs(a.x - stem.x) > 0.2 * d) continue
      if (other.beams >= 2 && marks.some((o) => o.stem && o.beams >= 2 && tracedBeam(a, o.stem, 2, d, pixel)))
        return true
      // Two opposite hands can print three thick rules almost on top of
      // one another. The intersection at a stem end isn't a third voice.
      if (
        stem &&
        marks.some(
          (o) =>
            o.stem &&
            o.stem.dir === stem.dir &&
            Math.abs(o.stem.tip - a.tip + a.dir * d) < 0.18 * d &&
            Math.abs(o.stem.x - a.x) < 2 * d,
        ) &&
        [0.18, 0.52, 1.26].every((v) =>
          [0.4, 0.9, 1.3].every((u) => pixel(a.x - a.dir * u * d, a.tip - a.dir * v * d)),
        )
      )
        return true
    }
  }
  if (!stem) return false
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

// A long unbroken flourish may turn into two alternating stem
// directions. Preserve each layer until its next attack, without
// carrying the final note beyond its group. Verify the beam of each layer.
function flourish(columns: Column[], beats: number, d: number, pixel: Pixel) {
  if (beats !== 3 || columns.length < beats * 14 || columns.length > beats * 16 || columns.length % 2)
    return false
  const line: Mark[] = []
  for (const [i, c] of columns.entries()) {
    if (c.notes.some((m) => m.n.changed || m.n.added || m.n.mute)) return false
    const top = c.notes.filter((m) => m.hand === 0)
    if (top.length !== 1 || !top[0].stem || top[0].beams !== 3 || (i > 0 && c.lengths[1])) return false
    line.push(top[0])
  }
  const split = beats * 8
  const parts = [line.slice(0, split), line.slice(split)]
  const strides: number[] = []
  for (const part of parts) {
    const stride = part[0].stem!.dir === part[1].stem!.dir ? 1 : 2
    const gap = (part[part.length - 1].n.x - part[0].n.x) / (part.length - 1)
    if (gap < 1.35 * d || gap > 3.2 * d) return false
    let joined = 0
    for (let i = stride; i < part.length; i++) {
      const m = part[i],
        prev = part[i - stride]
      if (m.stem!.dir !== prev.stem!.dir || Math.abs(m.n.x - prev.n.x - gap * stride) > 0.55 * gap)
        return false
      if (tracedBeam(prev.stem!, m.stem!, 3, d, pixel, 1.4, stride === 2 ? 6 : 5)) joined++
    }
    if (joined < part.length * 0.55) return false
    strides.push(stride)
  }
  if (parts[1].length !== split && !strides.every((s) => s === 2)) return false
  parts.forEach((part, index) => {
    const step = beats / 2 / part.length
    part.forEach((m, i) => {
      m.n.t = (index * beats) / 2 + i * step
      m.n.d = Math.min(strides[index], part.length - i) * step
    })
  })
  const bass = columns[0].notes.filter((m) => m.hand === 1)
  for (const m of bass) {
    m.n.t = 0
    // An accidental crossing a vertical chord can make the lowest
    // head look open. Require two matching flags on the same stem.
    const shared =
      m.stem &&
      bass.filter(
        (o) =>
          o.stem &&
          Math.abs(o.stem.x - m.stem!.x) < d * 0.16 &&
          Math.abs(o.stem.tip - m.stem!.tip) < d * 0.18 &&
          o.duration === 0.5,
      ).length >= 2
    m.n.d = shared ? 0.5 : Math.min(m.duration, beats)
  }
  return true
}

// Two dotted-quarter pulses with a chord on each downbeat anchor
// irregular runs. Never quantize a partial run from its note count alone.
function denseGroups(columns: Column[], beats: number, d: number, pixel: Pixel) {
  if (beats !== 3 || columns.length <= 24 || columns.length > 48) return false
  const bass = columns.filter((c) => c.lengths[1])
  if (
    bass.length !== 2 ||
    bass[0] !== columns[0] ||
    !bass.every((c) => c.notes.filter((m) => m.hand === 1 && m.duration === 0.5).length >= 2)
  )
    return false
  const split = columns.indexOf(bass[1])
  // An extended second group may contain twice as many notes as
  // the ordinary subdivision, joined in sets of four.
  if (
    Math.abs(split * 2 - columns.length) > 2 &&
    !(split > beats * 4 && columns.length - split === beats * 8)
  )
    return false
  const compact =
    columns.length > beats * 12 && columns.every((c) => c.notes.some((m) => m.hand === 0 && m.beams === 2))
  const groups = [columns.slice(0, split), columns.slice(split)]
  for (const group of groups) {
    const spacing = (group[group.length - 1].x - group[0].x) / (group.length - 1)
    let connected = 0
    let previous: Stem | undefined
    for (const [i, c] of group.entries()) {
      if (i && Math.abs(c.x - group[i - 1].x - spacing) > spacing * 0.4) return false
      const upper = c.notes.filter((m) => m.hand === 0)
      if (
        upper.length !== 1 ||
        upper[0].beams !== (compact ? 2 : 3) ||
        c.notes.some(
          (m) => m.n.changed || m.n.added || m.n.mute || m.hollow || (m.hand === 1 && m.duration !== 0.5),
        )
      )
        return false
      const stem = upper[0].stem
      if (previous && stem && stem.dir === previous.dir) {
        if (compact) {
          // Reduced-size printing packs three ribbons into the height
          // normally occupied by two. Confirm both white channels.
          const x = (previous.x + stem.x) / 2,
            y = (previous.tip + stem.tip) / 2
          const at = (v: number) => pixel(x, y - stem.dir * v * d)
          if ([0.15, 0.68, 1.21].every(at) && [0.42, 0.95].some((v) => !at(v))) connected++
        } else if (tracedBeam(previous, stem, 3, d, pixel)) connected++
      }
      previous = stem
    }
    if (connected < group.length * 0.65) return false
  }
  for (const [pulse, group] of groups.entries()) {
    const step = 1.5 / group.length
    group.forEach((c, i) => {
      for (const m of c.notes) {
        m.n.t = pulse * 1.5 + i * step
        m.n.d = m.hand === 0 ? step : m.duration
      }
    })
  }
  return true
}

// Opposing beams can touch and look like a single thick stroke. Only
// resolve the ambiguous levels if both staves have a regular, full-bar
// pulse and at least half of the stems already confirm that pulse.
function touchingBeams(columns: Column[], beats: number, d: number) {
  const rows = [0, 1].map((hand) => columns.filter((c) => c.lengths[hand]))
  if (!rows.every((row) => row.length >= 4 && row[0] === columns[0])) return
  const step = rows.map((row) => beats / row.length)
  if (!step.every((v) => v === 0.5 || v === 0.25) || step[0] === step[1]) return
  const affected = new Set<Mark>()
  for (const c of columns) {
    for (const a of c.notes) {
      if (!a.stem || !a.beams) continue
      for (const b of c.notes) {
        if (!b.stem || !b.beams || a.hand === b.hand || b.stem.dir === a.stem.dir) continue
        if (Math.abs(a.stem.tip - b.stem.tip) < 1.25 * d) {
          affected.add(a)
          affected.add(b)
        }
      }
    }
  }
  if (affected.size < 4) return
  for (const [hand, row] of rows.entries()) {
    const spacing = (row[row.length - 1].x - row[0].x) / (row.length - 1)
    if (row.some((c, i) => Math.abs(c.x - row[0].x - i * spacing) > 0.2 * spacing)) return
    if (row.filter((c) => c.lengths[hand] === step[hand]).length < row.length / 2) return
    if (row.some((c) => !c.notes.some((m) => m.hand === hand && m.beams && !m.dots.length))) return
  }
  for (const [hand, row] of rows.entries())
    for (const c of row) {
      c.lengths[hand] = step[hand]
      for (const m of c.notes) if (m.hand === hand && m.beams && !m.dots.length) m.duration = step[hand]
    }
}

// Printed triplet digits may only occur once in a long passage. Look for
// three stems joined by a single beam, and require a complete metrical fit.
// A regular group of eighths in 6/8 already fills its bar and stays binary.
function tripletTimes(
  columns: Column[],
  beats: number,
  d: number,
  pixel: Pixel,
  left: number,
  staves?: { y: number; d: number }[],
) {
  if (!Number.isInteger(beats) || beats < 1 || columns.length < 3) return
  function joined(a: Stem, b: Stem, minGap = 1) {
    if (a.dir !== b.dir || b.x - a.x < minGap * d || b.x - a.x > 6 * d) return false
    return [0.18, 0.34, 0.5, 0.66, 0.82].every((t) =>
      [0.12, 0.24, 0.36].some((offset) =>
        pixel(a.x + t * (b.x - a.x), a.tip + t * (b.tip - a.tip) - a.dir * d * offset),
      ),
    )
  }
  const grid = new Map<Column, number>()
  const scaled = new Set<Mark>()
  const sixteenths = new Set<Mark>()
  for (const hand of [0, 1]) {
    const voice = columns.filter((c) => c.lengths[hand])
    if (voice.length < 3 || voice[0] !== columns[0]) continue
    // A full voice of sixteenth triplets has six attacks per quarter.
    // Require repeated three-stem double beams before changing the grid.
    if (voice.length === beats * 6 && voice.length >= 12) {
      const stems = voice.map(
        (c) => c.notes.find((m) => m.hand === hand && m.beams === 2 && !m.dots.length)?.stem,
      )
      let confirmed = 0
      for (let i = 0; i < stems.length; i += 3) {
        const a = stems[i],
          b = stems[i + 1],
          end = stems[i + 2]
        if (a && b && end && joined(a, b, 0.8) && joined(b, end, 0.8)) confirmed++
      }
      if (confirmed >= beats * 1.3) {
        if (voice.some((c, i) => grid.has(c) && grid.get(c) !== i / 6)) return
        voice.forEach((c, i) => {
          grid.set(c, i / 6)
          for (const m of c.notes)
            if (m.hand === hand) {
              scaled.add(m)
              sixteenths.add(m)
            }
        })
        continue
      }
    }
    const times = new Map<Column, number>()
    const groups: Mark[] = []
    let t = 0
    for (let i = 0; i < voice.length;) {
      const c = voice[i]
      // A single sextuplet can share a measure with ordinary sixteenths.
      // Require six joined double-beamed stems, detached at both ends.
      // The full voice must still close exactly on the barline below.
      // In compound meter a normal dotted beat also joins six sixteenths.
      // Only infer isolated sextuplets on an unambiguous quarter-note grid.
      if (
        (beats === 2 || beats === 4) &&
        Number.isInteger(t) &&
        c.lengths[hand] === 0.25 &&
        i + 6 <= voice.length
      ) {
        const stemAt = (col?: Column) => col?.notes.find((m) => m.hand === hand && m.stem)?.stem
        const six = voice.slice(i, i + 6)
        const stems = six.map(stemAt)
        const before = stemAt(voice[i - 1]),
          after = stemAt(voice[i + 6])
        if (
          six.every(
            (col, j) =>
              col.lengths[hand] === 0.25 &&
              stems[j] &&
              col.notes.some((m) => m.hand === hand && m.beams === 2 && !m.dots.length) &&
              (!j || joined(stems[j - 1]!, stems[j]!, 0.8)),
          ) &&
          !(before && joined(before, stems[0]!, 0.8)) &&
          !(after && joined(stems[5]!, after, 0.8))
        ) {
          six.forEach((col, j) => {
            times.set(col, t + j / 6)
            for (const m of col.notes)
              if (m.hand === hand && m.beams === 2) {
                groups.push(m)
                sixteenths.add(m)
              }
          })
          i += 6
          t++
          continue
        }
      }
      const run = voice.slice(i, i + 3)
      const notes = run.map((v) => v.notes.find((n) => n.hand === hand && n.beams === 1 && n.stem))
      const [a, b, end] = notes.map((n) => n?.stem)
      if (
        Number.isInteger(t) &&
        a &&
        b &&
        end &&
        notes.filter((n) => n?.duration === 0.5).length >= 2 &&
        joined(a, b) &&
        joined(b, end)
      ) {
        run.forEach((col, j) => {
          groups.push(...col.notes.filter((m) => m.hand === hand && m.beams === 1))
          times.set(col, t + j / 3)
        })
        i += 3
        t++
      } else {
        times.set(c, t)
        t += c.lengths[hand]
        i++
      }
    }
    if (!groups.length) continue
    // A half rest followed by two sextuplets leaves three beats of
    // unscaled notes. Check the printed rest before moving the whole run.
    if (
      t === 2 &&
      beats === 4 &&
      voice.length === 12 &&
      staves?.[hand] &&
      voice.every((c) => c.lengths[hand] === 0.25)
    ) {
      const rests = halfRests(staves[hand], left, voice[0].x - d, pixel)
      if (rests.length === 1 && rests[0].duration === 2) {
        for (const [col, at] of times) times.set(col, at + 2)
        t += 2
      }
    }
    if (t !== beats) continue
    for (const [c, at] of times) {
      if (grid.has(c) && grid.get(c) !== at) return
      grid.set(c, at)
    }
    for (const m of groups) scaled.add(m)
  }
  if (!scaled.size) return
  const anchors = [...grid.keys()]
  for (const c of columns) {
    if (grid.has(c)) continue
    const near = anchors.reduce((a, b) => (Math.abs(a.x - c.x) < Math.abs(b.x - c.x) ? a : b))
    if (Math.abs(near.x - c.x) > 1.32 * d) return
    grid.set(c, grid.get(near)!)
  }
  const times = columns.map((c) => grid.get(c)!)
  if (times.some((t, i) => i > 0 && t < times[i - 1])) return
  for (const m of scaled) m.duration = sixteenths.has(m) ? 1 / 6 : 1 / 3
  // A dotted rhythm in the other hand can be engraved almost in line
  // with the third triplet. Keep that hand's own complete rhythm.
  for (const hand of [0, 1]) {
    if ([...scaled].some((m) => m.hand === hand)) continue
    if (columns.reduce((sum, c) => sum + c.lengths[hand], 0) !== beats) continue
    timeVoice(columns, hand)
  }
  return times
}

function timeVoice(columns: Column[], hand: number) {
  let t = 0
  for (const c of columns) {
    for (const m of c.notes) if (m.hand === hand) m.independentTime = t
    t += c.lengths[hand]
  }
}

// Printed heads at the same x form one attack, but the two hands can
// release at different times. A complete staff provides strong anchors.
function onsetTimes(columns: Column[], beats: number, d: number, right: number) {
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
  if (
    exact.every(
      (t, i) =>
        t >= 0 &&
        (!i || t > exact[i - 1] || (t === exact[i - 1] && columns[i].x - columns[i - 1].x < 1.5 * d)) &&
        (anchors[i][1] < 0 || anchors[i][1] === t),
    )
  )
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
    span = columns[columns.length - 1]!.x - first
  for (const [index, c] of columns.entries()) {
    const next = new Map<number, State>()
    const fast = [0, 1].map(
      (hand) => c.lengths[hand] === 0.125 && columns[index - 1]?.lengths[hand] === 0.125,
    )
    const last = end - (columns.length - index)
    const estimated = span > 0 ? ((c.x - first) / span) * (beats - 0.5) : 0
    for (const prev of states) {
      for (let t = prev.last + 1; t <= (index === 0 ? 0 : last); t++) {
        let cost = prev.cost + 0.08 * (t / ticks - estimated) ** 2
        const due = [...prev.due]
        for (const hand of [0, 1]) {
          if (!c.lengths[hand]) continue
          if (anchors[index][hand] >= 0) cost += 4 * loss(t - anchors[index][hand] * ticks)
          if (due[hand] >= 0) {
            const gap = t - due[hand]
            cost += loss(gap) * (fast[hand] ? 2 : 1)
            // A short value in one voice does not imply a thirty-second
            // rest in the other. Prefer a sixteenth boundary when possible.
            if (ticks >= 8 && gap > 0 && (gap * 4) % ticks) cost += 0.65
          }
          due[hand] = t + c.lengths[hand] * ticks
          if (due[hand] > end) cost += loss(due[hand] - end)
        }
        const key = due[0] * (end + ticks * 8 + 3) + due[1]
        if ((next.get(key)?.cost ?? Infinity) > cost) next.set(key, { cost, last: t, due, prev })
      }
    }
    states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 48)
  }
  // A rapid group ending immediately against the barline has no
  // space for a trailing rest. Prefer the gap before the group.
  const close = right - columns[columns.length - 1].x < 2 * d
  const weights = [0, 1].map((hand) =>
    close && columns.length >= 4 && columns.slice(-4).every((c) => c.lengths[hand] === 0.125) ? 1.5 : 0.65,
  )
  const finish = (s: State) =>
    s.cost + s.due.reduce((sum, t, hand) => sum + (t < 0 ? 0 : loss(end - t) * weights[hand]), 0)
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
      if (shifted.stem && Math.abs(shifted.stem.x - stem.x) > 0.32 * d) continue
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

// An open half note above a filled quarter can overlap its neighbour by
// more than half a head. Require another held voice, the open upper arc,
// a solid lower oval and an upward stem before splitting the silhouette.
function overlappingSecond(marks: Mark[], d: number, pixel: Pixel, shifted: Map<Mark, number>) {
  for (const top of marks.slice()) {
    if (top.stem?.dir !== -1 || top.beams || top.n.changed || top.n.added) continue
    const { x, y } = top.n
    if (
      !marks.some(
        (m) =>
          m.hollow &&
          m.stem?.dir === 1 &&
          Math.abs(m.n.x - x) < 0.25 * d &&
          m.n.y - y > 1.4 * d &&
          m.n.y - y < 4 * d,
      )
    )
      continue
    const ink = (dx: number, dy: number) => pixel(x + d * dx, y + d * dy)
    if (!ink(0, -0.38) || (ink(0.1, -0.18) && !top.hollow) || !ink(-0.27, -0.22)) continue
    if (marks.some((m) => Math.abs(m.n.x - x) < 0.8 * d && Math.abs(m.n.y - y - d) < 0.18 * d)) continue
    for (const dx of [0.67, 0]) {
      if (![-0.26, 0.02, 0.26].every((u) => [0.37, 0.61].every((v) => ink(dx + u, v)))) continue
      if (!ink(dx, 0.79) || ink(dx + 0.75, 0.63) || ink(dx - 0.75, 0.63) || ink(dx, 1.18)) continue
      const existing = marks.find(
        (m) => Math.abs(m.n.x - x - dx * d) < 0.32 * d && Math.abs(m.n.y - y - 0.5 * d) < 0.15 * d,
      )
      const low =
        existing ??
        rhythmMark(
          { x: x + dx * d, y: y + 0.5 * d, m: 0, t: 0, d: 1, headW: d * 1.08, headH: d * 0.94 },
          d,
          pixel,
        )
      if (low.stem?.dir !== -1 || low.hollow || low.beams || low.n.changed || low.n.added) continue
      top.hollow = true
      top.duration = 2
      if (!existing) marks.push(low)
      shifted.set(low, x)
      break
    }
  }
}

function timeRests(bar: Bar, columns: Column[], hand: number, staff: { y: number; d: number }, pixel: Pixel) {
  const events = columns.flatMap((c, index) =>
    c.lengths[hand] ? [{ x: c.x, duration: c.lengths[hand], index }] : [],
  )
  if (!events.length) return false
  const rests = shortRests(staff, bar.x, bar.x + bar.w, pixel)
  if (events.reduce((sum, e) => sum + e.duration, 0) <= bar.beats - 2)
    rests.push(...halfRests(staff, bar.x, bar.x + bar.w, pixel))
  if (!rests.length) return false
  const plan = restPlan(events, rests, bar.beats, staff.d, (i, j) => {
    const stem = (k: number) => columns[k].notes.find((m) => m.hand === hand && m.beams && m.stem)?.stem
    const a = stem(i),
      b = stem(j)
    return !!(a && b && tracedBeam(a, b, 1, staff.d, pixel))
  })
  if (!plan) return false
  for (const { index, t, tuplet } of plan) {
    for (const m of columns[index].notes)
      if (m.hand === hand) {
        m.independentTime = t
        if (tuplet) m.duration *= 2 / 3
      }
  }
  return true
}

export function timeBar(bar: Bar, d: number, mid: number, pixel: Pixel, staves?: { y: number; d: number }[]) {
  const marks: Mark[] = bar.notes.map((n) => rhythmMark(n, d, pixel))
  // A filled and an open head sharing a two-direction stem denote
  // simultaneous voices on one key. Keep the longer release.
  for (const m of [...marks]) {
    if (m.hollow || m.n.changed || m.n.added || m.n.mute) continue
    const { x, y } = m.n
    for (const side of [-1, 1]) {
      const other = marks.find(
        (o) => o.hollow && Math.abs(o.n.y - y) < 0.2 * d && Math.abs(o.n.x - x - side * 1.12 * d) < 0.29 * d,
      )
      const centre = other?.n.x ?? x + side * 1.06 * d
      const shared = [0.45, 0.5, 0.55, 0.6].some((dx) =>
        [-1, 1].every((dir) => [0.6, 1, 1.4, 1.8].every((v) => pixel(x + side * dx * d, y + dir * v * d))),
      )
      // Engravers can offset the two stems by a stroke width. Require
      // both continuous stems on the facing edges for this looser match.
      const facing =
        other &&
        m.stem &&
        other.stem &&
        m.stem.dir === -side &&
        other.stem.dir === side &&
        Math.abs(m.stem.x - other.stem.x) <= 0.23 * d
      if (!facing && (!shared || m.beams > 1)) continue
      if (
        !other &&
        ![-1, 1].every(
          (dir) => !pixel(centre - dir * 0.2 * d, y + dir * 0.15 * d) && pixel(centre, y + dir * 0.36 * d),
        )
      )
        continue
      if (other && (other.n.changed || other.n.added || other.n.mute || other.n.m !== m.n.m)) continue
      m.duration = 2 * dotFactor(other?.dots.length ?? 0)
      m.beams = 0
      if (other) marks.splice(marks.indexOf(other), 1)
      break
    }
  }
  // Cross-staff runs can print heads on the reverse side of a shared
  // beam. Only adopt a reversed stem when another one confirms the beam.
  const reversed = marks
    .filter((m) => !m.stem && !m.hollow && !m.n.changed && !m.n.added)
    .map((m) => ({ m, stem: stemOf(m.n, d, pixel, true) }))
  for (const { m, stem } of reversed) {
    if (
      !stem ||
      marks.some(
        (o) => o.stem && Math.abs(o.stem.x - stem.x) < d * 0.2 && Math.abs(o.stem.tip - stem.tip) < 3 * d,
      )
    )
      continue
    // These stems meet the nearest band, not the outermost one.
    const inward = (s: Stem) => ({ ...s, dir: -s.dir, tip: s.tip - s.dir * 0.46 * d })
    const other = reversed.find((o) => o.stem && tracedBeam(inward(stem), inward(o.stem), 2, d, pixel, 2))
    if (!other?.stem) continue
    m.stem = stem
    m.beams = tracedBeam(inward(stem), inward(other.stem), 3, d, pixel, 2) ? 3 : 2
    m.duration = dotFactor(m.dots.length) / 2 ** m.beams
  }
  restoreBeams(marks, d, pixel)
  const corners = new Set(marks.filter((m) => beamCorner(m, marks, d, pixel)))
  const shifted = new Map<Mark, number>()
  overlappingSecond(marks, d, pixel, shifted)
  const independent = new Set(shifted.keys())
  const aligned = alignSeconds(marks, d, pixel)
  // Anchor displaced whole heads before sorting, even when the other
  // hand has a note between their printed x positions.
  const whole = marks.filter((m) => m.hollow && !m.stem)
  // Opposing voices can meet on one stem axis. Align the entire
  // down-stem chord without copying the other voice's duration.
  for (const right of marks) {
    const stem = right.stem
    if (!stem || stem.dir !== 1 || aligned(right) !== right.n.x) continue
    const left = marks.find(
      (o) =>
        o.stem?.dir === -1 &&
        Math.abs(o.stem.x - stem.x) < 0.22 * d &&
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
  // Opposing stems across the two staves can be vertically aligned
  // even though the heads are printed on opposite sides of the stems.
  for (const right of marks) {
    if (right.stem?.dir !== 1 || aligned(right) !== right.n.x || shifted.has(right)) continue
    const left = marks.find(
      (o) =>
        o.stem?.dir === -1 &&
        (o.n.y - mid) * (right.n.y - mid) < 0 &&
        Math.abs(o.stem.x - right.stem!.x) < 0.52 * d &&
        Math.abs(o.n.x + 1.08 * d - right.n.x) < 0.4 * d,
    )
    if (
      !left ||
      marks.some(
        (m) =>
          m !== right &&
          !corners.has(m) &&
          (m.n.y - mid) * (right.n.y - mid) < 0 &&
          Math.abs(m.n.x - right.n.x) < 0.5 * d,
      )
    )
      continue
    if (
      marks.some(
        (m) =>
          m !== right &&
          !corners.has(m) &&
          (m.n.y - mid) * (right.n.y - mid) > 0 &&
          Math.abs(aligned(m) - aligned(left)) < 0.55 * d,
      )
    )
      continue
    shifted.set(right, aligned(left))
  }
  const onsetX = (m: Mark) => shifted.get(m) ?? aligned(m)
  marks.sort((a, b) => onsetX(a) - onsetX(b))
  const columns: Column[] = []
  for (const mark of marks) {
    if (corners.has(mark)) continue
    const x = onsetX(mark)
    let column = columns[columns.length - 1]
    // A slightly offset attack in the other hand may start the column.
    // Never let a one-pixel rounding difference split a shared stem.
    const stem = mark.stem
    const sameStem =
      stem &&
      column?.notes.some(
        (o) =>
          o.stem &&
          o.stem.dir === stem.dir &&
          Math.abs(o.stem.x - stem.x) < 0.16 * d &&
          Math.abs(o.stem.tip - stem.tip) < 0.2 * d &&
          Math.abs(onsetX(o) - x) < 0.2 * d,
      )
    if (!column || (x - column.x > d * 0.55 && !sameStem)) {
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
      if (stem && !independent.has(m)) {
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
      m.hand = hand
      c.lengths[hand] = Math.min(c.lengths[hand] || Infinity, m.duration)
    }
  }
  if (denseGroups(columns, bar.beats, d, pixel) || flourish(columns, bar.beats, d, pixel)) {
    for (const c of columns) for (const m of c.notes) bar.notes.push(m.n)
    return
  }
  touchingBeams(columns, bar.beats, d)
  const tuplets = tripletTimes(columns, bar.beats, d, pixel, bar.x, staves)
  const times = tuplets ?? onsetTimes(columns, bar.beats, d, bar.x + bar.w)
  if (!tuplets) {
    const complete = [0, 1].map((hand) => columns.reduce((sum, c) => sum + c.lengths[hand], 0) === bar.beats)
    if (complete.every(Boolean)) {
      for (const hand of [0, 1]) timeVoice(columns, hand)
    } else if (staves) {
      const filled = staves.map(
        (staff, hand) => !complete[hand] && timeRests(bar, columns, hand, staff, pixel),
      )
      // Keep the complete staff on its own clock when its neighbour
      // starts after a rest or has a different subdivision.
      for (const hand of [0, 1]) if (filled[1 - hand] && complete[hand]) timeVoice(columns, hand)
    }
  }
  // A shared head with two stems can obscure one of the beams.
  // Keep a complete, evenly spaced sixteenth line on its own clock
  // even when a rolled bass chord begins slightly to its left.
  if (!tuplets && bar.beats === 3) {
    const top = columns.flatMap((c) => c.notes.filter((m) => m.hand === 0))
    if (
      top.length === 12 &&
      top.every(
        (m) => !m.n.changed && !m.n.added && !m.hollow && !m.dots.length && (m.beams === 1 || m.beams === 2),
      ) &&
      top.filter((m) => m.beams === 2).length >= 10
    ) {
      const spacing = (top[11].n.x - top[0].n.x) / 11
      if (
        spacing > 1.4 * d &&
        top.every((m, i) => Math.abs(m.n.x - top[0].n.x - spacing * i) < 0.27 * spacing)
      ) {
        top.forEach((m, i) => {
          m.independentTime = i / 4
          m.duration = 0.25
        })
      }
    }
  }
  columns.forEach((c, i) => {
    for (const { n, duration, independentTime } of c.notes) {
      if (!n.changed && !n.added) {
        n.t = independentTime ?? times[i]
        n.d = Math.min(duration, bar.beats - n.t)
      }
      bar.notes.push(n)
    }
  })
}

// A narrow opening measure can carry only the upbeat. Fit it after the
// following bars have inherited the printed meter and before resolving ties.
export function fitPickup(bars: Bar[], upper: number, lower: number, d: number, pixel: Pixel, later = false) {
  const [first, next] = bars
  if (!first || !next || (!later && first.row !== 0) || next.row !== first.row || !first.notes.length) return
  if (first.notes.some((n) => n.changed || n.added || n.mute || n.grace || n.roll)) return
  // The printed time signature and its padding can make a short
  // opening run look as wide as the complete measure after it.
  if (
    first.w >= next.w * 0.84 &&
    !(
      first.signature &&
      first.w < next.w &&
      first.notes.length >= 4 &&
      first.notes.every((n) => n.d <= 0.25) &&
      first.w - 4 * d < next.w * 0.84 &&
      first.notes[0].x - first.x > 5 * d
    )
  )
    return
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
  if (later && (connected.size !== first.notes.length || end > 1 || rest || heads.some((m) => m.beams < 2)))
    return
  if (end + rest >= first.beats) return
  first.beats = end + rest
  first.notes = heads.map(({ n, duration }) => {
    n.t = rest + starts.get(n.t)!
    n.d = duration
    return n
  })
}
