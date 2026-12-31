type Pixel = (x: number, y: number) => number
type Staff = { y: number; d: number }
type Rest = { x: number; duration: number }

// Eighth through thirty-second rests share a thin descending slash.
// The lowest bulb is just above its tail. Count bulbs from the bottom
// so a sixteenth is not also recognized as a pair of eighth rests.
export function shortRests(staff: Staff, left: number, right: number, pixel: Pixel) {
  const { d } = staff
  const found: Rest[] = []
  if (d < 7) return found
  for (const level of [4.5, 3.5, 2.5, 1.5, 0.5]) {
    const y = staff.y + level * d
    for (let x = Math.ceil(left + 0.25 * d); x < right - 0.7 * d; x++) {
      if (!pixel(x, y)) continue
      const ink = (u: number, v: number) => pixel(x + u * d, y + v * d)
      function bulb(u: number, v: number) {
        return (
          [-0.11, 0.11].every((du) => [-0.095, 0.095].every((dv) => ink(u + du, v + dv))) &&
          !ink(u - 0.47, v) &&
          [0.34, 0.38, 0.415].some((h) => !ink(u, v - h) || !ink(u - 0.12, v - h)) &&
          [0.34, 0.38, 0.415].some((h) => !ink(u, v + h) || !ink(u - 0.12, v + h))
        )
      }
      if (!bulb(0, 0) || ink(-0.4, 0.27) || ink(0.57, 0.96) || ink(-0.17, 1.26)) continue
      for (const offset of [0.68, 0.64, 0.72, 0.6, 0.76]) {
        const slash = (v: number, slope: number) =>
          [-0.058, 0, 0.058].some((u) => ink(offset + u - v * slope, v))
        if (![0.05, 0.24, 0.39, 0.67, 0.8, 1.12, 1.26, 1.39].every((v) => slash(v, 0.31))) continue
        if (ink(0.05, 0.73) || ink(0.05, 1.14) || ink(0.69, 0.72) || ink(0.59, 1.28)) continue
        // A small slope error at the tail accumulates over two spaces.
        // Test the bulb and the upper slash with the same slope.
        const more = (k: number) =>
          [0.31, 0.26, 0.36].some(
            (step) =>
              bulb(step * k, -k) && [0.05, 0.34, 0.68, 0.84].filter((v) => slash(v - k, step)).length >= 3,
          )
        const count = more(1) ? (more(2) ? 3 : 2) : 1
        const center = x + 0.22 * d
        const duration = 1 / 2 ** count
        // The first match can graze the left edge and miss a high bulb.
        // Retain the most complete chain supported by the same tail.
        const same = found.find((r) => Math.abs(r.x - center) < d)
        if (same) same.duration = Math.min(same.duration, duration)
        else found.push({ x: center, duration })
        if (count === 3) break
      }
    }
  }
  // Quarter rest: the zigzag crosses the middle line, then curls
  // back to the left. Sample in the spaces to avoid the staff rules.
  for (let x = Math.ceil(left + 0.65 * d); x < right - 0.65 * d; x++) {
    const ink = (u: number, v: number) => pixel(x + u * d, staff.y + v * d)
    if (!ink(0, 1.3) || !ink(0.29, 1.3) || !ink(-0.22, 1.75) || !ink(0.15, 1.75)) continue
    if (ink(-0.36, 1.3) || ink(0.38, 1.75) || ink(-0.3, 2.3) || ink(0.34, 2.3) || ink(0.18, 3.22)) continue
    if (!ink(0, 2.25) || !ink(0.14, 2.44) || !ink(-0.27, 2.72) || !ink(0.24, 2.72) || !ink(-0.23, 3.22))
      continue
    if (![-0.17, -0.1, -0.04].some((u) => ink(u, 0.75))) continue
    if (!found.some((r) => Math.abs(r.x - x) < d)) found.push({ x, duration: 1 })
  }
  return found.sort((a, b) => a.x - b.x)
}

