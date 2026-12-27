import type { VerovioToolkit } from 'verovio/esm'
import { createScoreToolkit } from './scoreEngine.ts'
import DOMPurify from 'dompurify'
import { strFromU8, unzipSync } from 'fflate'
import { clamp, type Page, type Note } from './model.ts'

// Verovio emits an attack for every printed notehead, including the destination
// of a tie. Give just those notes stable IDs when the exporter omitted them.
function tieStops(xml: Document) {
  const stops = new Set<string>()
  let serial = 0
  for (const mark of xml.querySelectorAll('note > tie[type="stop"], note > notations > tied[type="stop"]')) {
    const note = mark.closest('note')!
    if (!note.id) {
      let id
      do id = 'sfTie' + ++serial
      while (xml.getElementById(id))
      note.id = id
    }
    stops.add(note.id)
  }
  return { stops, changed: serial > 0 }
}

export function musicTiming(tool: VerovioToolkit, stops: Set<string>, simpleRepeats: boolean) {
  const notes = new Map<string, { at: number; t: number; d: number }>()
  const length = new Map<string, number>()
  let previous = '',
    start = 0,
    at = 0
  for (const ev of tool.renderToTimemap({ includeMeasures: true, useFractions: true })) {
    at = ev.qstamp ?? ev.qfrac![0] / ev.qfrac![1]
    if (ev.measureOn) {
      if (previous) length.set(previous, at - start)
      previous = ev.measureOn
      start = at
    }
    for (const id of ev.off ?? []) {
      const n = notes.get(id)
      if (n && at > n.at) n.d = at - n.at
    }
    for (const id of ev.on ?? []) notes.set(id, { at, t: at - start, d: 0.1 })
  }
  if (previous) length.set(previous, at - start)
  return {
    note(id: string) {
      const n = notes.get(id)
      if (!n) return
      const m = tool.getMIDIValuesForElement(id).pitch
      if (m) return { m, t: n.t, d: n.d, tie: stops.has(id) }
    },
    measure(id: string) {
      const attrs = simpleRepeats ? tool.getElementAttr(id) : {}
      const left = attrs.left === 'rptstart',
        right = attrs.right === 'rptend'
      return {
        beats: length.get(id) || 4,
        repeat: left && right ? 'BOTH' : left ? 'LEFT' : right ? 'RIGHT' : undefined,
      }
    },
  }
}

export async function readMusic(
  file: File,
  performanceNotes?: Map<string, import('./midiFile').PerformanceNote>,
) {
  let data = ''
  if (file.name.toLowerCase().endsWith('.mxl')) {
    const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) =>
        /\.(xml|musicxml)$/i.test(f.name) && !f.name.startsWith('META-INF/') && f.originalSize < 12e6,
    })
    const first = Object.values(archive)[0]
    if (!first) throw Error('压缩包中没有乐谱')
    data = strFromU8(first)
  } else data = await file.text()
  const xml = new DOMParser().parseFromString(data, 'application/xml')
  if (!xml.querySelector('score-partwise,score-timewise')) throw Error('无法识别此 MusicXML')
  const { stops, changed } = tieStops(xml)
  if (changed) data = new XMLSerializer().serializeToString(xml)
  // The shared timeline supports two passes through a contiguous phrase.
  const simpleRepeats =
    !!xml.querySelector('repeat') && !xml.querySelector('ending,repeat[times]:not([times="2"])')
  const title = xml.querySelector('work-title, movement-title')?.textContent ?? ''
  const author = xml.querySelector('creator[type="composer"]')?.textContent ?? ''
  const bpm = clamp(
    Math.round(Number(xml.querySelector('sound[tempo]')?.getAttribute('tempo')) || 90),
    25,
    240,
  )
  const tool = await createScoreToolkit()
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-4000px;top:0;width:2100px;height:2970px;visibility:hidden'
  document.body.append(host)
  const pages: Page[] = []
  try {
    tool.setOptions({
      pageWidth: 2100,
      pageHeight: 2970,
      scale: 100,
      svgViewBox: true,
      breaks: 'auto',
      header: 'auto',
      footer: 'none',
    })
    if (!tool.loadData(data)) throw Error('无法排版此文件')
    const timing = musicTiming(tool, stops, simpleRepeats)
    for (let p = 1; p <= tool.getPageCount(); p++) {
      host.innerHTML = DOMPurify.sanitize(tool.renderToSVG(p), {
        ADD_TAGS: ['use'],
        FORBID_TAGS: ['script', 'foreignObject', 'style', 'image'],
      })
      const svg = host.querySelector('svg')!
      // Verovio normally sets these in a generated stylesheet. Keep the stylesheet
      // out of the document and allow only the fixed presentation attributes.
      svg
        .querySelectorAll('ellipse,path,polygon,polyline,rect')
        .forEach((el) => el.setAttribute('stroke', 'currentColor'))
      svg.querySelectorAll('g.placeholder').forEach((el) => el.remove())
      svg.querySelectorAll('g.dir,g.dynam,g.mNum').forEach((el) => el.setAttribute('font-style', 'italic'))
      svg.setAttribute('width', '2100')
      svg.setAttribute('height', '2970')
      for (const el of svg.querySelectorAll('use'))
        if (!el.getAttribute('xlink:href')?.startsWith('#') && !el.getAttribute('href')?.startsWith('#'))
          el.remove()
      const frame = svg.getBoundingClientRect()
      const bars: Page['bars'] = []
      Array.from(svg.querySelectorAll('g.system')).forEach((system, row) => {
        const r = system.getBoundingClientRect()
        for (const measure of system.querySelectorAll('g.measure')) {
          const bounds = measure.getBoundingClientRect(),
            notes: Note[] = []
          for (const el of measure.querySelectorAll('g.note')) {
            const box = (el.querySelector('.notehead') || el).getBoundingClientRect()
            const note = performanceNotes?.get(el.id) ?? timing.note(el.id)
            if (!note) continue
            notes.push({
              ...note,
              headW: box.width,
              headH: box.height,
              x: box.x + box.width / 2 - frame.x,
              y: box.y + box.height / 2 - frame.y,
            })
          }
          bars.push({
            x: bounds.left - frame.left,
            y: r.top - frame.top,
            w: bounds.width,
            h: r.height,
            row,
            notes,
            ...timing.measure(measure.id),
          })
        }
      })
      const image = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
      pages.push({ w: 2100, h: 2970, image, ink: [], bars })
    }
    if (
      performanceNotes &&
      pages.flatMap((p) => p.bars).reduce((sum, b) => sum + b.notes.length, 0) !== performanceNotes.size
    )
      throw Error('MIDI 排版未能保留所有音符')
    return { pages, title, author, bpm }
  } finally {
    host.remove()
    tool.destroy()
  }
}
