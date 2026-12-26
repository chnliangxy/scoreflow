import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfPaths } from '../src/pdfPaths.ts'
import { readPage } from '../src/localScore.ts'
if (process.argv.length < 3) throw Error('请提供本机 PDF 文件路径')
for (const file of process.argv.slice(2)) {
  const doc = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  try {
    const results = []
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
        4,
        page === 1,
      )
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
  } finally {
    await doc.destroy()
  }
}
