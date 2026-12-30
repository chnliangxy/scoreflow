import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfPaths } from '../src/pdfPaths.ts'
import { readPage } from '../src/localScore.ts'
import { linkPageTies } from '../src/ties.ts'
const variations = process.argv[2] === '--variations'
const audit = process.argv[2] === '--audit'
const compare = audit || process.argv[2] === '--compare'
if (compare && !process.env.WECHAT_ROOT) throw Error('请指定 WECHAT_ROOT 小程序工程目录')
const files = process.argv.slice(variations || compare ? 3 : 2)
if (!files.length) throw Error('请提供本机 PDF 文件路径')
for (const file of files) {
  const doc = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  try {
    const results = []
    const pages = []
    let beats = 4
    for (let page = 1; page <= doc.numPages; page++) {
      const p = await doc.getPage(page)
      const base = p.getViewport({ scale: 1 })
      const viewport = p.getViewport({ scale: Math.min(2523 / base.width, 3650 / base.height) })
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
      const paths = pdfPaths(await p.getOperatorList(), OPS, viewport.transform)
      await p.render({ canvas, viewport }).promise
      const { width: w, height: h } = canvas
      const { bars, staffs, keys, vectorHeads } = readPage(
        canvas.getContext('2d').getImageData(0, 0, w, h).data,
        w,
        h,
        paths,
        beats,
        page === 1,
      )
      beats = bars.at(-1)?.beats ?? beats
      if (variations || compare) {
        linkPageTies(pages.at(-1)?.bars.at(-1), bars[0])
        pages.push({ bars })
      }
      const notes = bars.flatMap((b) => b.notes)
      if (
        !notes.length ||
        notes.some((n) => !(n.m >= 21 && n.m <= 108 && n.x >= 0 && n.y >= 0 && n.x < w && n.y < h))
      )
        process.exitCode = 1
      results.push({ page, staves: staffs.length, keys, bars: bars.length, notes: notes.length, vectorHeads })
      p.cleanup()
    }
    console.log(JSON.stringify({ file: basename(file), results }))
    if (variations || compare) {
      const { checkVariations, compareScans, scanWeChat } = await import('./check-variations.mjs')
      if (audit) {
        const wx = await scanWeChat(file)
        for (const [suffix, data] of [
          ['android', pages],
          ['wx', wx.pages],
        ]) {
          await writeFile(file + '.' + suffix + '.json', JSON.stringify(data))
        }
      } else if (compare) await compareScans(file, pages)
      else await checkVariations(file, pages)
    }
  } finally {
    await doc.destroy()
  }
}
