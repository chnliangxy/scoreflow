import { linkPageTies } from './ties'
import { engrave } from './engrave'
import { pdfPaths } from './pdfPaths'
import { readPage, retimePage, type Shape } from './localScore'
import {
  scanVersion,
  recoverEmpty,
  guideVersion,
  rhythmVersion,
  upgradeGuide,
  upgradeRhythm,
} from './rhythmUpgrade'
import { detectLayout, cleanCanvas, needsLayout } from './margins'
import { createStore, del, set, values } from 'idb-keyval'
import { keyBlue, headRadii, isBlack, type Page, type Sheet } from './model'
const db = createStore('folio-library', 'sheets')
export const store = (s: Sheet) => set(s.id, s, db)
export const remove = (id: string) => del(id, db)
export async function library() {
  const scores = await values<Sheet>(db)
  if (!scores.length && !localStorage.folioSeeded) {
    const result = await fetch('/api/sample/river.pdf')
    if (result.ok && result.headers.get('content-type')?.includes('pdf')) {
      const sample = await importScore(
        new File([await result.blob()], 'River Flows in You.pdf'),
        () => {},
        true,
      )
      await store(sample)
      scores.push(sample)
    }
    localStorage.folioSeeded = '1'
  }
  for (const s of scores) {
    if (s.pages[0]?.layout === undefined) {
      await prepareLayout(s.pages[0], true)
      if (s.pages[0].layout) s.cover = await coverFor(s.pages)
    }
  }
  return scores
}
async function guide(file: Blob) {
  if (file.size !== 1096906 || !crypto.subtle) return
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
  try {
    const data = await (await fetch('/api/sample/river.json')).json()
    if (data.hash === hash) return data.pages as Page[]
  } catch {
    /* Optional local example. */
  }
}
export function asBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(Error('无法生成谱页'))), 'image/png'),
  )
}
function paper(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  return c
}
async function drawImage(blob: Blob, c: HTMLCanvasElement) {
  const img = new Image(),
    url = URL.createObjectURL(blob)
  try {
    img.src = url
    await img.decode()
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function prepareLayout(page: Page, first: boolean, source?: HTMLCanvasElement) {
  if (!needsLayout(page.layout)) return
  const w = Math.min(1024, page.w)
  const c = paper(w, Math.round((w * page.h) / page.w))
  try {
    if (source) c.getContext('2d')!.drawImage(source, 0, 0, w, c.height)
    else await drawImage(page.image, c)
    page.layout = detectLayout(c.getContext('2d')!.getImageData(0, 0, w, c.height).data, w, c.height, first)
  } catch {
    page.layout = null
  } finally {
    c.width = 0
  }
}
async function coverFor(pages: Page[], source?: HTMLCanvasElement, total = pages.length) {
  const cover = paper(880, Math.round((880 * pages[0].h) / pages[0].w))
  if (source) cover.getContext('2d')!.drawImage(source, 0, 0, cover.width, cover.height)
  else await drawImage(pages[0].image, cover)
  if (pages[0].layout) cleanCanvas(cover, pages[0].layout, 1, total)
  return cover.toDataURL('image/jpeg', 0.9)
}
export async function prepareRhythm(s: Sheet, progress: (msg: string) => void) {
  if (s.format === 'PDF' && (s.rhythmVersion ?? 0) < guideVersion && !s.pages.some((p) => p.local)) {
    // Match the bundled PDF by hash, never by the user-editable title.
    const preset = await guide(s.source)
    if (preset) s = upgradeGuide(s, preset)
  }
  const retime = async (page: Page, initialBeats: number, index: number) => {
    progress('正在按最新规则更新')
    const { w, h } = page
    const c = paper(w, h)
    try {
      await drawImage(page.image, c)
      const data = c.getContext('2d')!.getImageData(0, 0, w, h).data
      // Restoring missing heads needs a fresh scan. Preserve manual edits
      // and PDF vector positions when only the raster preview is available.
      if (page.local === 'image') {
        const result = readPage(data, w, h, [], initialBeats, index === 0)
        if (
          result.bars.length === page.bars.length &&
          result.bars.every((bar, k) => {
            const old = page.bars[k]
            // Correcting a key signature moves the start of the first
            // measure. Match its unchanged right barline in that case.
            const first = page.bars[k - 1]?.row !== old.row
            return (
              old.row === bar.row &&
              (Math.abs(old.x - bar.x) < w * 0.01 ||
                (first && Math.abs(old.x + old.w - bar.x - bar.w) < w * 0.01))
            )
          })
        )
          return result
      }
      return retimePage(data, w, h, page.bars, initialBeats, index === 0)
    } finally {
      c.width = 0
    }
  }
  const updated = await upgradeRhythm(s, retime)
  const result = await recoverEmpty(
    updated,
    async (page, beats, i) => {
      progress('正在按最新规则更新')
      return scanImage(page, beats, i === 0)
    },
    retime,
  )
  if (result !== s)
    for (const [i, page] of result.pages.entries()) {
      const prev = result.pages[i - 1]
      if (prev?.local && page.local && page !== s.pages[i] && prev !== s.pages[i - 1])
        linkPageTies(prev.bars.at(-1), page.bars[0])
    }
  return result
}
function scan(c: HTMLCanvasElement, paths: Shape[] = [], initialBeats = 4, firstPage = true) {
  const { width: w, height: h } = c
  const pixels = c.getContext('2d')!.getImageData(0, 0, w, h).data
  let result = readPage(pixels, w, h, paths, initialBeats, firstPage)
  if (!result.bars.length && paths.length) result = readPage(pixels, w, h, [], initialBeats, firstPage)
  const { bars, vectorHeads, tempo } = result
  return {
    bars,
    tempo,
    scanVersion,
    local: bars.length ? (vectorHeads ? ('vector' as const) : ('image' as const)) : undefined,
  }
}
export type ImportSession = { worker?: import('pdfjs-dist/legacy/build/pdf.mjs').PDFWorker }
export async function importScore(
  file: File,
  progress: (msg: string) => void,
  seed = false,
  session?: ImportSession,
  images: File[] = [file],
): Promise<Sheet> {
  if (file.size > 80 * 1024 * 1024) throw Error('请选择小于 80 MB 的文件')
  const ext = file.name.split('.').pop()?.toLowerCase()
  let title = file.name.replace(/\.[^.]*$/, ''),
    author = '',
    format = 'PDF',
    bpm = 80
  let pages: Page[] = []
  function scanNext(c: HTMLCanvasElement, paths: Shape[] = []) {
    const { tempo, ...notes } = scan(c, paths, pages.at(-1)?.bars.at(-1)?.beats ?? 4, !pages.length)
    if (!pages.length && tempo) bpm = tempo
    return notes
  }
  // Generate the thumbnail and layout before releasing the full canvas.
  // Re-decoding each stored PNG for both operations is costly on mobile.
  let cover = ''
  async function append(c: HTMLCanvasElement, total: number, paths: Shape[] = []) {
    const page: Page = {
      w: c.width,
      h: c.height,
      ...(preset?.[pages.length] ?? scanNext(c, paths)),
      ink: [],
      image: await asBlob(c),
    }
    await prepareLayout(page, !pages.length, c)
    if (!preset) linkPageTies(pages.at(-1)?.bars.at(-1), page.bars[0])
    pages.push(page)
    if (pages.length === 1) cover = await coverFor(pages, c, total)
  }
  const preset = seed && ext === 'pdf' ? await guide(file) : undefined
  if (import.meta.env.MODE === 'tablet' && preset) {
    // Pre-rendered original pages keep first launch independent of PDF worker support in Android WebView.
    title = 'River Flows in You'
    author = 'Yiruma · 李闰珉'
    bpm = 70
    for (const [index, page] of preset.entries()) {
      const result = await fetch('/api/sample/page-' + index + '.png')
      if (!result.ok) throw Error('无法读取内置样谱')
      pages.push({ ...page, image: await result.blob(), ink: [] })
    }
  } else if (ext === 'pdf') {
    progress('正在加载 PDF 组件')
    // Keep the renderer and worker on the same compatibility build for older WebViews.
    const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
    pdf.GlobalWorkerOptions.workerSrc = (
      await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    ).default
    progress('正在读取 PDF 文件')
    const data = await file.arrayBuffer()
    progress('正在解析 PDF')
    if (session) session.worker ??= new pdf.PDFWorker()
    const task = pdf.getDocument({ data, worker: session?.worker })
    try {
      const doc = await task.promise
      if (doc.numPages > 100) throw Error('单次最多导入 100 页，请拆分文件')
      if (preset) {
        title = 'River Flows in You'
        author = 'Yiruma · 李闰珉'
        bpm = 70
      }
      for (let i = 0; i < doc.numPages; i++) {
        progress('正在读取第 ' + (i + 1) + ' / ' + doc.numPages + ' 页')
        const p = await doc.getPage(i + 1)
        const base = p.getViewport({ scale: 1 })
        const scale = Math.min(2523 / base.width, 3650 / base.height)
        const view = p.getViewport({ scale })
        const c = paper(Math.round(view.width), Math.round(view.height))
        try {
          const paths = preset ? [] : pdfPaths(await p.getOperatorList(), pdf.OPS, view.transform)
          await p.render({ canvas: c, viewport: view }).promise
          if (!preset) progress('正在本地识谱 ' + (i + 1) + ' / ' + doc.numPages)
          await append(c, doc.numPages, paths)
        } finally {
          c.width = 0
          p.cleanup()
        }
      }
    } finally {
      await task.destroy()
    }
  } else if (ext && ['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    format = '图片'
    if (images.length > 100) throw Error('每份曲谱最多合并 100 张图片')
    for (const [index, image] of images.entries()) {
      if (image.size > 80 * 1024 * 1024) throw Error(image.name + ' 超过 80 MB')
      progress('正在识别图片 ' + (index + 1) + ' / ' + images.length)
      const img = await createImageBitmap(image)
      const scale = Math.min(1, 2523 / img.width, 3650 / img.height)
      const c = paper(Math.round(img.width * scale), Math.round(img.height * scale))
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      img.close()
      try {
        await append(c, images.length)
      } finally {
        c.width = 0
      }
    }
  } else if (ext === 'mid' || ext === 'midi') {
    format = 'MIDI'
    progress('正在读取 MIDI 并排版')
    const midi = (await import('./midiFile')).parseMidi(new Uint8Array(await file.arrayBuffer()))
    const music = await (await import('./xml')).readMusic(new File([midi.xml], 'score.musicxml'), midi.notes)
    pages = music.pages
    bpm = midi.bpm
  } else if (ext && ['mxl', 'musicxml', 'xml'].includes(ext)) {
    format = 'MusicXML'
    progress('正在排版乐谱')
    const music = await (await import('./xml')).readMusic(file)
    pages = music.pages
    title = music.title || title
    author = music.author
    bpm = music.bpm
  } else throw Error('支持 PDF、图片、MusicXML 和 MIDI 文件')
  if (!pages.length) throw Error('没有可显示的谱页')
  progress('正在整理谱面')
  for (const [i, page] of pages.entries()) await prepareLayout(page, i === 0)
  return {
    rhythmVersion: preset ? guideVersion : rhythmVersion,
    originalBpm: bpm,
    id:
      crypto.randomUUID?.() ??
      Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join(''),
    title,
    author,
    folder: '',
    favorite: false,
    created: Date.now(),
    opened: 0,
    cover: cover || (await coverFor(pages)),
    format,
    pages,
    bpm,
    page: 0,
    beat: 0,
    black: false,
    source: file,
  }
}
export async function scanImage(p: Page, initialBeats: number, firstPage = true) {
  const c = paper(p.w, p.h)
  try {
    await drawImage(p.image, c)
    const { bars } = scan(c, [], initialBeats, firstPage)
    return bars
  } finally {
    c.width = 0
  }
}
export async function recognizePage(p: Page, initialBeats = 4, firstPage = true) {
  if (import.meta.env.MODE === 'tablet') return scanImage(p, initialBeats, firstPage)
  const res = await fetch('/api/recognize', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Folio': 'page' },
    body: p.image,
  })
  if (!res.ok || !res.headers.get('content-type')?.includes('json'))
    throw Error([422, 429, 503].includes(res.status) ? await res.text() : '识谱需要连接本机服务')
  const data = await res.json()
  return data.bars as Page['bars']
}
const rendered = new WeakMap<Page['bars'], Promise<Blob>>()
export function editedImage(page: Page) {
  if (!page.bars.some((b) => b.notes.some((n) => n.changed || n.added))) return Promise.resolve(page.image)
  const cached = rendered.get(page.bars)
  if (cached) return cached
  const task = (async () => {
    const c = paper(page.w, page.h)
    try {
      await drawImage(page.image, c)
      engrave(c.getContext('2d')!, page.bars)
      return await asBlob(c)
    } finally {
      c.width = 0
    }
  })()
  rendered.set(page.bars, task)
  return task
}

export async function exportPDF(s: Sheet) {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle(s.title)
  doc.setAuthor(s.author)
  for (const [index, page] of s.pages.entries()) {
    const c = paper(page.w, page.h)
    await drawImage(await editedImage(page), c)
    if (page.layout) cleanCanvas(c, page.layout, index + 1, s.pages.length)
    const ctx = c.getContext('2d')!,
      u = page.w / 1000
    ctx.lineJoin = ctx.lineCap = 'round'
    for (const b of page.bars)
      for (const n of b.notes) {
        const blue = s.black && isBlack(n.m) && !n.mute
        if (blue) {
          const { rx, ry } = headRadii(n, u)
          ctx.save()
          ctx.globalCompositeOperation = 'screen'
          ctx.fillStyle = keyBlue
          ctx.beginPath()
          ctx.ellipse(n.x, n.y, rx, ry, (-22 * Math.PI) / 180, 0, 2 * Math.PI)
          ctx.fill()
          ctx.restore()
        }
      }
    for (const ink of page.ink) {
      ctx.strokeStyle = ctx.fillStyle = ink.color
      ctx.lineWidth = ink.size
      const [a, ...rest] = ink.points
      if (ink.label) {
        ctx.font = ink.size + 'px sans-serif'
        ctx.fillText(ink.label, a.x, a.y)
        continue
      }
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      for (const pt of rest) ctx.lineTo(pt.x, pt.y)
      ctx.stroke()
    }
    const png = await doc.embedPng(await (await asBlob(c)).arrayBuffer())
    const width = 595.28,
      height = (width * page.h) / page.w
    doc.addPage([width, height]).drawImage(png, { x: 0, y: 0, width, height })
    c.width = 0
  }
  const files = (window as Window & { FolioFiles?: { save: (data: string) => void } }).FolioFiles
  if (import.meta.env.MODE === 'tablet' && files) {
    const data = await doc.saveAsBase64()
    if (data.length > 64_000_000) throw Error('导出内容过大')
    files.save(data)
    return
  }
  const url = URL.createObjectURL(new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.download = s.title + '（标注版）.pdf'
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
