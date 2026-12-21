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
  return {
    x: snap ? near.x : pt.x,
    y: pt.y,
    m: pitch?.m ?? 60,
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