// Half rests sit on the middle rule. Whole rests hang from the rule above.
// Check both edges of the rectangle away from the staff lines, then look
// for a detached augmentation dot in the same space.
export function halfRests(staff: Staff, left: number, right: number, pixel: Pixel) {
  const { d, y } = staff
  const found: Rest[] = []
  if (d < 7) return found
  const ink = (x: number, v: number) => pixel(x, y + v * d)
  for (let x = Math.ceil(left + 0.3 * d); x < right - d; x++) {
    if (!ink(x, 1.75) || ink(x - 1, 1.75)) continue
    const start = x
    while (x < right && ink(x, 1.75)) x++
    const width = x - start
    if (width < d || width > 1.55 * d) continue
    const center = start + (width - 1) / 2
    if (
      ![-0.4, 0, 0.4].every((k) => {
        const u = center + k * width
        return ink(u, 1.68) && ink(u, 1.84) && !ink(u, 1.35) && !ink(u, 2.25)
      })
    )
      continue
    let dotted = false
    for (let u = x + Math.round(0.2 * d); u < x + 0.8 * d && u < right; u++) {
      if (
        ink(u, 1.5) &&
        ink(u, 1.42) &&
        ink(u, 1.58) &&
        !ink(u, 1.17) &&
        !ink(u, 1.83) &&
        !ink(u - 0.32 * d, 1.5) &&
        !ink(u + 0.32 * d, 1.5)
      ) {
        dotted = true
        break
      }
    }
    found.push({ x: center, duration: dotted ? 3 : 2 })
  }
  return found
}

// An exact hand-specific sum is required. A partial run, a rest belonging
// to another voice, or a missing glyph must not shift the remaining music.
type Event = { x: number; duration: number; index: number }
export function restPlan(
  notes: Event[],
  rests: Rest[],
  beats: number,
  d: number,
  joined: (a: number, b: number) => boolean,
) {
  if (!notes.length || !rests.length) return
  const events = notes.map((n) => ({ ...n }))
  for (const rest of rests) {
    const aligned = events.filter((e) => Math.abs(e.x - rest.x) < 0.82 * d)
    if (aligned.length) {
      // In counterpoint, a longer note in one voice can start at the
      // rest in a second voice. The next onset follows the shorter one.
      if (aligned.length !== 1 || aligned[0].duration <= rest.duration) return
      aligned[0].duration = rest.duration
    } else events.push({ ...rest, index: -1 })
  }
  events.sort((a, b) => a.x - b.x)
  const sum = events.reduce((s, e) => s + e.duration, 0)
  let first = -1,
    size = 0
  if (sum !== beats) {
    // Triplets beginning with a rest. The rest and two notes must
    // form one complete group, optionally followed by three more.
    for (const [i, e] of events.entries()) {
      if (e.index !== -1 || e.duration >= 1) continue
      const count = (3 * (sum - beats)) / e.duration
      if (count !== 3 && count !== 6) continue
      const run = events.slice(i, i + count)
      if (run.length !== count || run.some((o, j) => o.duration !== e.duration || (j > 0 && o.index < 0)))
        continue
      if (!joined(run[1].index, run[2].index)) continue
      const next = events[i + count]
      // A beam continuing into another note is not an isolated tuplet.
      if (next && next.index >= 0 && joined(run[count - 1].index, next.index)) continue
      if (
        count === 6 &&
        (joined(run[2].index, run[3].index) ||
          !joined(run[3].index, run[4].index) ||
          !joined(run[4].index, run[5].index))
      )
        continue
      if (first !== -1) return
      first = i
      size = count
    }
    if (first < 0) return
  }
  let t = 0,
    start = 0
  const plan = []
  for (const [i, e] of events.entries()) {
    const tuplet = i >= first && i < first + size
    if (e.index !== -1) plan.push({ index: e.index, t, tuplet })
    // Compute each boundary from the same origin. Rounding errors
    // must not split simultaneous attacks at the next beat.
    if (i === first) start = t
    t = tuplet ? start + ((i - first + 1) * e.duration * 2) / 3 : t + e.duration
  }
  return plan
}
