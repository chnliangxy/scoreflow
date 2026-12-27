import { ScoreMatcher } from './matcher.ts'
import type { Attack } from './model.ts'

type Tone = { hz: number; db: number; m: number; share: number }

// Estimate pitches without consulting the score. Suppress broadband transients
// and overtones before deciding whether a key was struck.
function fundamentals(spectrum: Float32Array, binHz: number) {
  const peaks: Tone[] = []
  let power = 0
  for (let k = 3; k < spectrum.length - 1 && k * binHz <= 4400; k++) {
    const db = spectrum[k]
    if (db < -80) continue
    power += 10 ** (db / 10)
    if (db < -75 || db < spectrum[k - 1] || db <= spectrum[k + 1]) continue
    const l = Math.max(-128, spectrum[k - 1]),
      r = Math.max(-128, spectrum[k + 1])
    const hz = (k + (0.5 * (l - r)) / (l + r - 2 * db)) * binHz
    const pitch = 69 + 12 * Math.log2(hz / 440)
    const m = Math.round(pitch)
    if (m >= 21 && m <= 108 && Math.abs(pitch - m) <= 0.43) peaks.push({ hz, db, m, share: 0 })
  }
  const totalDb = 10 * Math.log10(power)
  const tones = new Map<number, Tone>()
  for (const p of peaks) {
    // Retain quiet partials for the joint bass test only.
    p.share = p.db - totalDb
    if (p.share < -25) continue
    if ((tones.get(p.m)?.db ?? -128) < p.db) tones.set(p.m, p)
  }
  return tones
}

export class Follower {
  protected matcher: ScoreMatcher
  private reported = new Map<number, number>()
  private active = new Map<
    number,
    { since: number; last: number; db: number; valley: number; fired: boolean }
  >()

  constructor(attacks: Attack[], beat: number, heard?: (notes: number[]) => void) {
    this.matcher = new ScoreMatcher(attacks, beat, heard)
  }
  seek(beat: number) {
    this.matcher.seek(beat)
    this.reported.clear()
    for (const tone of this.active.values()) tone.fired = true
  }
  frame(spectrum: Float32Array, binHz: number, seconds: number) {
    return this.align(fundamentals(spectrum, binHz), seconds)
  }
  protected dominates(_upper: Tone, _lower: Tone) {
    return false
  }
  protected align(
    tones: Map<number, Tone>,
    seconds: number,
    accept: (p: Tone) => boolean = () => true,
    bass: number[] = [],
    suppressed?: Set<number>,
  ) {
    const max = Math.max(...Array.from(tones.values(), (t) => t.db))
    const fresh: number[] = []
    for (const [m, t] of this.active) {
      if ((tones.get(m)?.share ?? -Infinity) < -18 && (seconds - t.last >= 0.07 || !t.fired))
        this.active.delete(m)
    }
    for (const [m, { db, share }] of tones) {
      if (share < -18) continue
      const old = this.active.get(m)
      if (!old || (old.fired && seconds - old.since > 0.16 && db - old.valley >= 6)) {
        this.active.set(m, { since: seconds, last: seconds, db, valley: db, fired: false })
        continue
      }
      old.last = seconds
      if (old.fired) {
        old.valley = Math.min(old.valley, db)
        if (db > old.db && seconds - old.since < 0.18) old.valley = db
      } else if (seconds - old.since >= 0.023 && db >= max - 10 && db >= old.db - 3) {
        // A hammer transient may mask the start. Retry while the peak is still rising.
        if (accept(tones.get(m)!)) {
          old.fired = true
          old.valley = db
          fresh.push(m)
        }
      }
      old.db = Math.max(old.db, db)
    }
    const candidates = fresh
      .map((m) => tones.get(m)!)
      .filter((p) => {
        if (suppressed?.has(p.m)) return false
        if (seconds - (this.reported.get(p.m) ?? -Infinity) < 0.125) return false
        for (const base of tones.values()) {
          if (base.share < -18 || base.hz >= p.hz || base.db < p.db - 8) continue
          const multiple = Math.round(p.hz / base.hz)
          if (multiple < 2 || multiple > 8 || Math.abs(p.hz - base.hz * multiple) > p.hz * 0.022) continue
          if (
            multiple === 2 &&
            this.active.get(base.m)!.fired &&
            base.db >= p.db - 3 &&
            seconds - this.active.get(base.m)!.since < 0.15
          )
            return false
          if (this.active.get(base.m)!.since >= seconds - 0.095 || p.db < base.db - 6) {
            if (accept(base) || !this.dominates(p, base)) return false
          }
        }
        return true
      })
      .sort((a, b) => b.db - a.db)
    const notes = [...bass, ...candidates.map((p) => p.m)]
    if (!notes.length) return
    for (const m of notes) this.reported.set(m, seconds)
    return this.matcher.push(notes, seconds)
  }
}

