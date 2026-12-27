import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { VerovioToolkit } from 'verovio/esm'
import factory from 'verovio/wasm'
import { musicTiming } from '../src/xml.ts'
import { timeline } from '../src/model.ts'

const tool = new VerovioToolkit(await factory())
after(() => tool.destroy())

function load(measures: string[], stops: string[] = []) {
  const attributes = `<attributes><divisions>16</divisions><time><beats>1</beats>
    <beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
  const bars = measures.map(
    (content, index) =>
      `<measure id="b${index}" number="${index + 1}">${index ? '' : attributes}${content}</measure>`,
  )
  assert.ok(
    tool.loadData(`<score-partwise version="4.0"><part-list><score-part id="P">
    <part-name>Piano</part-name></score-part></part-list><part id="P">${bars.join('')}</part></score-partwise>`),
  )
  return musicTiming(tool, new Set(stops), true)
}

const left = '<barline location="left"><repeat direction="forward"/></barline>'
const right = '<barline location="right"><repeat direction="backward"/></barline>'
function chord(i: number, tie: string) {
  return `<note id="c${i}"><pitch><step>C</step><octave>4</octave></pitch>
      <duration>16</duration><tie type="${tie}"/><type>quarter</type></note>
    <note id="e${i}"><chord/><pitch><step>E</step><octave>4</octave></pitch>
      <duration>16</duration><type>quarter</type></note>`
}

test('MusicXML 两遍反复时和弦中的续音保持，另一音仍重新起奏', () => {
  const timing = load([left + chord(0, 'start'), chord(1, 'stop') + right], ['c1'])
  const bars = [0, 1].map((i) => ({
    ...timing.measure('b' + i),
    row: 0,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    notes: ['c', 'e'].map((pitch) => ({ ...timing.note(pitch + i)!, x: 1, y: 1 })),
  }))
  const { total, attacks } = timeline([{ bars }])
  assert.equal(total, 4)
  assert.deepEqual(
    attacks.map((a) => a.notes.map((n) => [n.m, n.d])),
    [
      [
        [60, 2],
        [64, 1],
      ],
      [[64, 1]],
      [
        [60, 2],
        [64, 1],
      ],
      [[64, 1]],
    ],
  )
})

test('MusicXML 单小节反复保留六十四分音符，含 on 前缀的音符 ID 互不干扰', () => {
  const short = (id: string) => `<note id="${id}"><pitch><step>F</step><alter>1</alter>
    <octave>4</octave></pitch><duration>1</duration><type>64th</type></note>`
  const timing = load([left + short('x') + short('onx') + right])
  assert.deepEqual(timing.measure('b0'), { beats: 1 / 8, repeat: 'BOTH' })
  assert.deepEqual(timing.note('x'), { m: 66, t: 0, d: 1 / 16, tie: false })
  assert.deepEqual(timing.note('onx'), { m: 66, t: 1 / 16, d: 1 / 16, tie: false })
})
