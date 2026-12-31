import type { Bar } from './model.ts'

export function sameMeasure(a: Bar, b: Bar, width: number) {
  const tolerance = Math.min(width * 0.01, a.w / 4)
  return (
    Math.abs(a.y - b.y) < a.h * 0.15 &&
    Math.abs(a.h - b.h) < a.h * 0.2 &&
    Math.abs(a.x + a.w - b.x - b.w) < tolerance
  )
}

// A formerly missing system changes both row numbers and bar indices.
// Match an edit by its paper coordinates. Never guess where to move it.
export function mergeScan(before: Bar[], after: Bar[], width: number) {
  const count = (bars: Bar[]) => bars.reduce((sum, b) => sum + b.notes.length, 0)
  const found = count(after)
  if (!found || found < count(before) * 0.8) return
  if (!before.length) return after
  // Fewer bars are safe only when the new boundaries exactly cover
  // old fragments or omit an empty system-end courtesy signature.
  if (after.length < before.length) {
    let j = 0
    for (const b of after) {
      const start = j
      while (j < before.length && before[j].row === b.row && before[j].x < b.x + b.w - width * 0.003) j++
      if (
        j === start ||
        Math.abs(before[start].x - b.x) > width * 0.005 ||
        !sameMeasure(before[j - 1], b, width)
      )
        return
      const parts = before.slice(start, j)
      if (parts.length > 1 && count([b]) < count(parts) * 0.9) return
      // Accept two fragments only if every original head survives at
      // its paper position. Edited fragments are protected below.
      if (parts.length === 2) {
        const remaining = b.notes.slice()
        for (const part of parts)
          for (const n of part.notes) {
            const k = remaining.findIndex(
              (o) => Math.abs(o.x - n.x) < width * 0.002 && Math.abs(o.y - n.y) < width * 0.002,
            )
            if (k < 0) return
            remaining.splice(k, 1)
          }
        if (remaining.length || parts.some((part) => !part.notes.length)) return
      }
      const tail = before[j]
      if (
        tail &&
        tail.row === b.row &&
        !tail.notes.length &&
        tail.w < width * 0.1 &&
        before[j + 1]?.row !== b.row
      )
        j++
    }
    if (j !== before.length) return
  }
  const expanded = after.length > before.length
  if (expanded && after[after.length - 1].row <= before[before.length - 1].row) {
    // On an unchanged system only an empty measure may expand, and its
    // replacement rests must cover precisely the same printed interval.
    let j = 0
    for (const old of before) {
      const first = after[j]
      if (!first || old.row !== first.row || Math.abs(old.x - first.x) > width * 0.005) return
      if (!sameMeasure(old, first, width)) {
        if (old.notes.length) return
        while (true) {
          const part = after[j]
          if (!part || part.row !== old.row || part.notes.length || part.beats !== old.beats) return
          if (sameMeasure(old, part, width)) break
          if (!after[j + 1] || Math.abs(part.x + part.w - after[j + 1].x) > width * 0.002) return
          j++
        }
      }
      j++
    }
    if (j !== after.length) return
  }
  const merged = after.slice()
  const used = new Set<number>()
  for (const [i, old] of before.entries()) {
    if (after.length === before.length && (old.row !== after[i].row || !sameMeasure(old, after[i], width)))
      return
    if (!old.notes.some((n) => n.changed || n.added || n.mute)) continue
    const k = after.length !== before.length ? after.findIndex((b) => sameMeasure(old, b, width)) : i
    if (k < 0 || used.has(k) || Math.abs(old.x - after[k].x) >= width * 0.01) return
    used.add(k)
    merged[k] = { ...old, row: after[k].row }
  }
  return merged
}
