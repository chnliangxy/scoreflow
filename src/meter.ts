type Staff = { x: number; y: number; d: number; end: number }
type Pixel = (x: number, y: number) => number

// Small, font-independent digit masks. Compare ink coverage rather than
// individual pixels: music fonts vary in weight and staff lines cross them.
const masks = [
  ['0', '0011100 0110110 1100011 1100011 1100011 1100011 1100011 0110110 0011100'],
  ['1', '0011100 0111100 1101100 1001100 0001100 0001100 0001100 0001100 0111110'],
  ['2', '0111110 1100111 1100011 0000111 0001100 0011000 0110001 1111111 1100110'],
  ['3', '0111110 1100111 1100011 0000111 0011110 0000111 1100011 1100111 0111110'],
  ['4', '0011100 0011000 0110010 0100110 1100110 1000110 1111111 0000110 0001111'],
  ['5', '1111111 1100000 1100000 1111110 0000111 0000011 1100011 1100111 0111110'],
  ['6', '0011110 0110011 1100011 1100000 1111110 1110011 1100011 1100110 0111110'],
  ['7', '1111111 1111111 1000011 0000110 0001100 0011100 0011100 0011000 0011000'],
  ['8', '0111110 1100011 1110011 0111110 0011110 1100111 1100011 1100011 0111110'],
  ['9', '0111110 0110011 1100011 1100111 0111111 0000011 1100011 1100110 0111100'],
  ['C', '0011110 0110011 1100011 1100011 1100000 1100000 1100001 0110010 0011100'],
  ['9', '0011100 1100111 1100111 1100111 0111111 0000111 0000111 0000111 0111110'],
  ['3', '1111110 0000111 0000111 0000111 0111110 0000111 0000111 0000111 1111110'],
  // Text faces used for tempo numbers have lighter ascenders than music fonts.
  ['6', '0000111 0011000 0110000 0111000 1110110 1110111 1110111 0110110 0011100'],
  ['9', '0011100 0110110 1110111 1110111 0110111 0011110 0000110 0001100 1110000'],
  ['2', '0011100 0111110 1000111 0000110 0000100 0001000 0010001 0111111 1111110'],
].map(([id, rows]) => ({ id, mask: Array.from(rows.replaceAll(' ', ''), Number) }))

function symbol(
  pixel: Pixel,
  left: number,
  right: number,
  top: number,
  bottom: number,
  minHeight: number,
  choices: string,
) {
  let x0 = right,
    x1 = left,
    y0 = bottom,
    y1 = top
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      if (pixel(x, y) <= 0) continue
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  const width = x1 - x0 + 1,
    height = y1 - y0 + 1
  if (height < minHeight || width < height * 0.21 || width > height * 1.12) return
  const n = new Uint16Array(63),
    density = new Float32Array(63)
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const bit = pixel(x, y)
      if (bit < 0) continue
      const k = Math.floor((7 * (x - x0 + 0.5)) / width) + 7 * Math.floor((9 * (y - y0 + 0.5)) / height)
      density[k] += bit
      n[k]++
    }
  let best = '',
    score = Infinity
  for (const { id, mask } of masks) {
    if (!choices.includes(id)) continue
    let error = 0,
      count = 0
    for (let i = 0; i < n.length; i++) {
      if (!n[i]) continue
      const v = density[i] / n[i]
      error += (v - mask[i]) ** 2
      count++
    }
    if (count > 25 && error / count < score) {
      best = id
      score = error / count
    }
  }
  if (score < 0.3) return best
}

// A multi-measure rest has a thick horizontal line on the middle rule.
// Require matching single digits on both staves before adding silent bars.
export function multiRestCount(pixel: Pixel, upper: Staff, lower: Staff, left: number, width: number) {
  const mid = left + width / 2
  const read = ({ y, d }: Staff) => {
    if (d < 5 || width < 6 * d) return
    for (let i = -8; i <= 8; i++) {
      const x = mid + (width * i) / 32
      for (const side of [-1, 1]) {
        if (!pixel(x, y + (2 + side * 0.22) * d) || pixel(x, y + (2 + side * 0.65) * d)) return
      }
    }
    return symbol(
      pixel,
      Math.round(mid - d),
      Math.round(mid + d),
      Math.round(y - 2.6 * d),
      Math.round(y - 0.2 * d),
      d,
      '0123456789',
    )
  }
  const count = read(upper)
  return count && Number(count) >= 2 && count === read(lower) ? Number(count) : 1
}

