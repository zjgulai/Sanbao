import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { createPendingInputs } from '../src/main/session/pending-inputs.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function fixture(onCreate?: () => void) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'sage-session-bindings-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'sessions', 'bindings.json')
  mkdirSync(join(root, 'sessions'), { mode: 0o700 })
  const calls: string[] = []
  let sequence = 0
  const now = (): string => new Date(Date.UTC(2026, 9, 23, 0, 0, sequence++)).toISOString()
  const nextId = (): string => `id-${String(++sequence)}`
  const pending = createPendingInputs({
    pendingDir: join(root, 'pending'),
    now,
    nextId,
    randomKey: () => randomBytes(32),
  })
  const channel = createSessionChannel(async (endpoint) => {
    calls.push(endpoint)
    if (endpoint === 'session/create') {
      onCreate?.()
      return { ok: true, result: { sessionId: 'session:new' } }
    }
    return { ok: true, result: { accepted: true } }
  }, {
    bindingsFile: file,
    now,
    nextId,
    pending,
    streamCall: async (endpoint) => {
      calls.push(endpoint)
      return { ok: true, result: { frames: 0 } }
    },
  })
  return { root, file, calls, pending, channel }
}

function corrupt(file: string): string {
  const bytes = '{"matter:first":"session:one","matter:second":"session:two",'
  writeFileSync(file, bytes, { mode: 0o600 })
  return bytes
}

/**
 * ADR-0392 follow-up: the read-then-create in `ensureSession` spans an `await`, so two sends for
 * the SAME matter both saw no binding, both created a session, and each sent its prompt to its own.
 * The second write won the binding; the first session's turns were stranded.
 */
describe('concurrent creation for one matter', () => {
  it('creates one session and gives both callers the same id', async () => {
    const { file, calls, channel } = await fixture()

    const [first, second] = await Promise.all([
      channel.send({ matterRef: 'matter:race', workspaceRoot: '/workspace', text: '第一条' }),
      channel.send({ matterRef: 'matter:race', workspaceRoot: '/workspace', text: '第二条' }),
    ])

    expect(first.state).toBe('accepted')
    expect(second.state).toBe('accepted')
    // Exactly one create: the second caller joined the first one's in-flight promise.
    expect(calls.filter((endpoint) => endpoint === 'session/create')).toHaveLength(1)
    // One binding, and it is the only session either prompt could have gone to.
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ 'matter:race': 'session:new' })
  })

  it('does not serialise across different matters', async () => {
    const { calls, channel } = await fixture()
    await Promise.all([
      channel.send({ matterRef: 'matter:a', workspaceRoot: '/workspace', text: '甲' }),
      channel.send({ matterRef: 'matter:b', workspaceRoot: '/workspace', text: '乙' }),
    ])
    expect(calls.filter((endpoint) => endpoint === 'session/create')).toHaveLength(2)
  })
})

