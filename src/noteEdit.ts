import { clamp, type Bar, type Note, type Point } from './model.ts'

export function editHit(bars: Bar[], pt: Point, scale: number, adding: boolean) {
  let best: { index: number; note: number; distance: number } | undefined
  bars.forEach((bar, index) =>
    bar.notes.forEach((n, note) => {
      if (adding && !n.added) return
      const distance = Math.hypot(pt.x - n.x, pt.y - n.y)
      if (distance > Math.max((adding ? 9 : 17) * scale, (n.headW ?? 0) * 0.7)) return
      if (!best || distance < best.distance || (distance === best.distance && n.added))
        best = { index, note, distance }
    }),
  )
  return best
}
export function suggestNote(bar: Bar, pt: Point): Note {
  const valid = bar.notes.filter((n) => !n.mute && n.t < bar.beats)
  const near = valid.slice().sort((a, b) => Math.abs(a.x - pt.x) - Math.abs(b.x - pt.x))[0]
  const pitch = valid.slice().sort((a, b) => Math.abs(a.y - pt.y) - Math.abs(b.y - pt.y))[0]
  const snap = near && Math.abs(near.x - pt.x) < (near.headW ?? bar.h * 0.065) * 0.85
  const before = valid.filter((n) => n.x < pt.x).sort((a, b) => b.x - a.x)[0]
  const after = valid.filter((n) => n.x > pt.x).sort((a, b) => a.x - b.x)[0]
  const start = before?.t ?? 0,
    end = after?.t ?? bar.beats
  const fraction =
    (pt.x - (before?.x ?? bar.x)) / Math.max(1, (after?.x ?? bar.x + bar.w) - (before?.x ?? bar.x))
  const t = snap
    ? near.t
    : clamp(Math.round((start + (end - start) * fraction) * 4) / 4, 0, Math.max(0, bar.beats - 0.25))
  const space = staffSpace(bar)
  const staffTop = topOf(bar, pt.y, space)
  const steps = Math.round((2 * (pt.y - staffTop)) / space)
  const anchor = valid
    .filter((n) => topOf(bar, n.y, space) === staffTop)
    .sort((a, b) => Math.abs(a.y - pt.y) - Math.abs(b.y - pt.y))[0]
  const offset = anchor ? Math.round((2 * (anchor.y - staffTop)) / space) - steps : -steps
  const line = degree(anchor?.m ?? (pt.y < bar.y + bar.h / 2 ? 77 : 57)) + offset
  const natural = Math.floor(line / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][((line % 7) + 7) % 7]
  return {
    space,
    staffTop,
    x: snap ? near.x : pt.x,
    y: staffTop + (steps * space) / 2,
    m: pitch && Math.abs(pitch.y - pt.y) < space * 0.3 ? pitch.m : clamp(natural, 21, 108),
    t,
    d: near?.d ?? 1,
    added: true,
    changed: true,
  }
}
export function reviseBar(bar: Bar, index: number, note?: Note) {
  if (!note) return bar.notes[index]?.added ? { ...bar, notes: bar.notes.filter((_, i) => i !== index) } : bar
  const notes = bar.notes.slice()
  if (index === -1) notes.push({ ...note, added: true, changed: true })
  else
    notes[index] = {
      ...note,
      changed: true,
      tie: note.m === notes[index].m && note.t === notes[index].t ? notes[index].tie : false,
    }
  return { ...bar, notes }
}

// Keep the original engraving immutable across successive edits.
const degree = (m: number) => 7 * Math.floor(m / 12) + [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][m % 12]
export function staffSpace(bar: Bar) {
  const sizes = bar.notes
    .flatMap((n) => (n.space ? [n.space] : n.headH ? [n.headH / 0.94] : []))
    .sort((a, b) => a - b)
  return sizes[Math.floor(sizes.length / 2)] ?? bar.h / 20
}
function topOf(bar: Bar, y: number, unit: number) {
  return y < bar.y + bar.h / 2 ? bar.y + 2 * unit : bar.y + bar.h - 6 * unit
}
export function placeNote(bar: Bar, n: Note, m: number, t: number, d: number): Note {
  const space = n.space ?? staffSpace(bar)
  const printed =
    n.printed ??
    (n.added ? undefined : { x: n.x, y: n.y, m: n.m, t: n.t, d: n.d, headW: n.headW, headH: n.headH })
  const base = printed ?? n
  const staffTop = n.staffTop ?? topOf(bar, base.y, space)
  let x = n.x
  if (t !== n.t) {
    const others = bar.notes.filter((o) => o !== n && !o.mute).sort((a, b) => a.t - b.t)
    const on = others.find((o) => Math.abs(o.t - t) < 0.001)
    const left = others.filter((o) => o.t < t).at(-1) ?? { t: 0, x: bar.x + space }
    const right = others.find((o) => o.t > t) ?? { t: bar.beats, x: bar.x + bar.w - space }
    x =
      printed?.t === t
        ? printed.x
        : (on?.x ?? left.x + ((right.x - left.x) * (t - left.t)) / Math.max(0.001, right.t - left.t))
  }
  const y = base.y - ((degree(m) - degree(base.m)) * space) / 2
  return {
    ...n,
    printed,
    space,
    staffTop,
    x,
    y,
    m,
    t,
    d,
    changed: true,
    headW: space * (d >= 4 ? 1.5 : 1.15),
    headH: space,
  }
}
