import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createScoreToolkit, loadScoreEngine, supportsWasmTags } from '../src/scoreEngine.ts'
import { parseMidi } from '../src/midiFile.ts'
import { musicTiming } from '../src/xml.ts'

test('不支持异常段的 WebView 自动选择兼容排版引擎，连续导入 XML 和 MIDI', async (t) => {
  const validate = WebAssembly.validate
  t.mock.method(WebAssembly, 'validate', (bytes: Uint8Array<ArrayBuffer>) =>
    bytes.length === 19 && bytes[14] === 13 ? false : validate(bytes),
  )
  assert.equal(supportsWasmTags(), false)
  const toolkit = await createScoreToolkit()
  try {
    assert.match(toolkit.getVersion(), /^6\.0\.1/)
    assert.ok(toolkit.loadData(readFileSync('tests/scale.musicxml', 'utf8')))
    const svg = toolkit.renderToSVG(1)
    const timing = musicTiming(toolkit, new Set(), false)
    const ids = [...svg.matchAll(/<g id="([^"]+)" class="note">/g)].map((m) => m[1])
    assert.deepEqual(
      ids.map((id) => timing.note(id)?.m),
      [64, 66, 67, 69],
    )
  } finally {
    toolkit.destroy()
  }
  const midi = parseMidi(
    Uint8Array.from([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, 12, 0, 144, 60, 80, 96, 128,
      60, 0, 0, 255, 47, 0,
    ]),
  )
  const next = await createScoreToolkit()
  try {
    assert.ok(next.loadData(midi.xml))
    const svg = next.renderToSVG(1)
    for (const id of midi.notes.keys()) assert.ok(svg.includes('id="' + id + '"'))
  } finally {
    next.destroy()
  }
})

test('支持异常段时继续使用主排版引擎', async () => {
  assert.ok(supportsWasmTags())
  const create = await loadScoreEngine()
  const tool = create()
  try {
    assert.equal(
      tool.getVersion().split('-')[0],
      JSON.parse(readFileSync('node_modules/verovio/package.json', 'utf8')).version,
    )
  } finally {
    tool.destroy()
  }
})