// Keep the original timestamp for alignment, but wait for a short sample of
// the decay before treating an onset as piano input.
export class PianoFollower extends Follower {
  private queue: { tones: Map<number, Tone>; t: number; bands: Float32Array }[] = []
  private history: { t: number; bands: Float32Array }[] = []
  private lastFrame = -Infinity
  private followingUntil = -Infinity
  private bassOnsets = new Map<number, number>()
  override seek(beat: number) {
    this.bassOnsets.clear()
    this.queue = []
    this.history = []
    this.followingUntil = -Infinity
    super.seek(beat)
  }
  override frame(spectrum: Float32Array, binHz: number, seconds: number) {
    if (seconds - this.lastFrame < 0.022) return
    if (seconds - this.lastFrame > 0.1) this.queue = []
    this.lastFrame = seconds
    const bands = new Float32Array(109)
    for (let m = 21; m <= 108; m++) {
      const k = Math.round((440 * 2 ** ((m - 69) / 12)) / binHz)
      bands[m] = Math.max(-128, spectrum[k - 1] ?? -128, spectrum[k] ?? -128, spectrum[k + 1] ?? -128)
    }
    this.queue.push({ tones: fundamentals(spectrum, binHz), t: seconds, bands })
    // Use a shorter confirmation window while a phrase is in progress.
    // Drain all due frames on a change of speed, preserving consecutive attacks.
    let latest: Attack | undefined
    while (this.queue.length >= 3) {
      const first = this.queue[0]
      const following = first.t <= this.followingUntil
      if (seconds - first.t < (following ? 0.06 : 0.15)) break
      this.history = this.history.filter((f) => first.t - f.t <= 0.22)
      const bass: number[] = []
      const suppressed = new Set<number>()
      for (const { m } of this.matcher.upcoming) {
        if (m < 21 || m >= 60 || this.bassOnsets.has(m)) continue
        if (!this.bassAttack(m)) continue
        this.bassOnsets.set(m, first.t)
        bass.push(m)
      }
      for (const [m, t] of this.bassOnsets) {
        if (first.t - t >= 0.22) this.bassOnsets.delete(m)
        else {
          for (const offset of [0, 12, 19, 24]) {
            const key = m + offset
            if (first.t - t < 0.13 || !this.matcher.upcoming.some((n) => n.m === key)) suppressed.add(key)
          }
        }
      }
      const hit = this.align(first.tones, first.t, (p) => this.piano(p, following), bass, suppressed)
      if (hit) {
        latest = hit
        this.followingUntil = first.t + (this.queue.length <= 4 && seconds - first.t > 0.1 ? 0.95 : 0.38)
      }
      this.history.push({ t: first.t, bands: first.bands })
      this.queue.shift()
    }
    return latest
  }
  // A phone may capture the upper harmonics more clearly than the bass
  // fundamental. Require three coherent peaks and a fresh attack, so a
  // lone octave or a decaying pedal tone cannot move the score.
  private bassAttack(m: number) {
    const hz = 440 * 2 ** ((m - 69) / 12)
    const partials = [m, m + 12, m + 19, m + 24]
    const frames = this.queue.map(({ tones }) =>
      partials.map((key, i) => {
        const p = tones.get(key)
        return p && p.db >= -69 && Math.abs(p.hz / (hz * (i + 1)) - 1) < 0.014 ? p.db : -128
      }),
    )
    const earlier = this.history.filter((f) => this.queue[0].t - f.t >= 0.09)
    for (const start of [0, 1]) {
      const aligned = frames.filter((values) => values.slice(start, start + 3).every((db) => db > -128))
      if (aligned[0] !== frames[0] || aligned.length < Math.min(3, this.queue.length - 1)) continue
      let rising = 0
      for (let i = start; i < start + 3; i++) {
        const db = aligned.map((f) => f[i])
        const peak = Math.max(...db)
        const prior = Math.max(-100, ...earlier.map((f) => f.bands[partials[i]]))
        // Without a measured baseline, a falling envelope alone is not an onset.
        const onset = peak - db[0] >= 0.5 || (earlier.length > 0 && db[0] - prior >= 6)
        if (onset && peak >= -60 && peak - prior >= 6 && peak - Math.min(...db) >= 0.5) rising++
      }
      if (rising >= 2) return true
    }
    return false
  }
  protected override dominates(upper: Tone, lower: Tone) {
    return (
      this.queue.filter((f) => (f.tones.get(upper.m)?.db ?? -128) > (f.tones.get(lower.m)?.db ?? -128) + 1)
        .length >= 3
    )
  }
  private partial(key: number) {
    const hz = 440 * 2 ** ((key - 69) / 12)
    const cents = this.queue.flatMap((f) => {
      const p = f.tones.get(key)
      return p ? [1200 * Math.log2(p.hz / hz)] : []
    })
    return (
      cents.length >= 5 &&
      Math.max(...cents) - Math.min(...cents) < 16 &&
      cents.every((v) => Math.abs(v) <= 20)
    )
  }
  private piano(p: Tone, following: boolean) {
    const series = this.queue.map((f) => f.tones.get(p.m)).filter((v): v is Tone => !!v)
    // Compare soft onsets to the recent level in the same frequency band.
    // A tail can become prominent as the rest of a chord fades.
    const attack = Math.max(...series.map((v) => v.db))
    const prior = this.history.filter((f) => this.queue[0].t - f.t >= 0.09).map((f) => f.bands[p.m])
    const rise = prior.length < 2 ? 100 : attack - prior.reduce((a, b) => a + b, 0) / prior.length
    if (attack < -72 || (attack < -55 && rise < 14) || (attack < -59 && rise < 17)) return false
    const db = series.map((v) => v.db)
    const swing = attack - Math.min(...db)
    if (swing < 0.4) return false
    // At startup or after seeking, a tail may already be sounding in the first frame.
    if (!prior.length && attack <= p.db && this.history.every((f) => f.bands[p.m] >= attack)) return false
    // A weak bass fundamental can be confirmed by two stable partials.
    if (p.m < 65 && this.partial(p.m + 12) && this.partial(p.m + 19)) return true
    const sparse = following && this.queue.length === 3 && this.queue[2].t - this.queue[0].t > 0.1
    if (series.length < (sparse ? 2 : 3)) return false
    const hz = 440 * 2 ** ((p.m - 69) / 12)
    const cents = series.map((v) => 1200 * Math.log2(v.hz / hz))
    const center = cents.reduce((a, b) => a + b, 0) / cents.length
    const drift = Math.max(...cents) - Math.min(...cents)
    const share = Math.max(...series.filter((t) => t.db >= attack - 4).map((v) => v.share))
    const decay = attack - db[db.length - 1]
    const tail = cents.slice(1)
    const wobble = Math.max(...tail) - Math.min(...tail)
    if (
      following &&
      this.matcher.expected(p.m) &&
      Math.abs(center) < 23 &&
      drift < 32 &&
      share > -13 &&
      decay < 14 &&
      rise >= 6
    )
      return true
    if (series.length < 3) return false
    if (series.length < 5) {
      // Slow rendering can leave only 3 or 4 frames covering the same duration.
      return (
        this.queue.length <= 5 &&
        Math.abs(center) < 17 &&
        drift < 15 &&
        share > -9 &&
        swing >= 0.5 &&
        decay <= 10 &&
        rise >= 9
      )
    }
    if (attack < -55 && (Math.abs(center) > 11 || decay > 10)) return false
    if (Math.abs(center) > 20 || share < -11 || decay > 13) return false
    // A short tuning transient at the hammer strike is common. Keep the
    // sustained part close to the key and reject glides and abrupt cutoffs.
    if (Math.abs(center) < 6 && drift < 14 && decay >= 0.5 && decay <= 4) return true
    return (
      (wobble < 9 && drift < 22 && decay >= 0.5) ||
      (Math.abs(center) < 10 && swing <= 6 && drift < 30 && series.length >= 6 && p.m >= 67)
    )
  }
}
