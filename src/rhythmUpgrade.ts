import { atBeat, timeline, type Page, type Sheet } from './model.ts'
import { sameMeasure } from './scanUpgrade.ts'

export const rhythmVersion = 24
export const scanVersion = 5
// The bundled guide has its own revisions. Do not rescan unrelated local PDFs.
export const guideVersion = 5

export function upgradeGuide(s: Sheet, preset: Page[]): Sheet {
  const pages = s.pages.map((page, i) => {
    const calibrated = new Map(
      preset[i]?.bars.flatMap((bar) => bar.notes.map((n) => [n.x + ',' + n.y, n] as const)),
    )
    return {
      ...page,
      bars: page.bars.map((bar, index) => ({
        ...bar,
        repeat: preset[i]?.bars.length === page.bars.length ? preset[i].bars[index].repeat : bar.repeat,
        notes: bar.notes.map((n) => {
          if (n.changed || n.added) return n
          const corrected = calibrated.get(n.x + ',' + n.y)
          return corrected ? { ...n, m: corrected.m, t: corrected.t, d: corrected.d } : n
        }),
      })),
    }
  })
  return { ...s, pages, beat: remapBeat(s, pages), rhythmVersion: guideVersion }
}

type Retime = (
  page: Page,
  initialBeats: number,
  index: number,
) => Promise<{
  bars: Page['bars']
  tempo?: number
  merged?: boolean
}>

function barOrder(pages: Page[]) {
  // Reuse the playback order (including repeats), without duplicating all the notes.
  return timeline(pages.map(({ bars }) => ({ bars: bars.map((bar) => ({ ...bar, notes: [] })) })))
}

function remapBeat(s: Sheet, pages: Page[]) {
  if (!s.beat) return 0
  const before = barOrder(s.pages)
  const after = barOrder(pages)
  if (s.beat >= before.total) return after.total
  const old = atBeat(before.entries, s.beat, (entry) => entry.start)
  if (!old) return 0
  // A newly recognized repeat inserts entries ahead of the saved position.
  const occurrences = before.entries
    .slice(0, before.entries.indexOf(old) + 1)
    .filter((e) => e.page === old.page && e.index === old.index).length
  const page = pages[old.page]
  const found =
    page.bars.length === s.pages[old.page].bars.length
      ? old.index
      : page.bars.findIndex((b) => sameMeasure(old.bar, b, page.w))
  const index = found < 0 ? Math.min(old.index, page.bars.length - 1) : found
  const matches = after.entries.filter((e) => e.page === old.page && e.index === index)
  const next = matches[occurrences - 1] ?? matches[0]
  if (!next) return 0
  return next.start + ((s.beat - old.start) / old.bar.beats) * next.bar.beats
}

// Refresh only imported local OMR pages. Keep the previous book intact if any
// image cannot be decoded, so a partial conversion never shifts later measures.
export async function upgradeRhythm(s: Sheet, retime: Retime): Promise<Sheet> {
  if (s.format === 'MusicXML' || (s.rhythmVersion ?? 0) >= rhythmVersion) return s
  const pages = s.pages.slice()
  let tempo: number | undefined
  let updated = false
  let beats = 4
  for (const [i, page] of s.pages.entries()) {
    if (!page.local || !page.bars.length) {
      beats = page.bars.at(-1)?.beats ?? beats
      continue
    }
    try {
      const result = await retime(page, beats, i)
      if (
        (!result.merged && result.bars.length !== page.bars.length) ||
        result.bars.some((b) => !(b.beats > 0 && Number.isFinite(b.beats)))
      )
        return s
      // Keep edited measures intact, including timing, muted and added
      // notes. Other measures on the same page can still gain new heads.
      const bars = result.merged
        ? result.bars
        : result.bars.map((bar, k) => {
            const old = page.bars[k]
            return old.notes.some((n) => n.changed || n.added || n.mute) ? old : bar
          })
      pages[i] = { ...page, bars }
      beats = bars.at(-1)?.beats ?? beats
      if (i === 0) tempo = result.tempo
      updated = true
    } catch {
      return s
    }
  }
  if (!updated) return s
  return {
    ...s,
    pages,
    rhythmVersion,
    beat: remapBeat(s, pages),
    originalBpm: tempo ?? s.originalBpm,
    bpm: s.bpm === (s.originalBpm ?? 80) ? (tempo ?? s.bpm) : s.bpm,
  }
}

// Retry only empty pages on scanner updates. A newly recovered time signature
// can also change the meter inherited by the first bars of a later page.
export async function recoverEmpty(
  s: Sheet,
  scan: (p: Page, beats: number, i: number) => Promise<Page['bars']>,
  retime?: Retime,
) {
  if (s.format === 'MusicXML' || !s.pages.some((p) => !p.bars.length && (p.scanVersion ?? 0) < scanVersion))
    return s
  const pages = s.pages.slice()
  let repaired = false
  for (const [i, p] of pages.entries()) {
    const beats = pages[i - 1]?.bars.at(-1)?.beats ?? 4
    try {
      if (p.bars.length) {
        if (repaired && retime && p.local && !p.bars[0].signature && p.bars[0].beats !== beats) {
          const result = await retime(p, beats, i)
          if (result.bars.length === p.bars.length) {
            const bars = result.bars.map((bar, k) => {
              const old = p.bars[k]
              return old.notes.some((n) => n.changed || n.added || n.mute) ? old : bar
            })
            pages[i] = { ...p, bars }
          }
        }
        repaired = repaired && pages[i].bars.at(-1)?.beats !== p.bars.at(-1)?.beats
        continue
      }
      if ((p.scanVersion ?? 0) >= scanVersion) continue
      const bars = await scan(p, beats, i)
      repaired = bars.length > 0
      pages[i] = { ...p, bars, scanVersion, local: bars.length ? 'image' : undefined }
    } catch {
      continue
    }
  }
  const before = barOrder(s.pages)
  const old = atBeat(before.entries, s.beat, (e) => e.start)
  const after = barOrder(pages)
  const same = (e: typeof old) => e?.page === old?.page && e?.index === old?.index
  const pass = old ? before.entries.filter(same).indexOf(old) : 0
  const match = after.entries.filter(same)
  const entry = old?.page === s.page ? (match[pass] ?? match[0]) : undefined
  const beat =
    entry && old
      ? entry.start + ((s.beat - old.start) / old.bar.beats) * entry.bar.beats
      : (after.entries.find((e) => e.page === s.page)?.start ?? s.beat)
  return { ...s, pages, beat }
}
