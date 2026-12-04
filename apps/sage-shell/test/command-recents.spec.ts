/** W2a (2026-11-20): the command palette's recently-chosen pages.
 *
 *  The list lives in `window.name` (session-window-bag) — per Blender's per-session recents,
 *  not a durable profile fact. These tests stub the bag directly; the ranking side is already
 *  covered by command-score.spec.ts's `recent` cases.
 */
import { afterEach, describe, expect, it } from 'vitest'

import { readCommandRecents, recordCommandPick } from '../src/product/app/desktop/composer/command-recents.js'

const globals = globalThis as { window?: { name: string } }
const BAG_PREFIX = 'sage-settings-session:'

afterEach(() => {
  delete globals.window
})

function seedBag(value: unknown): void {
  globals.window = { name: `${BAG_PREFIX}${JSON.stringify(value)}` }
}

describe('command recents', () => {
  it('reads empty when there is no window bag at all', () => {
    expect(readCommandRecents()).toEqual([])
  })

  it('reads empty when the bag value is not an id list', () => {
    seedBag({ sageCommandRecents: 'not-a-list' })
    expect(readCommandRecents()).toEqual([])
    seedBag({ sageCommandRecents: [1, 'page-搜索'] })
    expect(readCommandRecents()).toEqual([])
    seedBag({ sageCommandRecents: ['page-搜索', ''] })
    expect(readCommandRecents()).toEqual([])
  })

  it('records picks newest-last and dedupes a repeat pick', () => {
    globals.window = { name: '' }
    recordCommandPick('page-搜索')
    recordCommandPick('page-工作区')
    recordCommandPick('page-搜索')
    expect(readCommandRecents()).toEqual(['page-工作区', 'page-搜索'])
  })

  it('bounds the list at 8, dropping the oldest picks first', () => {
    globals.window = { name: '' }
    for (let i = 0; i < 12; i += 1) recordCommandPick(`page-x${String(i)}`)
    const recents = readCommandRecents()
    expect(recents).toHaveLength(8)
    expect(recents[0]).toBe('page-x4')
    expect(recents.at(-1)).toBe('page-x11')
  })

  it('refuses an empty id without touching the bag', () => {
    globals.window = { name: '' }
    recordCommandPick('')
    expect(readCommandRecents()).toEqual([])
    expect(globals.window.name).toBe('')
  })

  it('merges into an existing bag instead of clobbering sibling keys', () => {
    seedBag({ observed: { '常规:提示建议': true } })
    recordCommandPick('page-知识中心')
    const written = JSON.parse(globals.window!.name.slice(BAG_PREFIX.length)) as Record<string, unknown>
    expect(written.observed).toEqual({ '常规:提示建议': true })
    expect(written.sageCommandRecents).toEqual(['page-知识中心'])
  })
})
