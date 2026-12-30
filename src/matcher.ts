import type { Attack } from './model.ts'

type Played = { notes: number[]; time: number; matched?: number }
type Path = {
  streak: number
  score: number
  exact: number
  first: number
  last: number
  pitches: Set<number>
}

// Count independent onsets, not individual keys of a chord or silent frames.
const forwardWindow = 5
const missesBeforeJump = 3

const empty: Path = { streak: 0, score: 0, exact: 0, first: -1, last: -1, pitches: new Set() }

// Align short phrases locally. A row is an onset (possibly several keys),
// a column is a position in the unfolded score. Gaps represent extra or missed notes.
export class ScoreMatcher {
  private recent: Played[] = []
  private cursor = 0
  private lastMatch = -Infinity
  private intervals: number[] = []
  private misses = 0
  private next = 0
  private attacks: Attack[]
  private bars = new Map<number, number[]>()
  private repeats: { turn: number; end: number }[] = []
  private heard?: (notes: number[]) => void
  private midi: boolean
  constructor(attacks: Attack[], beat: number, heard?: (notes: number[]) => void, midi = false) {
    this.midi = midi
    this.heard = heard
    this.attacks = attacks
    attacks.forEach((a, i) => {
      const n = a.entry.segment ?? a.entry.number
      // The same printed bars have two different attack ranges. A local
      // search must not confuse the two passes or bypass the return.
      const previous = attacks[i - 1]?.entry
      if (previous && previous !== a.entry && n <= (previous.segment ?? previous.number)) {
        const end = attacks.findIndex(
          (item, j) =>
            j > i && (item.entry.segment ?? item.entry.number) > (previous.segment ?? previous.number),
        )
        this.repeats.push({ turn: i, end: end < 0 ? attacks.length : end })
      }
      if (!this.bars.has(n)) this.bars.set(n, [])
      this.bars.get(n)!.push(i)
    })
    this.seek(beat)
  }
  seek(beat: number) {
    this.recent = []
    this.lastMatch = -Infinity
    this.intervals = []
    this.misses = 0
    this.next = this.attacks.findIndex((a) => a.at >= beat - 1e-5)
    if (this.next < 0) this.next = this.attacks.length
    this.cursor = Math.min(this.next, this.attacks.length - 1)
  }
  get upcoming() {
    return this.attacks[this.next]?.notes ?? []
  }
  expected(midi: number) {
    for (let i = this.next; i < Math.min(this.next + forwardWindow + 1, this.attacks.length); i++) {
      if (this.attacks[i].notes.some((n) => n.m === midi)) return true
    }
    return false
  }
  push(notes: number[], time: number) {
    if (!notes.length || !this.attacks.length) return
    if (time - (this.recent[this.recent.length - 1]?.time ?? time) > 2.5) {
      this.recent = []
      this.intervals = []
      this.misses = 0
    }
    const last = this.recent[this.recent.length - 1]
    const next = this.attacks[this.next]
    // An independently detected key of a chord can arrive after the usual
    // onset window. Merge it only if it was missing from that chord.
    const lateChordKey =
      last?.matched !== undefined &&
      time - last.time < 0.135 &&
      (!next ||
        next.at - this.attacks[this.cursor].at > 0.125 ||
        !next.notes.some((n) => notes.includes(n.m))) &&
      notes.every((m) => !last.notes.includes(m) && this.attacks[this.cursor].notes.some((n) => n.m === m))
    // A new MIDI attack is explicit, including a rapid repeated key.
    const midiChord =
      this.midi &&
      last?.matched !== undefined &&
      time - last.time < 0.035 &&
      notes.every((m) => !last.notes.includes(m) && this.attacks[last.matched!].notes.some((n) => n.m === m))
    if (
      last &&
      (this.midi
        ? midiChord || (lateChordKey && !next?.notes.some((n) => notes.includes(n.m)))
        : time - last.time < 0.075 || lateChordKey)
    ) {
      last.notes = Array.from(new Set([...last.notes, ...notes]))
      if (last.matched !== undefined) return
      notes = last.notes
      time = last.time
      this.recent.pop()
      this.misses = Math.max(0, this.misses - 1)
    }
    this.heard?.(notes.slice(0, 4))
    const prev = this.recent[this.recent.length - 1]
    // A quick turn can repeat the just-confirmed principal note (B–C♯–B).
    // The upper/lower neighbor and return do not form a new phrase. Never
    // discard a written repetition or a chord containing the next key.
    const anchor = this.recent[this.recent.length - 2]
    if (
      anchor?.matched !== undefined &&
      prev &&
      prev.matched === undefined &&
      time - anchor.time <= 0.32 &&
      !next?.notes.some((n) => notes.includes(n.m)) &&
      this.attacks[anchor.matched].notes.some(
        ({ m }) => notes.includes(m) && prev.notes.some((key) => Math.abs(key - m) <= 2 && key !== m),
      )
    ) {
      this.recent.pop()
      // Time the next beat from the resolution, not the first grace key.
      anchor.time = time
      this.lastMatch = time
      this.misses = 0
      return
    }
    const event: Played = { notes, time }
    this.recent.push(event)
    this.recent = this.recent.filter((e) => time - e.time <= 5).slice(-8)
    const entry = this.attacks[this.cursor].entry
    const bar = entry.segment ?? entry.number
    const indices: number[] = []
    // Once we have followed the performer, widen the search on a stall.
    // No clock-only advance: even a predicted position needs a new onset.
    const lost = this.misses >= missesBeforeJump && this.recent.length > missesBeforeJump
    const wide = lost && Number.isFinite(this.lastMatch)
    const ahead = wide ? Math.min(10, 3 + this.misses) : 2
    const tempos = [...this.intervals].sort((a, b) => a - b)
    const period = tempos[Math.floor(tempos.length / 2)] ?? 0
    const elapsed = time - this.lastMatch
    // One or two grace notes can precede a missed main beat. A short burst
    // followed by a gap still permits a rhythmically precise local match.
    const ornament =
      prev &&
      time - prev.time > 0.15 &&
      ((this.misses === 2 && anchor && prev.time - anchor.time < 0.18) ||
        (this.misses === 1 &&
          (prev.time - this.lastMatch < 0.18 ||
            next?.notes.some((n) => prev.notes.some((m) => Math.abs(m - n.m) <= 2)))))
    // A written hold can outlast the recent phrase. Prefer the first
    // attacks after that rest, even if the preceding notes were missed.
    let afterRest = -1
    if (Number.isFinite(elapsed) && elapsed > 2.5) {
      for (let i = this.next; i < Math.min(this.next + forwardWindow + 1, this.attacks.length); i++) {
        if (this.attacks[i].at - this.attacks[i - 1].at >= 2) {
          afterRest = i
          break
        }
      }
    }
    const limit =
      afterRest < 0 ? this.next + forwardWindow : Math.max(this.next + forwardWindow, afterRest + 2)
    let low = 0,
      high = this.attacks.length
    for (const { turn, end } of this.repeats) {
      if (this.next < turn) {
        // Allow missed pickups, but only into the start of the second pass.
        high = Math.min(high, limit >= turn ? Math.min(turn + forwardWindow, end) : turn)
        break
      }
      low = turn
      if ((this.next === turn && !lost) || limit < end) high = Math.min(high, end)
    }
    // Keep enough past columns for anchored phrase evidence. Other passages
    // cannot compete with a plausible continuation until several notes disagree.
    if (lost) {
      for (let n = bar - 2; n <= bar + ahead; n++)
        for (const i of this.bars.get(n) ?? []) if (i >= low && i < high) indices.push(i)
    }
    // Follow unfolded order even across a long written return.
    for (let i = Math.max(low, this.next - 8); i <= Math.min(limit, high - 1); i++)
      if (!indices.includes(i)) indices.push(i)
    if (lost) indices.sort((a, b) => a - b)
    const evidence = new Map<number, number>()
    let local = -1,
      localRank = -Infinity
    let best = -1,
      rank = -Infinity
    let row = new Map<number, Path>()
    for (const played of this.recent) {
      const current = new Map<number, Path>()
      for (const i of indices) {
        // A confirmed onset belongs to one occurrence of a phrase. Replaying
        // it at another occurrence would give a false head start to a jump.
        const anchored = played.matched !== undefined
        const target = this.attacks[i]
        let distance = Infinity,
          pitch = 0,
          hits = 0
        if (!anchored || played.matched === i) {
          for (const n of target.notes) {
            const delta = Math.min(...played.notes.map((m) => Math.abs(n.m - m)))
            if (delta === 0) hits++
            if (delta < distance) {
              distance = delta
              pitch = n.m
            }
          }
        }
        const before = row.get(i - 1) ?? empty
        const exact = distance === 0
        let path = empty
        if (distance <= 1) {
          // A neighboring key supplies partial evidence, never a full match.
          const weight = exact ? 1 + Math.min(0.35, (hits - 1) * 0.2) : 0.38
          const p: Path = {
            streak: exact ? before.streak + 1 : 0,
            score: before.score * 0.9 + weight,
            exact: before.exact + Number(exact),
            first: before.first < 0 ? i : before.first,
            last: i,
            pitches: new Set(before.pitches).add(pitch),
          }
          path = p
          if (played === event) {
            const phrase = p.score + 0.25 * Math.min(3, p.streak)
            evidence.set(i, phrase)
            const delta = i - this.next
            const sameBar = this.attacks[this.cursor].entry === target.entry
            const direct = delta === 0 && exact
            const nearby = delta >= 0 && i <= limit
            const outside = !nearby && (target.entry.segment ?? target.entry.number) > bar + 2
            const expectedDelay = period * (target.at - this.attacks[this.cursor].at)
            const inTime =
              expectedDelay > 0 &&
              elapsed < 2.35 &&
              Math.abs(elapsed - expectedDelay) <
                Math.max(0.085, expectedDelay * (tempos.length === 1 ? 0.18 : 0.35))
            // A strong on-time note can bridge a short gap immediately.
            const bridge =
              exact &&
              delta >= 1 &&
              delta <= forwardWindow &&
              (this.misses === 0 || ornament || Math.abs(elapsed - expectedDelay) <= 0.14) &&
              inTime &&
              elapsed > period * (this.attacks[this.next].at - this.attacks[this.cursor].at) * 1.33
            const restart = afterRest >= 0 && i >= afterRest && i <= afterRest + 2 && exact
            const supported =
              delta === 0 &&
              sameBar &&
              (!expectedDelay || elapsed < expectedDelay * 2) &&
              p.exact >= 2 &&
              p.score >= 2.05 &&
              before.last === i - 1 &&
              !this.attacks[i + 1]?.notes.some((n) => notes.includes(n.m))
            // A missing penultimate note has no later in-bar event to confirm it.
            const finishBar =
              delta === 1 &&
              sameBar &&
              exact &&
              this.attacks[i + 1]?.entry !== target.entry &&
              ((prev?.matched !== undefined && before.last === this.cursor && p.exact >= 3 && p.score >= 2) ||
                // After a turn or a late left hand, allow the final key on
                // the learned beat even when the phrase alignment was broken.
                ((ornament || this.misses === 0) &&
                  this.intervals.length >= 3 &&
                  expectedDelay > 0 &&
                  elapsed >= expectedDelay * 0.8 &&
                  elapsed < Math.min(1.9, expectedDelay * 1.35 + (ornament ? 0.3 : 0))))
            const close =
              prev?.matched === undefined &&
              delta >= 1 &&
              nearby &&
              (delta <= 2 || elapsed >= (expectedDelay > 0 ? expectedDelay * 0.5 : 0.32) || lost) &&
              exact &&
              before.last >= this.next &&
              p.exact >= 2 &&
              p.score >= 1.5
            const relocate =
              lost &&
              !nearby &&
              i !== this.next - 1 &&
              exact &&
              p.pitches.size >= 2 &&
              p.exact >= 3 &&
              p.score >= (delta < 0 ? 2.4 : 2.05) &&
              (!outside || (wide && p.streak >= 5)) &&
              before.last >= i - 3 &&
              (delta >= 0 || p.first < this.next - 1)
            if (direct || restart || bridge || supported || finishBar || close || relocate) {
              let proximity = sameBar ? 0.2 : 0
              if (delta === 0) {
                const late = expectedDelay > 0 && elapsed > expectedDelay * 1.65
                proximity = late ? 0.45 : direct ? 2.25 : 0.95
              } else if (restart) proximity = 3 - (i - afterRest) * 0.3
              else if (bridge) proximity = 1.5
              else if (close) proximity = 1.1
              const value =
                phrase +
                (inTime ? Math.max(0, 1 - Math.abs(elapsed - expectedDelay) * 4) : 0) -
                (outside ? 0.55 : 0) +
                proximity -
                Math.min(Math.abs(delta) * 0.02, 0.42) -
                (delta < 0 ? 0.5 : 0)
              if (nearby && value > localRank) {
                local = i
                localRank = value
              }
              if (value > rank) {
                rank = value
                best = i
              }
            }
          }
        }
        // Carry evidence across both an extra key and a missing score onset.
        for (const gap of [anchored ? undefined : row.get(i), current.get(i - 1)]) {
          if (gap && gap.score * 0.68 - 0.25 > path.score)
            path = { ...gap, streak: 0, score: gap.score * 0.68 - 0.25 }
        }
        current.set(i, path)
      }
      row = current
    }
    // A valid continuation always outranks a jump, even when the remote
    // phrase matches more notes. Otherwise wait for a distinguishing key.
    if (local >= 0) best = local
    else if (best >= 0) {
      const winning = evidence.get(best)!
      for (const [i, score] of evidence) {
        if (i !== best && score >= winning - 0.35) {
          best = -1
          break
        }
      }
    }
    if (best < 0) {
      this.misses++
      return
    }
    const step = this.attacks[best].at - this.attacks[this.cursor].at
    if (best === this.next && step > 0 && elapsed < 2 && this.misses === 0) {
      const secondsPerBeat = elapsed / step
      if (secondsPerBeat > 0.2 && secondsPerBeat < 2.5) {
        this.intervals.push(secondsPerBeat)
        if (this.intervals.length > 5) this.intervals.shift()
      }
    } else if (best < this.cursor || best - this.cursor > 5) this.intervals = []
    this.lastMatch = time
    this.misses = 0
    event.matched = best
    this.cursor = best
    this.next = best + 1
    return this.attacks[best]
  }
}
