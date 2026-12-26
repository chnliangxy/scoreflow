import type { Attack, Entry, Note } from './model.ts'

// Web Audio schedules ahead of the cursor. Keep only pending and still-held
// voices, including bass notes that span several subsequent attacks.
export class KeyActivity {
  private voices: { m: number; down: number; up: number }[] = []

  schedule({ at, notes }: Attack) {
    for (const { m, d, roll = 0 } of notes) this.voices.push({ m, down: at + roll, up: at + d })
  }

  at(beat: number) {
    this.voices = this.voices.filter((v) => beat < v.up)
    return [...new Set(this.voices.filter((v) => v.down <= beat).map((v) => v.m))]
  }
}

// timeline() merges ties into a single long note. Starting *on* a later
// head needs a fresh onset for its remaining length, only for this playback.
export function fromTiedHead(events: Attack[], entry: Entry, head: Note): Attack[] {
  const at = entry.start + head.t
  const index = events.findIndex((e) => e.at >= at)
  const chord = events[index]?.at === at ? events[index] : undefined
  if (chord?.notes.some((n) => n.m === head.m)) return events
  let remaining = head.d
  for (let i = (index < 0 ? events.length : index) - 1; i >= 0; i--) {
    const ev = events[i]
    const earlier = ev.notes.find((n) => n.m === head.m)
    if (!earlier) continue
    remaining = Math.max(head.d, ev.at + earlier.d - at)
    break
  }
  const first = { at, entry, notes: [...(chord?.notes ?? []), { ...head, d: remaining }] }
  return [first, ...(index < 0 ? [] : events.slice(index + Number(!!chord)))]
}

// A playback attack can span written ties. Use the printed heads on the
// current bar, even if their sound began on a previous page.
export function playingHeads(entry: Entry, beat: number, pitches: readonly number[]) {
  if (!pitches.length) return
  const notes = entry.bar.notes.filter((n) => {
    const down = entry.start + n.t
    return !n.mute && down <= beat && beat < down + n.d && pitches.includes(n.m)
  })
  if (!notes.length) return
  // Keep the cursor on the latest column, independent of the older bass.
  const latest = notes.reduce((a, b) => (a.t >= b.t ? a : b))
  return { entry, at: entry.start + latest.t, notes, cursorX: latest.x }
}

// Use scheduled attacks so ties, muted heads and earlier sustained notes
// are treated exactly as they are in playback, even on a repeated bar.
export function simultaneousHeads(picked: Note, hit?: Attack) {
  if (!hit || hit.at !== hit.entry.start + picked.t) return []
  return hit.notes.filter((n) => n.x !== picked.x || n.y !== picked.y || n.m !== picked.m)
}
