import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  MAX_MEMORY_ITEMS,
  MEMORY_DEFAULT_SETTINGS,
  MEMORY_ITEMS_SCHEMA,
  MEMORY_SETTINGS_SCHEMA,
  memoryItemsPath,
  memorySettingsPath,
  mutateMemoryStore,
  readMemoryStore,
} from '../src/main/memory/memory-store.js'
import type { MemoryWriteRequest } from '../src/appservice/contracts.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-memory-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const createItem = (over: Partial<Extract<MemoryWriteRequest, { kind: 'item-create' }>> = {}): MemoryWriteRequest => ({
  kind: 'item-create',
  category: 'about-me',
  content: '主营家用小家电，主要市场为德国、美国',
  source: { kind: 'first-run', refId: '', label: '首次引导' },
  ...over,
})

describe('memory store', () => {
  it('reads an absent store as an honest empty read with product defaults', () => {
    expect(readMemoryStore(root())).toEqual({
      state: 'read',
      items: [],
      settings: MEMORY_DEFAULT_SETTINGS,
    })
  })

  it('creates an item with a MEM- id, stamps timestamps and persists it', () => {
    const dir = root()
    const outcome = mutateMemoryStore(dir, createItem())
    expect(outcome.state).toBe('saved')
    if (outcome.state !== 'saved') return
    expect(outcome.entity).toBe('item')
    expect(outcome.id).toMatch(/^MEM-[A-Z0-9]{8}$/u)
    const read = readMemoryStore(dir)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.items).toHaveLength(1)
    const item = read.items[0]
    expect(item?.memoryId).toBe(outcome.id)
    expect(item?.category).toBe('about-me')
    expect(item?.source).toEqual({ kind: 'first-run', refId: '', label: '首次引导' })
    expect(item?.status).toBe('active')
    expect(item?.createdAt).toBe(item?.updatedAt)
  })

  it('defaults the source to a manual entry when the caller omits it', () => {
    const dir = root()
    const outcome = mutateMemoryStore(dir, { kind: 'item-create', category: 'lessons', content: '表格偏好用 Excel 格式交付' })
    expect(outcome.state).toBe('saved')
    const read = readMemoryStore(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.items[0]?.source).toEqual({ kind: 'manual', refId: '', label: '手动' })
  })

  it('rejects a create with an unknown category or empty content', () => {
    expect(mutateMemoryStore(root(), createItem({ category: 'nope' as never }))).toMatchObject({ state: 'rejected', code: 'memory-field-invalid' })
    expect(mutateMemoryStore(root(), createItem({ content: '   ' }))).toMatchObject({ state: 'rejected', code: 'memory-field-invalid' })
  })

  it('updates an item content and category, keeping createdAt', () => {
    const dir = root()
    const created = mutateMemoryStore(dir, createItem())
    if (created.state !== 'saved') throw new Error('expected saved')
    const updated = mutateMemoryStore(dir, { kind: 'item-update', memoryId: created.id, content: '改为只做德国市场', category: 'recent-projects' })
    expect(updated.state).toBe('saved')
    const read = readMemoryStore(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.items[0]?.content).toBe('改为只做德国市场')
    expect(read.items[0]?.category).toBe('recent-projects')
    expect(Date.parse(read.items[0]?.updatedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(read.items[0]?.createdAt ?? ''))
  })

  it('rejects update and remove on an unknown memory id', () => {
    const dir = root()
    expect(mutateMemoryStore(dir, { kind: 'item-update', memoryId: 'MEM-00000000', content: 'x' }))
      .toMatchObject({ state: 'rejected', code: 'memory-not-found' })
    expect(mutateMemoryStore(dir, { kind: 'item-remove', memoryId: 'MEM-00000000' }))
      .toMatchObject({ state: 'rejected', code: 'memory-not-found' })
  })

  it('removes an item and a second remove is rejected', () => {
    const dir = root()
    const created = mutateMemoryStore(dir, createItem())
    if (created.state !== 'saved') throw new Error('expected saved')
    expect(mutateMemoryStore(dir, { kind: 'item-remove', memoryId: created.id }).state).toBe('saved')
    const read = readMemoryStore(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.items).toHaveLength(0)
    expect(mutateMemoryStore(dir, { kind: 'item-remove', memoryId: created.id }))
      .toMatchObject({ state: 'rejected', code: 'memory-not-found' })
  })

  it('updates settings partially and keeps the other knob', () => {
    const dir = root()
    const outcome = mutateMemoryStore(dir, { kind: 'settings-update', autoMemory: false })
    expect(outcome).toMatchObject({ state: 'saved', entity: 'settings' })
    const read = readMemoryStore(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.settings).toEqual({ autoMemory: false, distillModel: 'sage-standard', recallEnabled: true })
    mutateMemoryStore(dir, { kind: 'settings-update', distillModel: 'fast-cheap' })
    const reread = readMemoryStore(dir)
    if (reread.state !== 'read') throw new Error('expected read')
    expect(reread.settings).toEqual({ autoMemory: false, distillModel: 'fast-cheap', recallEnabled: true })
    // A05: the recall switch is its own knob and never rewrites the other two.
    mutateMemoryStore(dir, { kind: 'settings-update', recallEnabled: false })
    const recallOff = readMemoryStore(dir)
    if (recallOff.state !== 'read') throw new Error('expected read')
    expect(recallOff.settings).toEqual({ autoMemory: false, distillModel: 'fast-cheap', recallEnabled: false })
  })

  it('reads a pre-A05 settings file (no recallEnabled) with recall on by default', () => {
    const dir = root()
    mkdirSync(join(dir, 'memory'), { recursive: true })
    writeFileSync(memorySettingsPath(dir), JSON.stringify({
      schemaVersion: MEMORY_SETTINGS_SCHEMA,
      settings: { autoMemory: false, distillModel: 'fast-cheap' },
    }), 'utf8')
    const read = readMemoryStore(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.settings).toEqual({ autoMemory: false, distillModel: 'fast-cheap', recallEnabled: true })
  })

  it('answers unavailable on a malformed items file instead of an empty list', () => {
    const dir = root()
    mkdirSync(join(dir, 'memory'), { recursive: true })
    writeFileSync(memoryItemsPath(dir), '{"schemaVersion":"wrong"}', 'utf8')
    expect(readMemoryStore(dir)).toEqual({ state: 'unavailable' })
    expect(mutateMemoryStore(dir, createItem())).toEqual({ state: 'unavailable' })
  })

  it('answers unavailable on a malformed settings file', () => {
    const dir = root()
    mkdirSync(join(dir, 'memory'), { recursive: true })
    writeFileSync(memorySettingsPath(dir), JSON.stringify({ schemaVersion: MEMORY_SETTINGS_SCHEMA, settings: { autoMemory: 'yes' } }), 'utf8')
    expect(readMemoryStore(dir)).toEqual({ state: 'unavailable' })
  })

  it('rejects item-create once the store reaches MAX_MEMORY_ITEMS', () => {
    const dir = root()
    mkdirSync(join(dir, 'memory'), { recursive: true })
    const stamp = new Date().toISOString()
    const entries = Array.from({ length: MAX_MEMORY_ITEMS }, (_, i) => ({
      memoryId: `MEM-${String(i).padStart(8, '0')}`,
      category: 'about-me',
      content: `条目 ${i}`,
      source: { kind: 'manual', refId: '', label: '手动' },
      status: 'active',
      createdAt: stamp,
      updatedAt: stamp,
    }))
    writeFileSync(memoryItemsPath(dir), JSON.stringify({ schemaVersion: MEMORY_ITEMS_SCHEMA, entries }), 'utf8')
    expect(mutateMemoryStore(dir, createItem())).toMatchObject({ state: 'rejected', code: 'memory-capacity-exceeded' })
    expect(mutateMemoryStore(dir, { kind: 'item-remove', memoryId: 'MEM-00000000' }).state).toBe('saved')
    expect(mutateMemoryStore(dir, createItem()).state).toBe('saved')
  })

  it('writes both files with the declared schema versions', () => {
    const dir = root()
    mutateMemoryStore(dir, createItem())
    mutateMemoryStore(dir, { kind: 'settings-update', autoMemory: false })
    const items = JSON.parse(readFileSync(memoryItemsPath(dir), 'utf8')) as { schemaVersion: string }
    const settings = JSON.parse(readFileSync(memorySettingsPath(dir), 'utf8')) as { schemaVersion: string }
    expect(items.schemaVersion).toBe(MEMORY_ITEMS_SCHEMA)
    expect(settings.schemaVersion).toBe(MEMORY_SETTINGS_SCHEMA)
  })
})
