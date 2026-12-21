import type { Page } from './model.ts'

type Band = { source: number; top: number; height: number }
export type PageFit = {
  left: number
  width: number
  height: number
  bands: Band[]
  y: (source: number) => number
  fromY: (top: number) => number
  pageNumberY?: number
}

// Bands keep the original scale. Interpolate only the spaces between them,
// in both directions, so the same coordinates work for notes, ink and taps.
function mapY(bands: Band[], value: number, from: 'source' | 'top') {
  const to = from === 'source' ? 'top' : 'source'
  for (let i = 0; i < bands.length; i++) {
    const band = bands[i]
    if (value <= band[from] + band.height || i === bands.length - 1) return band[to] + (value - band[from])
    const next = bands[i + 1]
    if (value < next[from]) {
      const fraction = (next[from] - value) / (next[from] - band[from] - band.height)
      return next[to] - fraction * (next[to] - band[to] - band.height)
    }
  }
  return value
}

// The viewport is in CSS pixels. All returned distances use source image units.
export function fitPage(page: Page, width: number, availableHeight: number): PageFit {
  const { w, h } = page
  const frame = page.layout?.frame
  if (!frame)
    return {
      left: 0,
      width: w,
      height: h,
      bands: [{ source: 0, top: 0, height: h }],
      y: (v) => v,
      fromY: (v) => v,
    }

  const frameWidth = frame.w * w
  const frameHeight = frame.h * h
  const footer = w * 0.021
  const excess = frameHeight + footer - (availableHeight * frameWidth) / width
  // Preserve air between systems, even if the result needs vertical scrolling.
  const minGap = 0.013 * w
  const gaps = (page.layout?.gaps ?? []).filter((g) => g.h * h > minGap)
  const capacity = gaps.reduce((total, g) => total + g.h * h - minGap, 0)
  const bands: Band[] = []
  const start = frame.y * h
  let source = start,
    removed = 0
  if (excess > 0 && capacity > 0) {
    const fraction = Math.min(1, excess / capacity)
    for (const gap of gaps) {
      const end = gap.y * h
      bands.push({ source, top: source - start - removed, height: end - source })
      source = end + gap.h * h
      removed += fraction * (gap.h * h - minGap)
    }
  }
  bands.push({ source, top: source - start - removed, height: start + frameHeight - source })
  const height = frameHeight - removed + footer
  return {
    left: frame.x * w,
    width: frameWidth,
    height,
    bands,
    pageNumberY: height - w * 0.007,
    y: (value) => mapY(bands, value, 'source'),
    fromY: (value) => mapY(bands, value, 'top'),
  }
}

// First reclaim blank rows. For dense scores use one vertical scale throughout
// the book so the notation doesn't change size when turning a page. Very tall
// pages and original PDFs can scroll instead of being squeezed to any height.
export function fitBook(pages: Page[], width: number, availableHeight: number) {
  const initial = pages.map((page) => fitPage(page, width, availableHeight))
  const heightOf = (fit: PageFit) => (width * fit.height) / fit.width
  const minScale = 0.75
  let scale = 1
  for (const fit of initial) {
    if (fit.pageNumberY === undefined) continue
    const ratio = availableHeight / heightOf(fit)
    if (ratio >= minScale) scale = Math.min(scale, ratio)
  }
  return initial.map((fit, i) => {
    if (scale >= 1 - 1e-6 || fit.pageNumberY === undefined) return { ...fit, displayHeight: heightOf(fit) }
    const adjusted = fitPage(pages[i], width, availableHeight / scale)
    return { ...adjusted, displayHeight: heightOf(adjusted) * scale }
  })
}
