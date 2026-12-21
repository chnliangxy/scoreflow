// Coordinates are normalized. The source bitmap stays untouched for recognition,
// manual correction and switching back to the original layout.
export type Box = { x: number; y: number; w: number; h: number }
export type Layout = {
  music: Box
  title?: Box
  // Older library entries contain only music/title. The fitted frame is
  // independent from those masks so exported PDFs keep their original layout.
  frame?: Box
  gaps?: { y: number; h: number }[]
}
export function needsLayout(layout: Layout | null | undefined) {
  return layout === undefined || (layout !== null && !layout.frame)
}
export function detectLayout(rgba: Uint8ClampedArray, w: number, h: number, first: boolean): Layout | null {
  const ink = new Uint8Array(w * h)
  const rows = new Uint32Array(h)
  const center = new Uint32Array(h)
  const lines: number[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (rgba[4 * i + 1] > 228 || rgba[4 * i + 3] < 100) continue
      ink[i] = 1
      rows[y]++
      if (x > w * 0.26 && x < w * 0.74) center[y]++
    }
    if (rows[y] > w * 0.38 && (!y || rows[y - 1] <= w * 0.38)) lines.push(y)
  }
  // Require five parallel, evenly spaced lines before trimming any page.
  const staves: number[][] = []
  for (let i = 0; i + 4 < lines.length; i++) {
    const group = lines.slice(i, i + 5)
    const space = (group[4] - group[0]) / 4
    if (
      space < 2 ||
      space > w * 0.035 ||
      group.some((y, j) => Math.abs(y - group[0] - space * j) > Math.max(1.5, space * 0.2))
    )
      continue
    staves.push(group)
    i += 4
  }
  if (!staves.length) return null
  const start = staves[0][0],
    end = staves.at(-1)![4]
  const space = (staves[0][4] - start) / 4
  // Stop in white space beyond the clefs, ledger lines and performance marks.
  function boundary(from: number, dir: number) {
    let run = 0
    for (let y = from; y >= 0 && y < h; y += dir) {
      run = rows[y] <= 1 ? run + 1 : 0
      if (run >= Math.max(space, 5) && Math.abs(y - from) >= space * 4)
        return Math.round(y - dir * run * 0.25)
    }
    return dir > 0 ? h : 0
  }
  const top = boundary(start, -1)
  const bottom = boundary(end, 1)
  // An incomplete staff outside the detected range may be real music.
  if (lines.filter((y) => y < top).length >= 3 || lines.filter((y) => y > bottom).length >= 3) return null
  let left = w,
    right = 0
  for (const group of staves)
    for (const y of group) {
      let a = 0,
        b = w - 1
      while (!ink[y * w + a] && a < w) a++
      while (!ink[y * w + b] && b > 0) b--
      left = Math.min(left, a)
      right = Math.max(right, b)
    }
  left = Math.max(0, Math.floor(left - space * 5))
  right = Math.min(w, Math.ceil(right + space * 4))
  const layout: Layout = { music: { x: left / w, y: top / h, w: (right - left) / w, h: (bottom - top) / h } }
  // Retain the largest centered line of text, excluding separate side columns.
  let best = 0
  for (let a = 0; first && top >= space * 3 && a < top; a++) {
    if (center[a] < 2) continue
    let b = a
    while (b + 1 < top && center[b + 1] >= 2) b++
    if (b - a >= Math.max(4, space * 0.75) && b - a > best) {
      const side = (dir: number) => {
        let blank = 0,
          x = Math.floor(w / 2)
        for (; x > 0 && x < w - 1; x += dir) {
          let dark = false
          for (let y = a; y <= b; y++)
            if (ink[y * w + x]) {
              dark = true
              break
            }
          blank = dark ? 0 : blank + 1
          if (blank > w * 0.045) break
        }
        return x
      }
      const x = side(-1),
        r = side(1)
      if (r - x > w * 0.1) {
        best = b - a
        layout.title = { x: x / w, y: Math.max(0, a - 2) / h, w: (r - x) / w, h: (b - a + 5) / h }
      }
    }
    a = b
  }
  // Scan only ink that survives the clean-page masks. Measure braces,
  // accidentals and measure numbers too: a bar's x starts after the clef.
  const visible = new Uint8Array(h)
  let x0 = w,
    x1 = 0,
    y0 = h,
    y1 = 0
  for (const box of [layout.music, layout.title]) {
    if (!box) continue
    const start = Math.round(box.x * w),
      end = Math.round((box.x + box.w) * w)
    const bottomY = Math.min(h, Math.round((box.y + box.h) * h))
    for (let y = Math.round(box.y * h); y < bottomY; y++) {
      for (let x = start; x < end; x++) {
        if (!ink[y * w + x]) continue
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x + 1)
        visible[y] = 1
      }
      if (visible[y]) {
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y + 1)
      }
    }
  }
  if (x1 <= x0 || y1 <= y0) return null
  const padding = Math.ceil(w * 0.008)
  const frameLeft = Math.max(0, x0 - padding),
    frameTop = Math.max(0, y0 - padding)
  layout.frame = {
    x: frameLeft / w,
    y: frameTop / h,
    w: (Math.min(w, x1 + padding) - frameLeft) / w,
    h: (Math.min(h, y1 + padding) - frameTop) / h,
  }
  // Only long runs of completely blank scan lines are eligible. Leave a
  // buffer at each edge for the antialiasing lost at detection resolution.
  layout.gaps = []
  for (let y = y0; y < y1; y++) {
    if (visible[y]) continue
    const start = y
    while (y < y1 && !visible[y]) y++
    if (y - start >= Math.max(8, space * 1.25))
      layout.gaps.push({ y: (start + 2) / h, h: (y - start - 4) / h })
  }
  return layout
}

export function inset(b: Box) {
  return `inset(${b.y * 100}% ${(1 - b.x - b.w) * 100}% ${(1 - b.y - b.h) * 100}% ${b.x * 100}%)`
}
export function cleanCanvas(c: HTMLCanvasElement, layout: Layout, number: number, count: number) {
  const ctx = c.getContext('2d')!
  const { width: w, height: h } = c
  ctx.save()
  ctx.fillStyle = 'white'
  ctx.beginPath()
  ctx.rect(0, 0, w, h)
  for (const box of [layout.music, layout.title])
    if (box) ctx.rect(box.x * w, box.y * h, box.w * w, box.h * h)
  ctx.fill('evenodd')
  if (layout.music.y + layout.music.h < 0.977) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#59615e'
    ctx.font = `${w * 0.014}px sans-serif`
    ctx.fillText(number + ' / ' + count, w / 2, h * 0.988)
  }
  ctx.restore()
}
