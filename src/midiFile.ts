// Standard MIDI files use delta ticks, unlike live MIDI input. Keep the original
// performance times alongside a quantized two-staff MusicXML layout.
type EventNote = { m: number; start: number; end: number }
export type PerformanceNote = { m: number; t: number; d: number }
export function parseMidi(bytes: Uint8Array) {
  let pos = 0,
    limit = bytes.length
  const invalid = () => Error('MIDI 文件损坏或数据不完整')
  function read(n = 1) {
    if (pos + n > limit) throw invalid()
    let value = 0
    while (n--) value = value * 256 + bytes[pos++]
    return value
  }
  function variable() {
    let v = 0
    for (let i = 0; i < 4; i++) {
      const b = read()
      v = v * 128 + (b & 127)
      if (b < 128) return v
    }
    throw invalid()
  }
  if (read(4) !== 0x4d546864) throw invalid()
  const header = read(4),
    format = read(2),
    tracks = read(2),
    ppq = read(2)
  if (header < 6 || !tracks || !ppq) throw invalid()
  if (format > 1 || ppq & 0x8000) throw Error('支持按节拍计时的 MIDI 0、1 型文件')
  pos = 8 + header
  let tempoAt = Infinity,
    bpm = 120,
    numerator = 4,
    denominator = 4
  const events: EventNote[] = []
  for (let track = 0; track < tracks; track++) {
    limit = bytes.length
    if (read(4) !== 0x4d54726b) throw invalid()
    const length = read(4)
    limit = pos + length
    if (limit > bytes.length) throw invalid()
    let tick = 0,
      status = 0
    const active = new Map<number, EventNote>()
    while (pos < limit) {
      tick += variable()
      if (bytes[pos] >= 128) status = read()
      if (status === 255 || status === 240 || status === 247) {
        const type = status === 255 ? read() : -1
        const size = variable(),
          end = pos + size
        if (end > limit) throw invalid()
        if (type === 81 && size === 3 && tick < tempoAt) {
          const us = read(3)
          if (us) {
            bpm = Math.min(240, Math.max(25, Math.round(60000000 / us)))
            tempoAt = tick
          }
        }
        if (type === 88 && size >= 2 && tick === 0) {
          const num = read(),
            power = read()
          if (num >= 1 && num <= 32 && power <= 5) {
            numerator = num
            denominator = 2 ** power
          }
        }
        pos = end
        status = 0
        continue
      }
      if (status < 128 || status >= 240) throw invalid()
      const kind = status >> 4,
        channel = status & 15
      const m = read(),
        v = kind === 12 || kind === 13 ? 0 : read()
      if (m > 127 || v > 127) throw invalid()
      if (channel === 9 || !(kind === 8 || kind === 9)) continue
      const key = channel * 128 + m
      const old = active.get(key)
      if (old) {
        old.end = tick
        active.delete(key)
      }
      if (kind === 9 && v) {
        if (events.length >= 40000) throw Error('MIDI 音符过多，请拆分文件')
        const note = { m, start: tick, end: tick + ppq }
        active.set(key, note)
        events.push(note)
      }
    }
  }
  if (!events.length) throw Error('MIDI 中没有可导入的非打击乐音符')
  const beats = (numerator * 4) / denominator,
    units = 8 * beats
  const measures = new Map<number, EventNote[]>()
  let count = 0
  for (const n of events) {
    n.start /= ppq
    n.end = Math.max(n.start + 1 / 32, n.end / ppq)
    const index = Math.floor(n.start / beats)
    count = Math.max(count, Math.ceil(n.end / beats))
    if (count > 1200) throw Error('MIDI 曲谱过长，请拆分文件')
    if (!measures.has(index)) measures.set(index, [])
    measures.get(index)!.push(n)
  }
  const notes = new Map<string, PerformanceNote>()
  let xml =
    '<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'
  const types = ['32nd', '16th', 'eighth', 'quarter', 'half', 'whole']
  for (let i = 0; i < count; i++) {
    xml += '<measure number="' + (i + 1) + '">'
    if (!i)
      xml +=
        '<attributes><divisions>8</divisions><time><beats>' +
        numerator +
        '</beats><beat-type>' +
        denominator +
        '</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>'
    for (const staff of [1, 2]) {
      if (staff === 2) xml += '<backup><duration>' + units + '</duration></backup>'
      const groups = new Map<number, EventNote[]>()
      for (const n of measures.get(i) ?? []) {
        if ((n.m >= 60 ? 1 : 2) !== staff) continue
        const at = Math.min(units - 1, Math.round((n.start - i * beats) * 8))
        if (!groups.has(at)) groups.set(at, [])
        groups.get(at)!.push(n)
      }
      const starts = [...groups.keys()].sort((a, b) => a - b)
      let cursor = 0
      function emit(length: number, group: EventNote[] = []) {
        const power = Math.min(5, Math.floor(Math.log2(length)))
        const dotted = power > 0 && length >= 1.5 * 2 ** power
        const duration = (dotted ? 1.5 : 1) * 2 ** power
        for (let j = 0; j < Math.max(1, group.length); j++) {
          const n = group[j],
            id = 'perf' + notes.size
          let pitch = '<rest/>'
          if (n) {
            const pc = n.m % 12
            pitch =
              '<pitch><step>' +
              'CCDDEFFGGAAB'[pc] +
              '</step>' +
              ([1, 3, 6, 8, 10].includes(pc) ? '<alter>1</alter>' : '') +
              '<octave>' +
              (Math.floor(n.m / 12) - 1) +
              '</octave></pitch>'
            notes.set(id, { m: n.m, t: n.start - i * beats, d: n.end - n.start })
          }
          xml +=
            '<note' +
            (n ? ' id="' + id + '"' : '') +
            '>' +
            (j ? '<chord/>' : '') +
            pitch +
            '<duration>' +
            duration +
            '</duration><voice>' +
            staff +
            '</voice><type>' +
            types[power] +
            (dotted ? '</type><dot/><staff>' : '</type><staff>') +
            staff +
            '</staff></note>'
        }
        cursor += duration
      }
      for (const [j, at] of starts.entries()) {
        while (cursor < at) emit(at - cursor)
        const group = groups.get(at)!
        const duration = Math.max(1, ...group.map((n) => Math.round((n.end - n.start) * 8)))
        emit(Math.min(duration, (starts[j + 1] ?? units) - at), group)
      }
      while (cursor < units) emit(units - cursor)
    }
    xml += '</measure>'
  }
  return { xml: xml + '</part></score-partwise>', notes, bpm }
}
