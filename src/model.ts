// Coordinates are always stored in the original page's space. Time is in quarter notes.
export type Point = { x: number; y: number }
export type Note = Point & {
  m: number
  t: number
  d: number
  printed?: Point & { m: number; t: number; d: number; headW?: number; headH?: number }
  staffTop?: number
  space?: number
  headW?: number
  headH?: number
  roll?: number // Playback delay in beats, preserving the written attack.
  grace?: boolean
  writtenAlter?: number // Explicit accidental on this head, including a natural (0).
  tie?: boolean
  changed?: boolean
  mute?: boolean
  added?: boolean
}
export type Bar = Point & {
  w: number
  h: number
  row: number
  beats: number
  signature?: string
  notes: Note[]
  repeat?: string
  continues?: boolean // no closing barline before the next system
  firstEnding?: boolean // one-measure volta ending at a backward repeat
}
export type Ink = { color: string; size: number; points: Point[]; label?: string }
export type Page = {
  scanVersion?: number
  local?: 'vector' | 'image'
  layout?: import('./margins').Layout | null
  image: Blob
  w: number
  h: number
  bars: Bar[]
  ink: Ink[]
}
export type Sheet = {
  id: string
  title: string
  author: string
  folder: string
  favorite: boolean
  format: string
  cover: string
  originalBpm?: number
  created: number
  opened: number
  page: number
  beat: number
  bpm: number
  rhythmVersion?: number
  black: boolean
  pages: Page[]
  source: Blob
}
export type Entry = {
  signature?: string
  page: number
  index: number
  bar: Bar
  start: number
  number: number
  segment?: number // physical position when printed bars span systems
}
export type Attack = { at: number; notes: Note[]; entry: Entry }
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(m % 12)
export const nameOf = (m: number) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][m % 12] + (Math.floor(m / 12) - 1)
export function timeline(pages: Pick<Page, 'bars'>[]) {
  const entries: Entry[] = [],
    attacks: Attack[] = []
  let total = 0,
    repeatStart = 0
  let signature: string | undefined
  let number = 1
  const original = pages.flatMap((p, page) =>
    p.bars.map((bar, index) => {
      signature = bar.signature ?? signature
      const printed = number
      if (!bar.continues) number++
      return { page, index, bar, signature, number: printed }
    }),
  )
  // A bass note can sustain through more than 24 accompaniment attacks.
  // Preserve overlapping voices of the same pitch until their releases.
  const voices = new Map<number, { n: Note; at: number }[]>()
  function add(i: number) {
    const entry: Entry = { ...original[i], start: total }
    if (entry.number !== i + 1) entry.segment = i + 1
    entries.push(entry)
    for (const note of [...entry.bar.notes].sort((a, b) => a.t - b.t)) {
      if (note.mute || note.t >= entry.bar.beats) continue
      const at = total + note.t
      const active = (voices.get(note.m) ?? []).filter((v) => v.at + v.n.d >= at - 0.02)
      if (note.tie) {
        const last = active.find((v) => v.at < at && Math.abs(v.at + v.n.d - at) < 0.02)
        if (last) {
          last.n.d = at - last.at + note.d
          continue
        }
      }
      const n = { ...note }
      active.unshift({ at, n })
      voices.set(note.m, active)
      if (attacks[attacks.length - 1]?.at !== at) attacks.push({ at, notes: [], entry })
      attacks[attacks.length - 1]!.notes.push(n)
    }
    total += entry.bar.beats
  }
  original.forEach(({ bar }, i) => {
    if (bar.repeat === 'LEFT' || bar.repeat === 'BOTH') repeatStart = i
    add(i)
    if (bar.repeat === 'RIGHT' || bar.repeat === 'BOTH') {
      const end = bar.firstEnding && i > repeatStart && i + 1 < original.length ? i : i + 1
      for (let j = repeatStart; j < end; j++) add(j)
      repeatStart = i + 1
    }
  })
  return { entries, attacks, total }
}
export function atBeat<T>(seq: T[], beat: number, key: (t: T) => number): T | undefined {
  let lo = 0,
    hi = seq.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (key(seq[mid]) <= beat) lo = mid + 1
    else hi = mid
  }
  return seq[lo - 1]
}

// A new user-directed run starts on the first occurrence of the printed
// measure. Automatic progress always keeps its unfolded beat.
export function firstPassBeat(entries: Entry[], beat: number) {
  const active = atBeat(entries, beat, (e) => e.start)
  if (!active || beat >= active.start + active.bar.beats) return beat
  const first = entries.find((e) => (e.segment ?? e.number) === (active.segment ?? active.number))!
  return first === active ? beat : first.start + (beat - active.start)
}

// Resolve score coordinates before interpreting touches in the page margins.
export function measureAt(entries: Entry[], page: number, pt: Point, active?: Entry) {
  const contains = (e: Entry) =>
    e.page === page &&
    pt.x >= e.bar.x &&
    pt.x < e.bar.x + e.bar.w &&
    pt.y >= e.bar.y &&
    pt.y <= e.bar.y + e.bar.h
  if (active && contains(active)) return active
  const match = entries.find(contains)
  if (match) return match
  // A clef or key signature can precede the first bar's left boundary.
  const visible = entries.filter((e) => e.page === page)
  const left = visible.reduce((min, e) => Math.min(min, e.bar.x), Infinity)
  if (pt.x >= left) return visible.find(({ bar }) => pt.x < bar.x && pt.y >= bar.y && pt.y <= bar.y + bar.h)
}

export const keyBlue = '#075cff'
export function headRadii(n: Note, u: number) {
  return { rx: n.headW ? n.headW * 0.56 : u * 6.6, ry: n.headH ? n.headH * 0.53 : u * 4.5 }
}
