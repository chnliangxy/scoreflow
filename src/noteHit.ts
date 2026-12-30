import { headRadii, type Entry, type Note, type Point } from './model.ts'

// Work in page coordinates, but keep the touch allowance in CSS pixels.
// The caller can still use measureAt for taps in the rest of a measure.
export function noteAt(
  entries: Entry[],
  page: number,
  pt: Point,
  pageWidth: number,
  renderedWidth: number,
  active?: Entry,
): { entry: Entry; note: Note } | undefined {
  const px = pageWidth / renderedWidth
  if (!(px > 0) || !Number.isFinite(px)) return
  const unit = pageWidth / 1000
  let best: { entry: Entry; note: Note } | undefined
  let distance = Infinity
  for (const entry of entries) {
    if (entry.page !== page) continue
    for (const note of entry.bar.notes) {
      if (note.mute || note.t < 0 || note.t >= entry.bar.beats || note.d <= 0) continue
      const dx = pt.x - note.x
      const dy = pt.y - note.y
      const squared = dx * dx + dy * dy
      if (squared >= distance) continue
      const { rx, ry } = headRadii(note, unit)
      const width = Math.max(12 * px, rx + 4 * px)
      const height = Math.max(12 * px, ry + 4 * px)
      if ((dx / width) ** 2 + (dy / height) ** 2 > 1) continue
      best = { entry, note }
      distance = squared
    }
  }
  if (!best || !active) return best

  // Repeats duplicate the same physical notes. The difference between the
  // timeline index and physical segment is constant within a pass.
  const index = entries.indexOf(active)
  const samePass =
    entries[index + (best.entry.segment ?? best.entry.number) - (active.segment ?? active.number)]
  if (
    index >= 0 &&
    samePass &&
    (samePass.segment ?? samePass.number) === (best.entry.segment ?? best.entry.number)
  )
    best.entry = samePass
  return best
}
