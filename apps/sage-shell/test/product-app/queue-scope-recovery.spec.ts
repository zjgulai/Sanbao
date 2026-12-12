/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  consumeQueueScopeRecoveryBag,
  writeQueueScopeRecoveryBag,
} from '../../src/product/app/desktop/session/session-window-bag.js'

/**
 * T-W6-02: a queued task's frozen knowledge-scope summary survives a reload.
 *
 * The bag rides the same local `window.name` channel as the draft recovery (zero localStorage).
 * It is bounded in both entries and value length; a malformed or absent bag restores nothing.
 */

beforeEach(() => { window.name = '' })
afterEach(() => { window.name = '' })

describe('T-W6-02 — queue knowledge-scope recovery', () => {
  it('round-trips the per-item summaries and restores them after a simulated reload', () => {
    writeQueueScopeRecoveryBag({ 'queue-1': '默认库 · 2 个', 'queue-2': '不使用知识库' })
    expect(consumeQueueScopeRecoveryBag()).toEqual({
      'queue-1': '默认库 · 2 个',
      'queue-2': '不使用知识库',
    })
    // The bag is not consumed by reading: the queue keeps its facts across a refresh.
    expect(consumeQueueScopeRecoveryBag()).toEqual({
      'queue-1': '默认库 · 2 个',
      'queue-2': '不使用知识库',
    })
  })

  it('bounds the bag to 32 entries and 400 characters per value', () => {
    const scopes: Record<string, string> = { 'q-long': 'x'.repeat(900) }
    for (let index = 0; index < 40; index += 1) scopes[`q-${String(index)}`] = `范围 ${String(index)}`
    writeQueueScopeRecoveryBag(scopes)
    const restored = consumeQueueScopeRecoveryBag()
    expect(Object.keys(restored)).toHaveLength(32)
    expect(restored['q-long']?.length).toBe(400)
    expect(restored['q-39']).toBeUndefined()
  })

  it('ignores malformed entries, and an empty write clears the bag', () => {
    writeQueueScopeRecoveryBag({ '': 'x', 'q-1': '', 'q-2': 'ok' })
    expect(consumeQueueScopeRecoveryBag()).toEqual({ 'q-2': 'ok' })
    writeQueueScopeRecoveryBag({})
    expect(consumeQueueScopeRecoveryBag()).toEqual({})
  })
})
