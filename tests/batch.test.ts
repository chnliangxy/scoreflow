import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runBatch, fillMissing, missingPages, type Result } from '../src/batch.ts'
import type { Sheet, Page, Bar } from '../src/model.ts'

const page = (bars: Bar[] = []): Page => ({ image: new Blob(), w: 800, h: 900, ink: [], bars })
const sheet = (pages: Page[]) => ({ id: '1', title: 'test', pages, format: 'PDF' }) as Sheet
const noop = () => {}

test('batch skips corrupt files and failed writes, saves subsequent sheets in order', async () => {
  const results: Result[] = []
  const events: string[] = []
  await runBatch(
    ['bad', 'full', 'next'].map((n) => new File([], n)),
    async (job) => {
      const name = (job as File).name
      events.push(name)
      if (name === 'bad') throw Object.assign(Error(), { name: 'InvalidPDFException' })
      return sheet([page()])
    },
    async () => {
      events.push('save')
      if (events.length === 3) throw new DOMException('quota', 'QuotaExceededError')
    },
    noop,
    (r) => results.push(r),
    new AbortController().signal,
  )
  assert.deepEqual(events, ['bad', 'full', 'save', 'next', 'save'])
  assert.match(results[0].detail, /PDF/)
  assert.match(results[1].detail, /空间不足/)
  assert.deepEqual(
    results.map((r) => [r.failed, r.missing]),
    [
      [true, 0],
      [true, 0],
      [false, 1],
    ],
  )
})

test('stop finishes the current score and saves it once', async () => {
  const controller = new AbortController()
  const results: Result[] = []
  let writes = 0
  await runBatch(
    [new File([], 'a'), new File([], 'b')],
    async () => {
      controller.abort()
      return sheet([page()])
    },
    async () => {
      writes++
    },
    noop,
    (r) => results.push(r),
    controller.signal,
  )
  assert.equal(writes, 1)
  assert.deepEqual(
    results.map((r) => r.name),
    ['a'],
  )
})

test('retry preserves edits, carries meter across newly recognized pages and leaves originals unchanged', async () => {
  const s = sheet([page([{ beats: 3, notes: [{ changed: true }] } as Bar]), page(), page()])
  const meters: number[] = []
  const next = await fillMissing(
    s,
    async (_, beats) => {
      meters.push(beats)
      return meters.length === 1 ? [{ beats: 2 } as Bar] : []
    },
    noop,
  )
  assert.deepEqual(meters, [3, 2])
  assert.equal(next.pages[0], s.pages[0])
  assert.equal(next.pages[1].ink, s.pages[1].ink)
  assert.equal(missingPages(s), 2)
  assert.equal(missingPages(next), 1)
  assert.equal(missingPages({ ...s, format: 'MusicXML' }), 0)
  assert.equal(await fillMissing(next, async () => [], noop), next)
})
