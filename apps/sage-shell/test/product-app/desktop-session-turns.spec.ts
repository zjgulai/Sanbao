import { describe, expect, it } from 'vitest'
import { parseDesktopTurns } from '../../src/product/app/desktop/session/session-turns.js'

describe('parseDesktopTurns (W8-A renderer parse)', () => {
  it('parses a well-formed turn stream and keeps every part kind', () => {
    const turns = parseDesktopTurns([{
      runSeq: 10, turn: 1, startedAt: 100, endedAt: 200, endKind: 'completed', endError: null,
      partsTruncated: false,
      parts: [
        { kind: 'user', requestId: 'r1', text: 'hi', files: [], seq: 9 },
        { kind: 'reasoning', turn: 1, step: 1, text: 'think', interrupted: false, seq: 11 },
        { kind: 'text', turn: 1, step: 1, text: 'answer', interrupted: false, seq: 12 },
        { kind: 'tool', callId: 'c1', name: 'read', file: 'a.md', turn: 1, step: 1,
          state: 'done', startedAt: 110, endedAt: 120, added: null, removed: null, hunks: [],
          resultType: 'text', resultText: 'body', seq: 13 },
      ],
    }])
    expect(turns).toHaveLength(1)
    expect(turns[0]!.parts.map((part) => part.kind)).toEqual(['user', 'reasoning', 'text', 'tool'])
    expect(turns[0]!.parts[3]).toMatchObject({ kind: 'tool', callId: 'c1', resultText: 'body' })
  })

  it('degrades absent and malformed input to an empty list — never a guessed ordering', () => {
    expect(parseDesktopTurns(undefined)).toEqual([])
    expect(parseDesktopTurns(null)).toEqual([])
    expect(parseDesktopTurns('nope')).toEqual([])
    expect(parseDesktopTurns([{ runSeq: 'x' }, { nope: true }])).toEqual([])
    // A malformed part drops alone; the turn and its good parts survive.
    const turns = parseDesktopTurns([{
      runSeq: 1, turn: null, startedAt: null, endedAt: null, endKind: null, endError: null,
      partsTruncated: true,
      parts: [{ kind: 'text', turn: 1, step: null, text: 'ok', interrupted: true, seq: 2 }, { kind: 'bogus', seq: 3 }],
    }])
    expect(turns).toHaveLength(1)
    expect(turns[0]!.parts).toHaveLength(1)
    expect(turns[0]!.partsTruncated).toBe(true)
    expect(turns[0]!.parts[0]).toMatchObject({ kind: 'text', interrupted: true })
  })
})
