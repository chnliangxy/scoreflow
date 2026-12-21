import test from 'node:test'
import assert from 'node:assert/strict'
import { detectLayout, needsLayout } from '../src/margins.ts'
import { fitBook, fitPage } from '../src/pageFit.ts'
import { previewAnchor } from '../src/pageTurn.ts'
import type { Page, Attack } from '../src/model.ts'

const pages = Array.from(
  { length: 4 },
  () => ({ bars: [0, 1].flatMap((row) => [100, 500].map((x) => ({ row, x, w: 400 }))) }) as Page,
)
function hit(page: number, row: number, x: number) {
  return { entry: { page, bar: pages[page].bars[row * 2 + Number(x >= 500)] }, notes: [{ x }] } as Attack
}
test('半页以谱行宽度为准，跨页保持到下一行四分之一', () => {
  assert.equal(previewAnchor(null, pages, hit(0, 1, 699), 1, 1), null)
  assert.equal(previewAnchor(null, pages, hit(0, 1, 700), 1, 1), 0)
  assert.equal(previewAnchor(0, pages, hit(1, 0, 299), 1, 2), 0)
  assert.equal(previewAnchor(0, pages, hit(1, 0, 300), 1, 2), null)
  assert.equal(previewAnchor(0, pages, undefined, 1, 1), null)
})
test('反复、末页和双页模式', () => {
  assert.equal(previewAnchor(null, pages, hit(2, 1, 800), 1, 0), null)
  assert.equal(previewAnchor(null, pages, hit(3, 1, 800), 1, 4), null)
  assert.equal(previewAnchor(null, pages, hit(0, 1, 800), 2, 1), null)
  assert.equal(previewAnchor(null, pages, hit(1, 1, 800), 2, 2), 0)
  assert.equal(previewAnchor(0, pages, hit(2, 0, 200), 2, 3), 0)
})
test('净谱保留标题、五线谱及邻近标记，排除页眉、旁注和页脚', () => {
  const w = 1000,
    h = 1400,
    pixels = new Uint8ClampedArray(w * h * 4).fill(255)
  function box(x: number, y: number, width: number, height: number) {
    for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) pixels[4 * (j * w + i) + 1] = 0
  }
  box(10, 10, 130, 12)
  box(380, 90, 240, 20)
  box(870, 90, 115, 16)
  box(10, 1370, 170, 10)
  assert.equal(detectLayout(pixels, w, h, true), null)
  for (const y of [250, 1200]) for (let i = 0; i < 5; i++) box(90, y + i * 10, 820, 2)
  box(130, 219, 50, 12)
  box(61, 248, 8, 40)
  box(100, 770, 5, 4)
  const layout = detectLayout(pixels, w, h, true)!
  const { music, title } = layout
  assert.ok(
    title && title.x < 0.38 && title.x + title.w >= 0.62 && title.x + title.w < 0.87 && title.y * h > 22,
  )
  assert.ok(
    music.y * h > 110 &&
      music.y * h < 219 &&
      (music.y + music.h) * h > 1242 &&
      (music.y + music.h) * h < 1370,
  )
  assert.equal(detectLayout(pixels, w, h, false)?.title, undefined)
  const fit = fitPage({ w, h, layout } as Page, 820, 1040)
  assert.equal(fit.left, 61 - 8)
  assert.equal(fit.left + fit.width, 910 + 8)
  assert.ok(fit.y(90) > 0 && fit.y(1241) < fit.pageNumberY! - 14)
  assert.ok(fit.bands.length >= 3)
  for (const y of [90, 219, 248, 250, 291, 770, 773, 1200, 1241])
    assert.ok(fit.bands.some((b) => y >= b.source && y < b.source + b.height))
  assert.equal(needsLayout(layout), false)
  assert.equal(needsLayout({ music, title }), true)
  assert.equal(needsLayout(undefined), true)
  assert.equal(needsLayout(null), false)
})

test('铺宽时仅收紧行间留白，笔迹和点选在不同高度下双向映射', () => {
  const frame = { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }
  const layout = {
    music: frame,
    frame,
    gaps: [
      { y: 0.25, h: 0.1 },
      { y: 0.7, h: 0.05 },
    ],
  }
  const page = { w: 1000, h: 1500, layout } as Page
  const tall = fitPage(page, 900, 1300)
  const normal = fitPage(page, 900, 1100)
  const short = fitPage(page, 900, 600)
  assert.deepEqual(tall.bands, [{ source: 150, top: 0, height: 1200 }])
  assert.equal(normal.height, 1100)
  assert.ok(short.height > 600 && short.height < normal.height)
  for (const fit of [tall, normal, short]) {
    assert.equal(fit.width, 900)
    assert.equal(fit.left, 50)
    assert.equal(fit.y(150), 0)
    assert.equal(fit.y(700) - fit.y(600), 100)
    assert.ok(fit.y(525) > fit.y(375))
    for (let y = 0; y < 1500; y++) assert.ok(Math.abs(fit.fromY(fit.y(y)) - y) < 1e-8)
    for (const b of fit.bands) {
      assert.ok(Math.abs(fit.y(b.source) - b.top) < 1e-8)
      assert.ok(Math.abs(fit.y(b.source + b.height) - b.top - b.height) < 1e-8)
    }
  }
})

test('无法判断谱行时完整显示页面，保留原始坐标', () => {
  const frame = { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }
  const page = { w: 1000, h: 1500, layout: { music: frame, frame } } as Page
  for (const fit of [fitPage({ ...page, layout: null }, 600, 700)]) {
    assert.deepEqual(fit.bands, [{ source: 0, top: 0, height: 1500 }])
    assert.equal(fit.width, 1000)
    assert.equal(fit.left, 0)
    assert.equal(fit.height, 1500)
    assert.equal(fit.pageNumberY, undefined)
    assert.equal(fit.y(710), 710)
    assert.equal(fit.fromY(865), 865)
  }
})

test('横屏双页按全曲统一高度比例适配，保留宽度，特别高的谱页可滚动', () => {
  const frame = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }
  const pages = [1350, 1400, 2100].map((h) => ({ w: 1000, h, layout: { music: frame, frame } }) as Page)
  const portrait = fitBook(pages, 800, 1165)
  const twoUp = fitBook(pages, 640, 685)
  for (const fit of portrait) assert.equal(fit.displayHeight, (800 * fit.height) / fit.width)
  assert.ok(Math.abs(twoUp[1].displayHeight - 685) < 0.001)
  assert.ok(twoUp[2].displayHeight > 685)
  for (const fit of twoUp) {
    assert.equal(fit.width, 900)
    assert.ok(Math.abs(fit.displayHeight / fit.height - twoUp[1].displayHeight / twoUp[1].height) < 1e-6)
  }
  assert.equal(fitBook([{ ...pages[1], layout: null }], 640, 685)[0].displayHeight, 896)
})
