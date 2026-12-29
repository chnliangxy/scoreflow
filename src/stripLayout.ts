import { clamp, type Bar, type Page } from './model.ts'
import type { PageFit } from './pageFit.ts'

export type StripMeasure = { bar: Bar; page: number; center: number; width: number; scale: number }

// Slice only in the gaps between systems. PDF bars include a fixed margin
// around the staves, but high notes and fingerings can extend beyond it.
function systems(page: Page) {
  const rows = new Map<number, Bar[]>()
  for (const b of page.bars) {
    if (!rows.has(b.row)) rows.set(b.row, [])
    rows.get(b.row)!.push(b)
  }
  const groups = [...rows.values()].map((bars) => {
    const top = Math.min(...bars.map((b) => b.y))
    const bottom = Math.max(...bars.map((b) => b.y + b.h))
    return { bars, top, bottom, axis: (top + bottom) / 2 }
  })
  const { layout, w, h } = page
  const cuts = groups.slice(1).map((row, i) => {
    const previous = groups[i]
    const mid = (previous.bottom + row.top) / 2
    const gaps = (layout?.gaps ?? [])
      .map((g) => (g.y + g.h / 2) * h)
      .filter((y) => y > previous.axis && y < row.axis && Math.abs(y - mid) < 0.06 * w)
    return gaps.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] ?? mid
  })
  const frame = layout?.frame
  return groups.map(({ bars, top, bottom, axis }, i) => {
    const source = Math.max(0, cuts[i - 1] ?? (layout ? layout.music.y * h : top - w * 0.037))
    const end = Math.min(h, cuts[i] ?? (layout ? (layout.music.y + layout.music.h) * h : bottom + w * 0.037))
    const left = Math.max(0, frame ? frame.x * w : Math.min(...bars.map((b) => b.x)) - 0.09 * w)
    const right = Math.min(
      w,
      frame ? (frame.x + frame.w) * w : Math.max(...bars.map((b) => b.x + b.w)) + 0.012 * w,
    )
    const height = Math.max(1, end - source)
    const fit: PageFit = {
      left,
      width: right - left,
      height,
      bands: [{ source, top: 0, height }],
      y: (y) => y - source,
      fromY: (y) => y + source,
    }
    return { bars, fit, axis: axis - source }
  })
}

export function stripLayout(pages: Page[], width: number, height: number, zoom = 1) {
  const systemsByPage = pages.flatMap((p, page) => systems(p).map((row) => ({ ...row, page })))
  const widths = pages.flatMap((p) => p.bars.map((b) => b.w / p.w)).sort((a, b) => a - b)
  // Keep the same scale and staff baseline when crossing page boundaries.
  let above = 0,
    below = 0
  for (const row of systemsByPage) {
    const w = pages[row.page].w
    above = Math.max(above, row.axis / w)
    below = Math.max(below, (row.fit.height - row.axis) / w)
  }
  const fullWidth =
    zoom *
    Math.min(
      Math.max(1, height - 12) / Math.max(0.01, above + below),
      width / Math.max(0.15, widths[Math.floor(widths.length / 2)] ?? 1),
    )
  const baseline = (height + (above - below) * fullWidth) / 2
  const measures: StripMeasure[] = []
  const lookup = new Map<Bar, StripMeasure>()
  // Allow leading context for browsing and trailing space for listening.
  let x = width / 2
  const rows = systemsByPage.map(({ page, bars, fit, axis }) => {
    const scale = fullWidth / pages[page].w
    const left = x
    for (const bar of bars) {
      const m = {
        page,
        bar,
        scale,
        center: left + (bar.x + bar.w / 2 - fit.left) * scale,
        width: bar.w * scale,
      }
      measures.push(m)
      lookup.set(bar, m)
    }
    x += fit.width * scale + 6
    return {
      page,
      bars,
      fit,
      left,
      top: baseline - axis * scale,
      width: fit.width * scale,
      height: fit.height * scale,
    }
  })
  const extra = Math.ceil(Math.max(0, (fullWidth * (above + below) - height) / 2))
  for (const row of rows) row.top += extra
  return { rows, measures, lookup, length: x + width * 0.94, extra }
}

// Each listening window occupies the left half. Use fixed boundaries
// derived from the score so missed attacks and seeks land in the same view.
function readingOffset(m: StripMeasure, width: number, noteX?: number) {
  const left = m.center - m.width / 2
  if (m.width <= width * 0.46) return left - Math.min(width * 0.16, (width * 0.54 - m.width) / 2)

  // A wide measure can have a large clef, key signature or trailing rest.
  // Only split it if the sounding columns themselves need more room.
  const { bar, scale } = m
  let first = Infinity,
    last = -Infinity
  for (const n of bar.notes) {
    if (n.mute || n.t < 0 || n.t >= bar.beats || n.d <= 0) continue
    first = Math.min(first, n.x)
    last = Math.max(last, n.x)
  }
  if (first > last) {
    first = bar.x
    last = bar.x + bar.w
  }
  const span = (last - first) * scale
  // Keep near-half-screen phrases intact. A 2.5% inset at each end
  // leaves at least 47.5% of the viewport ahead of the last attack.
  const sections = Math.max(1, Math.ceil(span / (width * 0.5)))
  const step = span / sections
  const column = ((noteX ?? first) - first) * scale
  const index = step ? clamp(Math.floor(column / step), 0, sections - 1) : 0
  return left + (first - bar.x) * scale + (index + 0.5) * step - width * 0.275
}

export function stripOffset(m: StripMeasure, width: number, noteX?: number, listen = false) {
  if (listen) return readingOffset(m, width, noteX)
  const center = m.center - width / 2
  if (m.width <= width) return center
  const cursor = (noteX ?? m.bar.x) - m.bar.x
  const delta = clamp(cursor * m.scale, 0, m.width) - m.width / 2
  const margin = width * 0.3
  return center + Math.sign(delta) * Math.max(0, Math.abs(delta) - margin)
}

// Pick by the interval under the middle of the screen, not just by
// distance to the center: a very wide bar may border a short pickup.
export function stripSelection(measures: StripMeasure[], center: number, width: number, listen = false) {
  const distance = (m: StripMeasure) => Math.max(0, Math.abs(m.center - center) - m.width / 2)
  const nearest = measures.reduce((best, m) => (distance(m) < distance(best) ? m : best))
  const bar = nearest.bar
  if (!listen && nearest.width <= width) return { bar }
  const x = bar.x + bar.w / 2 + (center - nearest.center) / nearest.scale
  const notes = bar.notes.filter((n) => !n.mute && n.t >= 0 && n.t < bar.beats && n.d > 0)
  const note = notes.length
    ? notes.reduce((best, n) => (Math.abs(n.x - x) < Math.abs(best.x - x) ? n : best))
    : undefined
  return { bar, note }
}