export function readMeter(
  ink: Uint8Array,
  w: number,
  h: number,
  upper: Staff,
  lower: Staff,
  left: number,
  right: number,
) {
  const d = upper.d
  const start = Math.max(0, Math.round(left + 0.3 * d))
  const end = Math.min(w - 1, Math.floor(left + 6 * d), Math.floor(right) - 1)
  if (d < 5 || end <= start || upper.y < 0 || lower.y + 4 * lower.d >= h) return
  // A printed time signature appears at matching x positions on both staves.
  // Mark staff rules as unknown, not as part of the digit or its background.
  const sample =
    (s: Staff): Pixel =>
    (x, y) => {
      const v = (y - s.y) / s.d
      return Math.abs(v - Math.round(v)) < 0.09 ? -1 : ink[y * w + x]
    }
  const a = sample(upper),
    b = sample(lower)
  function column(x: number, staff: Staff, pixel: Pixel) {
    let n = 0
    for (let y = Math.round(staff.y); y <= staff.y + 4 * staff.d; y++) if (pixel(x, y) > 0) n++
    return n
  }
  const spans: { l: number; r: number }[] = []
  for (let x = start; x <= end; x++) {
    if (column(x, upper, a) < 0.12 * d || column(x, lower, b) < 0.12 * d) continue
    const span = spans.at(-1)
    if (!span || x - span.r > 1 + 0.42 * d) spans.push({ l: x, r: x })
    else span.r = x
  }
  for (const { l, r } of spans) {
    if (l > left + 3 * d || r - l < 0.7 * d || r - l > 3.5 * d) continue
    const y = Math.round(upper.y),
      middle = Math.round(upper.y + 2 * d),
      bottom = Math.round(upper.y + 4 * d)
    let outer = 0,
      upperInk = 0,
      both = 0
    const dy = lower.y - upper.y
    const tolerance = Math.max(1, Math.round(d * 0.09))
    for (let x = l; x <= r; x++)
      for (let j = y; j <= bottom; j++) {
        if (a(x, j) <= 0) continue
        upperInk++
        if (Math.abs(j - middle) > 1.25 * d) outer++
        const row = Math.round(j + dy)
        if (b(x, row) > 0 || b(x, row - tolerance) > 0 || b(x, row + tolerance) > 0) both++
      }
    // Aligned stems or vertically offset chords can share a horizontal span
    // but seldom make the same silhouette on the two staves.
    if (upperInk < 0.7 * d * d || both < upperInk * 0.79) continue
    // A cut-time C has a thin central stroke extending beyond its bowl.
    // Verify it on both staves, then mask it to compare the C itself.
    if (outer < 0.28 * d * d) {
      const crosses = (x: number, s: Staff) => {
        for (let j = Math.ceil(s.y + 0.85 * s.d); j <= s.y + 3.15 * s.d; j++)
          if (!ink[j * w + x]) return false
        return true
      }
      const stroke = new Set<number>()
      const inset = Math.ceil((r - l) * 0.36)
      for (let x = l + inset; x <= r - inset; x++) if (crosses(x, upper) && crosses(x, lower)) stroke.add(x)
      if (stroke.size && stroke.size <= d * 0.25) {
        const outline: Pixel = (x, y) => (stroke.has(x) ? -1 : a(x, y))
        if (symbol(outline, l, r, y, bottom, d * 1.45, 'C0') === 'C')
          return { beats: 4, end: r + 1, signature: '2/2' }
      }
    }
    if (outer < 0.05 * d * d) {
      if (symbol(a, l, r, y, bottom, d * 1.45, 'C0') === 'C')
        return { beats: 4, end: r + 1, signature: '4/4' }
      continue
    }
    function number(top: number, last: number, denominator: boolean) {
      const cols: number[] = []
      for (let x = l; x <= r; x++) {
        let sum = 0
        for (let j = top; j <= last; j++) if (a(x, j) > 0) sum++
        cols.push(sum)
      }
      const x0 = cols.findIndex((v) => v > Math.max(1, 0.09 * d)),
        x1 = cols.findLastIndex((v) => v > Math.max(1, 0.09 * d))
      if (x0 < 0) return
      const read = (u: number, v: number, choices: string) => {
        // In compact music fonts the narrow "1" can lose its serif when
        // the staff lines are removed, leaving a broad solid vertical stroke.
        if (
          choices.includes('1') &&
          v - u < 0.92 * d &&
          cols.slice(u, v + 1).filter((v) => v >= 1.35 * d).length >= 0.24 * d
        )
          return '1'
        return symbol(a, u + l, v + l, top, last, d * 1.25, choices)
      }
      if (x1 - x0 <= d * 1.8) {
        const digit = read(x0, x1, denominator ? '248' : '123456789')
        // On small scans the staff rule erases the centre row of the mask.
        // Inspect the sides of the upper loop just above the rule: 3 opens
        // left, 6 opens right, and 9 retains a heavy stroke on both sides.
        if (denominator || d < 8 || d > 12 || (digit !== '8' && digit !== '3')) return digit
        const row = Math.floor(upper.y + 0.9 * d)
        const width = x1 - x0 + 1
        let left = 0,
          right = 0
        for (let i = 0; i < Math.round(0.36 * width); i++) {
          left += a(l + x0 + i, row)
          right += a(l + x1 - i, row)
        }
        if (digit === '8' && !left && right > 0.2 * width) return '3'
        if (digit === '8' && left > 0.26 * width && right <= 1) return '6'
        if (digit === '3' && left > 0.26 * width && right > 0.26 * width) return '9'
        return digit
      }
      let cut = x0 + Math.ceil((x1 - x0) * 0.31)
      // Split joined numerals at the valley of the column projection.
      for (let x = cut + 1; x < x0 + (x1 - x0) * 0.69; x++)
        if (cols[x] < cols[cut] || (cols[x] === cols[cut] && x <= (x0 + x1) / 2)) cut = x
      if (cols[cut] > 0.32 * d) return
      const p = read(x0, cut - 1, denominator ? '1' : '123'),
        q = read(cut + 1, x1, denominator ? '6' : '0123456789')
      // A narrow 8 can match the 6 mask after removing the staff rule.
      // Check for ink closing the upper loop on both printed numerators.
      if (!denominator && p === '1' && q === '6') {
        const closed = (s: Staff, pixel: Pixel) => {
          let rows = 0
          for (let j = Math.ceil(s.y + 0.52 * s.d); j <= s.y + 0.82 * s.d; j++) {
            let strokes = 0
            for (let x = l + cut + 1; x <= l + x1; x++)
              if (pixel(x, j) > 0 && pixel(x - 1, j) === 0) strokes++
            if (strokes === 2) rows++
          }
          return rows >= s.d * 0.16
        }
        if (closed(upper, a) && closed(lower, b)) return '18'
      }
      if (p && q) return p + q
    }
    const n = Number(number(y, middle, false)),
      denom = Number(number(middle, bottom, true))
    if (n > 0 && n <= 32 && [2, 4, 8, 16].includes(denom))
      return { beats: (n * 4) / denom, end: r + 1, signature: n + '/' + denom }
  }
}

