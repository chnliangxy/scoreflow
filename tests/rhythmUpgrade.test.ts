import test from 'node:test'
import assert from 'node:assert/strict'
import { guideVersion, rhythmVersion, upgradeGuide, upgradeRhythm } from '../src/rhythmUpgrade.ts'
import type { Bar, Page, Sheet } from '../src/model.ts'

function sheet() {
  const pages = (['image', 'vector'] as const).map(
    (local) =>
      ({
        local,
        image: new Blob(),
        ink: [{ color: '#123456', size: 1, points: [{ x: 150, y: 32 }] }],
        bars: [0, 1].map((row) => ({ row, x: 10, y: 100 * row, w: 600, h: 80, beats: 4, notes: [] }) as Bar),
      }) as Page,
  )
  return { format: 'PDF', pages, page: 1, beat: 10, bpm: 80, originalBpm: 80, source: new Blob() } as Sheet
}

test('旧谱按页继承变拍，原速和阅读位置同步更新，原图与笔记保持不变', async () => {
  const s = sheet()
  const inherited: number[] = []
  const result = await upgradeRhythm(s, async (page, meter, i) => {
    inherited.push(meter)
    return {
      bars: page.bars.map((b) => ({ ...b, beats: i === 0 ? 4.5 : 6 })),
      tempo: i === 0 ? 90 : 120,
    }
  })
  assert.deepEqual(inherited, [4, 4.5])
  assert.equal(result.page, 1)
  assert.equal(result.beat, 12)
  assert.equal(result.bpm, 90)
  assert.equal(result.originalBpm, 90)
  assert.equal(result.rhythmVersion, rhythmVersion)
  assert.equal(result.source, s.source)
  assert.equal(result.pages[1].image, s.pages[1].image)
  assert.equal(result.pages[0].ink, s.pages[0].ink)
  assert.equal(s.pages[0].bars[0].beats, 4)
})

test('手动调速保留，重复段定位仍保留在第二次经过的小节', async () => {
  const s = sheet()
  s.pages[0].bars[1].repeat = 'RIGHT'
  s.page = 0
  s.bpm = 62
  const result = await upgradeRhythm(s, async (page) => ({
    bars: page.bars.map((b) => ({ ...b, beats: 3 })),
    tempo: 90,
  }))
  assert.equal(result.originalBpm, 90)
  assert.equal(result.bpm, 62)
  assert.equal(result.beat, 7.5)
})

test('新版本、预制曲谱及 MusicXML 均跳过重算，任一页失败时保留旧数据', async () => {
  const old = sheet()
  let calls = 0
  for (const s of [
    { ...old, rhythmVersion },
    { ...old, format: 'MusicXML' },
    { ...old, pages: old.pages.map((p) => ({ ...p, local: undefined })) },
  ]) {
    assert.equal(
      await upgradeRhythm(s, async (page) => {
        calls++
        return { bars: page.bars }
      }),
      s,
    )
  }
  assert.equal(calls, 0)
  const result = await upgradeRhythm(old, async (page, _, i) => {
    if (i === 1) throw new Error('decode')
    return { bars: page.bars.map((b) => ({ ...b, beats: 3 })) }
  })
  assert.equal(result, old)
  assert.equal(result.pages[0].bars[0].beats, 4)
  assert.equal(result.rhythmVersion, undefined)
})

test('样谱更新同步音高、拍位和时值，保留手动校音、补音及笔记', () => {
  const old = sheet()
  const note = { m: 83, x: 120, y: 35, t: 1.625, d: 0.375 }
  const edited = { ...note, x: 130, m: 82, changed: true }
  const added = { ...note, m: 45, added: true }
  old.pages[0].local = undefined
  old.pages[0].bars[0].notes = [note, edited, added]
  const preset = structuredClone(old.pages)
  preset[0].bars[0].notes = [note, edited].map((n) => ({ ...n, m: 85, t: 1.5, d: 0.25 }))
  const result = upgradeGuide(old, preset)
  assert.equal(result.rhythmVersion, guideVersion)
  assert.deepEqual(result.pages[0].bars[0].notes, [{ ...note, m: 85, t: 1.5, d: 0.25 }, edited, added])
  assert.equal(result.pages[0].ink, old.pages[0].ink)
  assert.equal(note.t, 1.625)
})

test('旧谱补识别反复后仍定位到原来选中的印刷小节', async () => {
  const old = sheet()
  const next = await upgradeRhythm(old, async (page, _, i) => ({
    bars: page.bars.map((bar, j) => ({ ...bar, repeat: i === 0 ? (j === 0 ? 'LEFT' : 'RIGHT') : undefined })),
  }))
  assert.equal(next.beat, 18)
  assert.equal(next.page, 1)
})

test('旧内置谱补齐反复记号，并保留后续小节的阅读位置', () => {
  const old = sheet()
  const preset = structuredClone(old.pages)
  preset[0].bars[0].repeat = 'LEFT'
  preset[0].bars[1].repeat = 'RIGHT'
  const result = upgradeGuide(old, preset)
  assert.deepEqual(
    result.pages[0].bars.map((b) => b.repeat),
    ['LEFT', 'RIGHT'],
  )
  assert.equal(result.beat, 18)
  assert.equal(upgradeGuide(result, preset).beat, 18)
  assert.equal(result.pages[0].ink, old.pages[0].ink)
})

test('只重试旧谱中缺少小节的页，保留后续页的拍位和修改，空页不重复扫描', async () => {
  const old = sheet()
  const saved = old.pages[1]
  const bars = old.pages[0].bars
  old.pages[0].bars = []
  old.beat = 2
  const { recoverEmpty } = await import('../src/rhythmUpgrade.ts')
  const fixed = await recoverEmpty(old, async () => bars)
  assert.equal(fixed.beat, 10)
  assert.equal(fixed.pages[1], saved)
  const blank = await recoverEmpty(old, async () => [])
  assert.equal(
    await recoverEmpty(blank, async () => {
      throw Error()
    }),
    blank,
  )
})

test('旧版已重试的空页在引擎升级后可恢复，后页继承新拍号', async () => {
  const old = sheet()
  const bars = old.pages[0].bars.map((b) => ({ ...b, beats: 3 }))
  Object.assign(old.pages[0], { bars: [], scanChecked: true })
  old.beat = 2
  const { recoverEmpty } = await import('../src/rhythmUpgrade.ts')
  const fixed = await recoverEmpty(
    old,
    async () => bars,
    async (page, beats) => ({ bars: page.bars.map((b) => ({ ...b, beats })) }),
  )
  assert.equal(fixed.pages[1].bars[0].beats, 3)
  assert.equal(fixed.beat, 7.5)
  assert.equal(fixed.pages[1].ink, old.pages[1].ink)
})

test('重扫旧谱保留手动编辑的小节，同页其他小节仍补回漏音', async () => {
  const old = sheet()
  old.rhythmVersion = 11
  const note = { x: 30, y: 25, m: 60, t: 0, d: 1 }
  old.pages[0].bars[0].notes = [{ ...note, changed: true }]
  const result = await upgradeRhythm(old, async (p) => ({
    bars: p.bars.map((b) => ({ ...b, notes: [note] })),
  }))
  assert.equal(result.pages[0].bars[0], old.pages[0].bars[0])
  assert.deepEqual(result.pages[0].bars[1].notes, [note])
})
