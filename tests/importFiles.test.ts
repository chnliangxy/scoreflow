import assert from 'node:assert/strict'
import test from 'node:test'
import { groupName, moveImages, sortImages, validateFiles } from '../src/importFiles.ts'
import { runBatch } from '../src/batch.ts'
import type { Sheet } from '../src/model.ts'

const file = (name: string) => new File([], name)
test('文件选择按类型校验所有文件，兼容大写扩展名', () => {
  assert.equal(validateFiles([file('A.PDF')], 'pdf'), '')
  assert.equal(validateFiles(['A.MXL', 'b.xml', 'x.musicxml'].map(file), 'xml'), '')
  assert.equal(validateFiles(['A.MID', 'B.midi'].map(file), 'midi'), '')
  assert.equal(validateFiles(['a.jpeg', 'b.jpg', 'c.WebP', 'd.PNG'].map(file), 'image'), '')
  assert.match(validateFiles([file('a.png'), file('b.pdf')], 'image'), /b.pdf/)
  assert.match(validateFiles([{ name: 'a.pdf', size: 80 * 1024 * 1024 + 1 } as File], 'pdf'), /80 MB/)
})
test('移组按页序追加，保留同名的不同图片、曲名和原始选择', () => {
  const [a, b, c] = sortImages(['10.png', '1.png', '2.png'].map(file))
  assert.deepEqual([a.name, b.name, c.name], ['1.png', '2.png', '10.png'])
  const d = file('1.png')
  const original = [{ name: '  第一首  ', images: [a, b, c, d] }]
  const groups = moveImages(original, 0, 1, new Set([c, a]))
  assert.deepEqual(
    groups.map((g) => g.images),
    [
      [b, d],
      [a, c],
    ],
  )
  assert.deepEqual(groups.map(groupName), ['第一首', '1'])
  const moved = moveImages(groups, 1, 0, new Set([a]))
  assert.deepEqual(
    moved.map((g) => g.images),
    [[b, d, a], [c]],
  )
  assert.deepEqual(moveImages(moved, 0, -1, new Set([d]))[0].images, [b, a])
  assert.equal(original[0].images.length, 4)
})
test('图片组按曲名独立报告，单组失败不阻断后续保存', async () => {
  const groups = ['甲', '乙'].map((name) => ({ name, images: [file('1.jpg')] }))
  const results: string[] = []
  const saved: string[] = []
  await runBatch(
    groups,
    async (job) => {
      if (!('images' in job) || job.name === '甲') throw Error('损坏')
      return { title: job.name, format: '图片', pages: [] } as unknown as Sheet
    },
    async (s) => {
      saved.push(s.title)
    },
    () => {},
    (r) => results.push(r.name + String(r.failed)),
    new AbortController().signal,
  )
  assert.deepEqual(saved, ['乙'])
  assert.deepEqual(results, ['甲true', '乙false'])
})