export function readTempo(ink: Uint8Array, w: number, h: number, upper: Staff) {
  return tempoMark(ink, w, h, upper)?.bpm
}
export function tempoMark(ink: Uint8Array, w: number, h: number, upper: Staff) {
  const { d, x, y } = upper
  if (d < 5) return
  const read: Pixel = (i, j) => ink[j * w + i] || 0
  const stop = Math.min(Math.floor(x + 32 * d), w - 1)
  // Find the two short horizontal rules of the metronome mark's "=".
  for (let j = Math.max(0, Math.floor(y - 10 * d)); j < Math.min(y - 0.65 * d, h); j++) {
    for (let i = Math.max(0, Math.floor(x)); i <= stop; i++) {
      if (!read(i, j)) continue
      const left = i
      while (i < stop && read(i + 1, j)) i++
      const len = i + 1 - left
      if (len < d * 0.55 || len > d * 1.75) continue
      const mid = left + Math.floor(len / 2)
      if (read(mid, j - 1)) continue
      let k = j
      while (read(mid, k) && k - j < 0.31 * len) k++
      if (k - j >= 0.31 * len) continue
      while (!read(mid, k) && k - j < 0.6 * len) k++
      if (k - j < 0.2 * len || k - j > 0.6 * len || !read(mid, k)) continue
      if (!read(left + 1, k) || !read(i - 1, k) || read(left - 2, k) || read(i + 2, k)) continue
      const cy = Math.round((j + k) / 2)
      let stem = false
      for (let u = Math.max(0, left - Math.round(2 * d)); u < left - 0.28 * d; u++) {
        let n = 0
        for (let v = cy - Math.round(1.05 * d); v <= cy; v++) n += read(u, v)
        if (n >= 0.8 * d) stem = true
      }
      if (!stem) continue
      const top = Math.max(0, cy - Math.round(0.85 * len)),
        bottom = Math.min(h - 1, cy + Math.round(0.85 * len))
      let result = ''
      let next = i + Math.max(3, Math.round(0.12 * len))
      while (result.length < 3) {
        const hasInk = (u: number) => {
          for (let v = top; v <= bottom; v++) if (read(u, v)) return true
          return false
        }
        let x0 = next
        while (x0 < Math.min(w, next + len) && !hasInk(x0)) x0++
        if (x0 >= Math.min(w, next + (result ? 0.45 : 1) * len)) break
        next = x0 + 1
        while (next < Math.min(w, x0 + len * 1.5) && hasInk(next)) next++
        const digit = symbol(read, x0, next - 1, top, bottom, len * 0.86, '0123456789')
        if (!digit) break
        result += digit
      }
      if (+result >= 25 && +result <= 240)
        return { bpm: +result, left: left - 2 * d, right: next, top, bottom }
    }
  }
}
