import test from 'node:test'
import assert from 'node:assert/strict'
import { stripLayout, stripOffset, stripSelection } from '../src/stripLayout.ts'
import type { Page } from '../src/model.ts'

function page(scale = 1): Page {
  const frame = { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }
  return {
    image: new Blob(),
    ink: [],
    w: 1000 * scale,
    h: 800 * scale,
    layout: { frame, music: frame, gaps: [{ y: 0.45, h: 0.06 }] },
    bars: [0, 1].flatMap((row) =>
      [100, 500].map((x) => ({
        x: x * scale,
        y: (120 + 320 * row) * scale,
        w: 400 * scale,
        h: 200 * scale,
        beats: 4,
        notes: [],
        row,
      })),
    ),
  }
}
test('横屏接续所有谱行，跨页缩放一致，横向两端都能居中', () => {
  const pages = [page(), page(2)]
  const layout = stripLayout(pages, 844, 337)
  assert.equal(layout.rows.length, 4)
  assert.equal(layout.measures.length, 8)
  assert.equal(layout.rows[0].width, layout.rows[3].width)
  assert.equal(layout.rows[0].fit.bands[0].source + layout.rows[0].fit.height, 384)
  assert.equal(layout.rows[1].fit.fromY(0), 384)
  for (const [i, r] of layout.rows.entries()) {
    assert.ok(r.top >= 0 && r.top + r.height <= 337)
    if (i) assert.ok(r.left >= layout.rows[i - 1].left + layout.rows[i - 1].width)
    assert.equal(r.fit.fromY(r.fit.y(r.bars[0].y)), r.bars[0].y)
  }
  for (const m of layout.measures) {
    const x = stripOffset(m, 844)
    assert.ok(x >= 0 && x <= layout.length - 844)
    assert.equal(x + 422, m.center)
    assert.equal(stripSelection(layout.measures, m.center, 844).bar, m.bar)
  }
})
test('旋转后沿用原谱上的小节对象，宽小节的演奏位置保持可见', () => {
  const p = page()
  const b = p.bars[0]
  b.w = 760
  b.notes = [150, 500, 815].map((x, t) => ({ x, y: 150, m: 70, t, d: 1 }))
  p.bars[1].x = 860
  p.bars[1].w = 80
  const portrait = stripLayout([p], 360, 740)
  const m = portrait.lookup.get(b)!
  assert.ok(m.width > 360)
  for (const n of b.notes) {
    const x = m.center + (n.x - b.x - b.w / 2) * m.scale
    assert.ok(Math.abs(x - stripOffset(m, 360, n.x) - 180) <= 109)
    assert.equal(stripSelection(portrait.measures, x, 360).note, n)
  }
  const landscape = stripLayout([p], 740, 300)
  assert.equal(landscape.lookup.get(b)?.bar, b)
  assert.equal(stripOffset(landscape.lookup.get(b)!, 740), landscape.measures[0].center - 370)
})
test('没有净谱数据也能拼接单行，含首尾留白', () => {
  const p = page()
  p.layout = null
  p.bars = p.bars.slice(0, 2)
  const layout = stripLayout([p], 667, 300)
  assert.equal(layout.rows.length, 1)
  assert.ok(layout.rows[0].fit.left <= p.bars[0].x)
  assert.ok(layout.rows[0].fit.fromY(0) < p.bars[0].y)
})

test('听音时每个音符落在左半屏，含跨行、跨页和首尾音', () => {
  const pages = [page(), page(2)]
  for (const [width, height] of [
    [844, 337],
    [360, 740],
  ]) {
    const layout = stripLayout(pages, width, height)
    for (const row of layout.rows) {
      for (const bar of row.bars) {
        const m = layout.lookup.get(bar)!
        for (const fraction of [0.01, 0.32, 0.65, 0.99]) {
          const x = bar.x + bar.w * fraction
          const offset = stripOffset(m, width, x, true)
          const screen = row.left + ((x - row.fit.left) * row.width) / row.fit.width - offset
          assert.ok(screen >= width * 0.025 - 1e-6 && screen <= width * 0.525 + 1e-6)
          assert.ok(offset >= 0 && offset <= layout.length - width)
        }
      }
    }
  }
})
test('在短小节内手动滑动后听音从最近的有效音继续，普通浏览仍按小节定位', () => {
  const p = page()
  const bar = p.bars[0]
  bar.notes = [120, 300, 380].map((x, t) => ({ x, y: 170, t, d: 1, m: 72, mute: t === 1 }))
  const layout = stripLayout([p], 844, 337)
  const { center } = layout.measures[0]
  assert.equal(stripSelection(layout.measures, center, 844, true).note, bar.notes[2])
  assert.equal(stripSelection(layout.measures, center, 844).note, undefined)
})
test('听音时普通小节整节不动，超宽小节分段预读，定位不依赖之前的弹奏顺序', () => {
  const p = page()
  const bar = p.bars[0]
  bar.notes = Array.from({ length: 16 }, (_, i) => ({ x: 120 + 24 * i, y: 140, t: i / 4, d: 0.25, m: 65 }))
  for (const width of [360, 844, 1100]) {
    const layout = stripLayout([p], width, 337)
    const m = layout.lookup.get(bar)!
    const offsets = bar.notes.map((n) => stripOffset(m, width, n.x, true))
    const unique = new Set(offsets)
    assert.equal(unique.size, width === 360 ? 2 : 1)
    assert.deepEqual(
      [...offsets].sort((a, b) => a - b),
      offsets,
    )
    assert.equal(stripOffset(m, width, undefined, true), offsets[0])
    for (const [i, n] of bar.notes.entries()) {
      const x = m.center + (n.x - bar.x - bar.w / 2) * m.scale - offsets[i]
      assert.ok(x >= width * 0.025 - 1e-6 && x <= width * 0.525 + 1e-6)
    }
  }
})
test('刚好占半屏的乐句不拆开，最后一音仍有接近半屏预读', () => {
  const m = stripLayout([page()], 844, 337).measures[0]
  m.bar.notes = [100, 125, 200, 375, 500].map((x, i) => ({ x, y: 150, t: i / 2, d: 0.5, m: 70 }))
  const width = m.width * 2
  const offsets = m.bar.notes.map((n) => stripOffset(m, width, n.x, true))
  assert.equal(new Set(offsets).size, 1)
  assert.ok(m.center + m.width / 2 - offsets[0] <= width * 0.525 + 1e-6)
})
test('单行微调在横竖屏保持小节与点击坐标一致，上下边缘可滚动到达', () => {
  for (const [w, h] of [
    [320, 500],
    [844, 250],
    [1024, 620],
  ]) {
    const p = page()
    const base = stripLayout([p], w, h)
    for (const zoom of [0.6, 0.95, 1.05, 1.5]) {
      const layout = stripLayout([p], w, h, zoom)
      assert.ok(Math.abs(layout.rows[0].width / base.rows[0].width - zoom) < 1e-6)
      for (const row of layout.rows) {
        assert.ok(row.top >= -1e-6 && row.top + row.height <= h + 2 * layout.extra + 1e-6)
        for (const bar of row.bars) {
          const m = layout.lookup.get(bar)!
          assert.equal(stripSelection(layout.measures, m.center, w).bar, bar)
        }
      }
    }
  }
})