describe('corrupt session bindings fail closed without replacing another matter binding', () => {
  it('reports an unavailable read rather than a fabricated no-session', async () => {
    const { file, calls, channel } = await fixture()
    const bytes = corrupt(file)

    const result = await channel.read({ matterRef: 'matter:third' })

    expect(result).toMatchObject({ state: 'unavailable', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('refuses send without creating a new session or overwriting corrupt bytes', async () => {
    const { file, calls, channel } = await fixture()
    const bytes = corrupt(file)

    const result = await channel.send({ matterRef: 'matter:third', workspaceRoot: '/workspace', text: '发起消息' })

    expect(result).toMatchObject({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('refuses resume before session creation and preserves every existing binding byte', async () => {
    const { file, calls, pending, channel } = await fixture()
    pending.pause('matter:third')
    pending.enqueue('matter:third', '待继续的消息')
    const bytes = corrupt(file)

    const result = await channel.resume({ matterRef: 'matter:third', workspaceRoot: '/workspace' })

    expect(result).toMatchObject({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(pending.isPaused('matter:third')).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('refuses a queue edit instead of claiming there is no session', async () => {
    const { file, calls, channel } = await fixture()
    const bytes = corrupt(file)

    const result = await channel.queueItem({ matterRef: 'matter:third', itemId: 'item-1', action: 'edit', text: '更新' })

    expect(result).toMatchObject({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('refuses stop rather than pausing a matter with an unknown session', async () => {
    const { file, calls, pending, channel } = await fixture()
    const bytes = corrupt(file)

    const result = await channel.stop({ matterRef: 'matter:third' })

    expect(result).toMatchObject({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(pending.isPaused('matter:third')).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('stops live follow on an unreadable binding table without fabricating a session', async () => {
    // This seam has no result channel: silence proves no bridge call or write, not a named refusal.
    const { file, calls, channel } = await fixture()
    const bytes = corrupt(file)
    const deltas: string[] = []

    await channel.followLive({ matterRef: 'matter:third', signal: new AbortController().signal, onDelta: (text) => deltas.push(text) })

    expect(deltas).toEqual([])
    expect(calls).toEqual([])
    const backups = readdirSync(join(file, '..')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(file, '..', backups[0]!), 'utf8')).toBe(bytes)
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('does not create repeated corrupt backups for unchanged bytes', async () => {
    const { root, file, channel } = await fixture()
    const bytes = corrupt(file)

    await channel.read({ matterRef: 'matter:third' })
    await channel.read({ matterRef: 'matter:third' })

    const backups = readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(root, 'sessions', backups[0]!), 'utf8')).toBe(bytes)
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('archives changed corrupt bytes separately without touching the active file', async () => {
    const { root, file, channel } = await fixture()
    const first = corrupt(file)
    await channel.read({ matterRef: 'matter:third' })
    const second = '{"matter:first":42}'
    writeFileSync(file, second, { mode: 0o600 })
    await channel.read({ matterRef: 'matter:third' })

    const backups = readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))
    expect(backups).toHaveLength(2)
    expect(backups.map((entry) => readFileSync(join(root, 'sessions', entry), 'utf8')).sort()).toEqual([first, second].sort())
    expect(readFileSync(file, 'utf8')).toBe(second)
  })

  it('refuses well-formed JSON with a malformed binding instead of dropping the other matter', async () => {
    const { file, calls, channel } = await fixture()
    const bytes = '{"matter:first":42,"matter:second":"session:two"}'
    writeFileSync(file, bytes, { mode: 0o600 })

    const result = await channel.send({ matterRef: 'matter:third', workspaceRoot: '/workspace', text: '新的消息' })

    expect(result).toMatchObject({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe(bytes)
  })

  it('reuses the original session after damaged JSON is repaired', async () => {
    const { file, calls, channel } = await fixture()
    const broken = corrupt(file)
    expect((await channel.read({ matterRef: 'matter:first' })).state).toBe('unavailable')
    expect(readFileSync(file, 'utf8')).toBe(broken)

    writeFileSync(file, JSON.stringify({ 'matter:first': 'session:one', 'matter:second': 'session:two' }), { mode: 0o600 })
    const recovered = await channel.read({ matterRef: 'matter:first' })

    expect(recovered).toMatchObject({ state: 'read', sessionId: 'session:one' })
    expect(calls).not.toContain('session/create')
  })

  it('accepts a missing bindings file as the first-run empty table', async () => {
    const { file, calls, channel } = await fixture()

    expect((await channel.read({ matterRef: 'matter:first' })).state).toBe('no-session')
    expect(existsSync(file)).toBe(false)
    expect(calls).toEqual([])
  })

  it('preserves and extends both existing matters when adding a new binding', async () => {
    const { root, file, calls, channel } = await fixture()
    writeFileSync(file, JSON.stringify({ 'matter:first': 'session:one', 'matter:second': 'session:two' }), { mode: 0o600 })

    const result = await channel.ensureSession('matter:third', '/workspace')

    expect(result).toEqual({ ok: true, sessionId: 'session:new' })
    expect(calls).toEqual(['session/create'])
    expect(readdirSync(join(root, 'sessions')).filter((entry) => entry.endsWith('.tmp'))).toEqual([])
    // The healthy table is extended only after it can be read; no matter loses its binding.
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      'matter:first': 'session:one',
      'matter:second': 'session:two',
      'matter:third': 'session:new',
    })
  })

  it('writes session bindings in the canonical JSON byte shape', async () => {
    const { root, file, channel } = await fixture()

    expect(await channel.ensureSession('matter:third', '/workspace')).toEqual({ ok: true, sessionId: 'session:new' })

    const text = readFileSync(file, 'utf8')
    expect(text.endsWith('\n')).toBe(true)
    expect(JSON.parse(text)).toEqual({ 'matter:third': 'session:new' })
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(root, 'sessions')).filter((entry) => entry.endsWith('.tmp'))).toEqual([])
  })

  it('refuses invalid UTF-8 instead of replacing another matter binding', async () => {
    const { file, calls, channel } = await fixture()
    const raw = Buffer.concat([Buffer.from('{"matter:first":"session:'), Buffer.from([0xff]), Buffer.from('"}')])
    writeFileSync(file, raw, { mode: 0o600 })

    const result = await channel.send({ matterRef: 'matter:second', workspaceRoot: '/workspace', text: '发起消息' })

    expect(result).toEqual({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(calls).toEqual([])
    expect(readFileSync(file)).toEqual(raw)
  })

  it('archives invalid UTF-8 with the exact original bytes', async () => {
    const { root, file, channel } = await fixture()
    const raw = Buffer.concat([Buffer.from('{"matter:first":"session:'), Buffer.from([0xff]), Buffer.from('"}')])
    writeFileSync(file, raw, { mode: 0o600 })

    expect(await channel.read({ matterRef: 'matter:first' })).toMatchObject({ state: 'unavailable', code: 'session-bindings-unreadable' })
    const backups = readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(root, 'sessions', backups[0]!))).toEqual(raw)
    expect(readFileSync(file)).toEqual(raw)
  })

  it('does not deduplicate distinct invalid UTF-8 bytes that decode to the same replacement character', async () => {
    const { root, file, channel } = await fixture()
    const prefix = Buffer.from('{"matter:first":"session:')
    const suffix = Buffer.from('"}')
    const first = Buffer.concat([prefix, Buffer.from([0xff]), suffix])
    const second = Buffer.concat([prefix, Buffer.from([0xfe]), suffix])
    writeFileSync(file, first, { mode: 0o600 })
    await channel.read({ matterRef: 'matter:first' })
    writeFileSync(file, second, { mode: 0o600 })
    await channel.read({ matterRef: 'matter:first' })

    const backups = readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))
    expect(backups).toHaveLength(2)
    expect(backups.map((entry) => readFileSync(join(root, 'sessions', entry)).toString('hex')).sort())
      .toEqual([first.toString('hex'), second.toString('hex')].sort())
    expect(readFileSync(file)).toEqual(second)
  })

  it('deduplicates only identical corrupt bytes on repeated reads', async () => {
    const { root, file, channel } = await fixture()
    const raw = Buffer.concat([Buffer.from('{"matter:first":"session:'), Buffer.from([0xff]), Buffer.from('"}')])
    writeFileSync(file, raw, { mode: 0o600 })

    await channel.read({ matterRef: 'matter:first' })
    await channel.read({ matterRef: 'matter:first' })

    const backups = readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(root, 'sessions', backups[0]!))).toEqual(raw)
    expect(readFileSync(file)).toEqual(raw)
  })

  it('reads a valid Chinese matter and session without archiving it as corrupt', async () => {
    const { root, file, calls, channel } = await fixture()
    writeFileSync(file, JSON.stringify({ 'matter:第一': 'session:一' }), { mode: 0o600 })

    expect(await channel.read({ matterRef: 'matter:第一' })).toMatchObject({ state: 'read', sessionId: 'session:一' })
    expect(calls).not.toContain('session/create')
    expect(readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))).toEqual([])
  })

  it('reads valid replacement character and emoji bytes without archiving them as corrupt', async () => {
    const { root, file, calls, channel } = await fixture()
    writeFileSync(file, JSON.stringify({ 'matter:�🙂': 'session:�🙂' }), { mode: 0o600 })

    expect(await channel.read({ matterRef: 'matter:�🙂' })).toMatchObject({ state: 'read', sessionId: 'session:�🙂' })
    expect(calls).not.toContain('session/create')
    expect(readdirSync(join(root, 'sessions')).filter((entry) => entry.startsWith('bindings.json.corrupt-'))).toEqual([])
  })

  it('keeps an unrecorded Host creation unknown without creating a second session in this process', async () => {
    const { file, calls, channel } = await fixture(() => { mkdirSync(file) })

    const first = await channel.send({ matterRef: 'matter:third', workspaceRoot: '/workspace', text: '第一次消息' })
    const second = await channel.send({ matterRef: 'matter:third', workspaceRoot: '/workspace', text: '再次点击' })

    expect(first).toEqual({ state: 'unknown', code: 'session-binding-outcome-unknown' })
    expect(second).toEqual({ state: 'unknown', code: 'session-binding-outcome-unknown' })
    expect(calls).toEqual(['session/create'])
    expect(existsSync(file)).toBe(true)
  })

  /**
   * The other half of the same defect: that guard was add-only, so one failed binding write locked
   * the matter out of sending for the rest of the process. Nothing was in flight — the Host had
   * already made the session and told us its id; only the local record was missing.
   */
  it('recovers once the write becomes possible, reusing the id the Host already gave', async () => {
    const { file, calls, channel } = await fixture(() => { mkdirSync(file) })

    expect(await channel.send({ matterRef: 'matter:third', workspaceRoot: '/workspace', text: '第一次消息' }))
      .toEqual({ state: 'unknown', code: 'session-binding-outcome-unknown' })

    // The obstacle goes away; the facts do not.
    rmSync(file, { recursive: true, force: true })

    const retried = await channel.send({ matterRef: 'matter:third', workspaceRoot: '/workspace', text: '重试' })
    expect(retried.state).toBe('accepted')
    // No second create: the recovered send rode the session the Host already created.
    expect(calls.filter((endpoint) => endpoint === 'session/create')).toHaveLength(1)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ 'matter:third': 'session:new' })
  })

  it('refuses to write a single-entry bindings file when an existing bindings.json vanishes during session/create', async () => {
    const { file, calls, channel } = await fixture(() => {
      rmSync(file, { force: true })
    })
    writeFileSync(file, JSON.stringify({ 'matter:existing': 'session:existing' }), { mode: 0o600 })
    const outcome = await channel.send({ matterRef: 'matter:new', workspaceRoot: '/workspace', text: '测试' })
    expect(outcome).toEqual({ state: 'unknown', code: 'session-binding-outcome-unknown' })
    expect(calls).toEqual(['session/create'])
    expect(existsSync(file)).toBe(false)

    expect(await channel.read({ matterRef: 'matter:new' }))
      .toMatchObject({ state: 'unavailable', code: 'session-binding-outcome-unknown' })
    expect(await channel.stop({ matterRef: 'matter:new' }))
      .toEqual({ state: 'refused', code: 'session-binding-outcome-unknown', paused: false, drained: [], consumed: [], dispatched: [] })
    expect(await channel.queueItem({ matterRef: 'matter:new', itemId: 'item-1', action: 'remove' }))
      .toEqual({ state: 'refused', code: 'session-binding-outcome-unknown' })

    const recovered = await channel.send({ matterRef: 'matter:new', workspaceRoot: '/workspace', text: '恢复后发送' })
    expect(recovered.state).toBe('accepted')
    expect(calls.filter((endpoint) => endpoint === 'session/create')).toHaveLength(1)
  })

  it('adopts a binding that landed on disk during session/create instead of overwriting it', async () => {
    const { file, channel } = await fixture(() => {
      writeFileSync(file, JSON.stringify({ 'matter:race': 'session:winner' }), { mode: 0o600 })
    })
    const outcome = await channel.send({ matterRef: 'matter:race', workspaceRoot: '/workspace', text: '测试' })
    expect(outcome).toMatchObject({ state: 'accepted', sessionId: 'session:winner' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ 'matter:race': 'session:winner' })
  })
})
