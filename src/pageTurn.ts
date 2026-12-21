import type { Attack, Page } from './model.ts'

// The preview stays anchored to the outgoing spread even after the cursor
// crosses the page boundary. Only actual note positions drive the transition.
export function previewAnchor(
  previous: number | null,
  pages: Page[],
  hit: Attack | undefined,
  span: number,
  nextPage: number | undefined,
): number | null {
  if (!hit) return null
  const { page, bar } = hit.entry
  const bars = pages[page].bars
  const row = bars.filter((b) => b.row === bar.row)
  const left = Math.min(...row.map((b) => b.x))
  const right = Math.max(...row.map((b) => b.x + b.w))
  const x = (hit.notes[0].x - left) / (right - left)
  if (previous !== null && page === previous + span && bar.row === bars[0].row && x < 0.25) return previous
  if (
    page % span === span - 1 &&
    page + 1 < pages.length &&
    nextPage === page + 1 &&
    bar.row === bars.at(-1)?.row &&
    x >= 0.75
  )
    return page + 1 - span
  return null
}
