import { memo } from 'react'
import { isBlack, nameOf } from './model'
import './pianoKeyboard.css'

type Props = { pitches: readonly number[]; selected?: number }

// A0 through C8. Anchor each accidental to the white key immediately to its left.
const naturals = Array.from({ length: 88 }, (_, i) => i + 21).filter((m) => !isBlack(m))

export const PianoKeyboard = memo(
  function PianoKeyboard({ pitches, selected }: Props) {
    const active = new Set(pitches.filter((m) => Number.isInteger(m) && m >= 21 && m <= 108))
    const names = [...active]
      .filter((m) => m !== selected)
      .map(nameOf)
      .join('、')
    const status =
      selected !== undefined
        ? '选中 ' + nameOf(selected) + (names ? '，同时弹奏 ' + names : '')
        : names
          ? '播放 ' + names
          : '暂无高亮琴键'
    const keyState = (m: number) => ({
      'data-midi': m,
      'data-active': active.has(m) || undefined,
      'data-selected': m === selected || undefined,
    })
    return (
      <div role="img" aria-label={'钢琴键盘，' + status} className="pianoKeyboard">
        {naturals.map((m) => (
          <span key={m} className="whiteKey" {...keyState(m)}>
            {m % 12 === 0 && <span className="octave">{nameOf(m)}</span>}
            {m < 108 && isBlack(m + 1) && <span className="blackKey" {...keyState(m + 1)} />}
          </span>
        ))}
      </div>
    )
  },
  // Playback advances more frequently than the set of sounding keys changes.
  (a, b) =>
    a.selected === b.selected &&
    a.pitches.length === b.pitches.length &&
    a.pitches.every((m, i) => m === b.pitches[i]),
)
