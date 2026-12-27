/** @vitest-environment jsdom */
/** 2026-11-12 Figma composer v2: the bindings row (主责/模型/上下文环), the three context
 *  entries, the expert roster picker, and the executing/paused controls. Positive and negative
 *  controls drive <DesktopPage /> over a stubbed GET /.sage/state so every projection is
 *  consumed through the real classifyDesktopState chain. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'
import { composerStateOf } from '../../src/product/app/desktop/composer/composer-state.js'

const cleanups: Array<() => void> = []
const unavailableBootstrap = async () => ({ kind: 'unavailable' as const, code: null })
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable' as const, code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable' as const, code: null }),
  save: async () => ({ outcome: 'refused' as const, read: { kind: 'unavailable' as const, code: null } }),
}

async function mountOverFetch(payload: unknown): Promise<HTMLElement> {
  const body = JSON.stringify(payload)
  const fetcher = vi.fn(async (url: string) => url === '/.sage/state'
    ? new Response(body, { status: 200 })
    : Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' }))
  vi.stubGlobal('fetch', fetcher)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, {
      readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
/** Scoped lookup: the sidebar nav row shares aria-label="专家" with the composer chip. */
const composerControl = (container: HTMLElement, label: string): HTMLButtonElement => {
  const scope = container.querySelector<HTMLElement>('.home-composer') ?? container
  const button = scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `composer control ${label}`).not.toBeNull()
  return button!
}
const payloadWith = (sessionChannel: Record<string, unknown>) => {
  const base = desktopSessionPayload()
  return { ...base, sessionChannel: { ...base.sessionChannel, ...sessionChannel } }
}
const typeDraft = async (container: HTMLElement, text: string) => {
  const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

beforeEach(() => { vi.unstubAllGlobals() })
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); vi.unstubAllGlobals() })

const preSessionPayload = () => payloadWith({
  state: 'no-session',
  sessionId: null,
  transcript: [],
  reply: { text: null, endKind: null, failed: false, actions: [] },
  lastTurnEnd: null,
})

describe('composer v2 bindings row', () => {
  it('renders 主责/模型 bindings with honest defaults and no ring without a projection', async () => {
    const container = await mountOverFetch(preSessionPayload())
    const bindings = container.querySelector('.composer-bindings')
    expect(bindings).not.toBeNull()
    expect(bindings!.textContent).toContain('主责：Sage 助手（自动）')
    // X-C03 (ADR-0546 D5): model lives in the 高级 popover — default view speaks no model name.
    expect(bindings!.textContent).not.toContain('模型：')
    await click(control(container, '高级设置：模型与上下文读数'))
    expect(container.querySelector('.composer-advanced-popover')!.textContent).toContain('模型：')
    // The binding is a real control: it reopens the same expert roster.
    expect(control(container, '主责：Sage 助手（自动）').getAttribute('aria-haspopup')).toBe('menu')
    // C1: the binding row is the card's bottom row — inside .composer, last element.
    const card = container.querySelector('.home-composer .composer')
    expect(card?.querySelector('.composer-bindings')).not.toBeNull()
    expect(card?.lastElementChild?.className).toContain('composer-bindings')
    // No contextUsage projection → no ring; absence never reads as 0%.
    expect(container.querySelector('.context-ring')).toBeNull()
  })

  it('renders the context ring at real occupancy across the 60/85 thresholds', async () => {
    const cases: ReadonlyArray<readonly [number, number, string]> = [
      [3000, 10000, 'accent'],
      [7000, 10000, 'warning'],
      [9000, 10000, 'danger'],
    ]
    for (const [pressureTokens, contextWindow, tone] of cases) {
      const container = await mountOverFetch(payloadWith({
        contextUsage: { pressureTokens, contextWindow, readAt: '2026-11-12T00:00:00Z' },
      }))
      await click(control(container, '高级设置：模型与上下文读数'))
      const ring = container.querySelector<HTMLElement>('.context-ring')
      expect(ring, `ring at ${String(pressureTokens)}/${String(contextWindow)}`).not.toBeNull()
      expect(ring!.getAttribute('data-tone')).toBe(tone)
      expect(ring!.getAttribute('aria-valuenow')).toBe(String(Math.round(pressureTokens / contextWindow * 100)))
      expect(ring!.getAttribute('title')).toContain(`${String(pressureTokens)} / ${String(contextWindow)} tokens`)
      act(() => { container.remove() })
    }
  })
  it('A07: shows the newest compaction beside the ring and keeps a failed one honest', async () => {
    const container = await mountOverFetch(payloadWith({
      contextUsage: {
        pressureTokens: 9000, contextWindow: 10000,
        compaction: {
          at: 1763500000000, trigger: 'auto', kind: 'summary',
          shadowedTokens: 48200, provider: 'deepseek-official', model: 'deepseek-chat',
          inputTokens: 1200, outputTokens: 300, error: null,
        },
      },
    }))
    await click(control(container, '高级设置：模型与上下文读数'))
    const note = container.querySelector('.composer-advanced-popover .composer-compaction-note')
    expect(note).not.toBeNull()
    expect(note!.textContent).toContain('上次压缩')
    expect(note!.textContent).toContain('自动')
    expect(note!.textContent).toContain('释放约 48.2k')
    expect(note!.textContent).toContain('deepseek-official/deepseek-chat')
    expect(note!.getAttribute('title')).toContain('估算值')
    expect(container.querySelector('.context-ring')).not.toBeNull()
    act(() => { container.remove() })

    // A failed transaction is visible even without a pressure reading — and the ring stays absent.
    const failed = await mountOverFetch(payloadWith({
      contextUsage: {
        pressureTokens: null, contextWindow: null,
        compaction: {
          at: null, trigger: 'manual', kind: 'none', shadowedTokens: null,
          provider: null, model: null, inputTokens: null, outputTokens: null, error: 'summary call failed',
        },
      },
    }))
    await click(control(failed, '高级设置：模型与上下文读数'))
    const failedNote = failed.querySelector('.composer-advanced-popover .composer-compaction-note')
    expect(failedNote?.textContent).toBe('上次压缩失败')
    expect(failedNote?.getAttribute('data-state')).toBe('failed')
    expect(failed.querySelector('.context-ring')).toBeNull()

    // No compaction slot: no line — absence never reads as "never compacted".
    const plain = await mountOverFetch(desktopSessionPayload())
    expect(plain.querySelector('.composer-compaction-note')).toBeNull()
  })
})

describe('composer v2 expert entry and picker', () => {
  it('opens the roster from the 专家 chip, picks an expert into chip + binding + placeholder', async () => {
    const container = await mountOverFetch(preSessionPayload())
    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
    expect(input.placeholder).toBe('描述你的目标，敲 / 调能力，@ 呼叫专家…')

    await click(composerControl(container, '专家'))
    const menu = container.querySelector<HTMLElement>('[role="menu"][aria-label="选择主责专家"]')
    expect(menu).not.toBeNull()
    // The roster is the real registry: built-in experts plus a self-built row.
    expect(menu!.querySelector('input[aria-label="搜索专家"]')).not.toBeNull()
    expect(menu!.textContent).toContain('Sage 助手（自动）')

    await click(control(menu!, '选择专家 望野'))
    expect(container.querySelector('[role="menu"]')).toBeNull()
    // Chip + binding + placeholder all follow the same activeExpert slot.
    expect(container.querySelector('.composer-chips')?.textContent).toContain('望野')
    expect(control(container, '主责：望野')).not.toBeNull()
    expect(input.placeholder).toBe('回复望野，或补充要求…')
  })

  it('filters the roster by the search box and clears back to 自动 from the binding', async () => {
    const container = await mountOverFetch(preSessionPayload())
    await click(composerControl(container, '专家'))
    const menu = container.querySelector<HTMLElement>('[role="menu"][aria-label="选择主责专家"]')!
    const search = menu.querySelector<HTMLInputElement>('input[aria-label="搜索专家"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '望野')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(menu.querySelectorAll('[aria-label^="选择专家"]').length).toBe(1)
    await click(control(menu, '选择专家 望野'))

    // The bindings-row trigger reopens the same picker; the auto row clears the preset.
    await click(control(container, '主责：望野'))
    const reopen = container.querySelector<HTMLElement>('[role="menu"][aria-label="选择主责专家"]')!
    await click(control(reopen, '主责：Sage 助手（自动）'))
    expect(container.querySelector('.composer-chips')).toBeNull()
    expect(control(container, '主责：Sage 助手（自动）')).not.toBeNull()
  })
})

describe('composer v2 morphing primary control (C1)', () => {
  it('idle + draft → one 发送任务 button; no queue/stop/resume siblings', async () => {
    const container = await mountOverFetch(desktopSessionPayload())
    await typeDraft(container, '继续推进Listing优化')
    const send = control(container, '发送任务')
    expect(send.getAttribute('data-composer-action')).toBe('send')
    expect(send.disabled).toBe(false)
    expect(container.querySelector('button[aria-label="追加到队列"]')).toBeNull()
    expect(container.querySelector('button[aria-label="停止生成"]')).toBeNull()
    expect(container.querySelector('button[aria-label="继续会话"]')).toBeNull()
  })

  it('executing + draft → the same slot morphs to 追加到队列 and stays enabled', async () => {
    const container = await mountOverFetch(payloadWith({ execution: 'executing', lastTurnEnd: null }))
    await typeDraft(container, '继续推进Listing优化')
    const queue = control(container, '追加到队列')
    expect(queue.getAttribute('data-composer-action')).toBe('queue')
    expect(queue.disabled).toBe(false)
    expect(container.querySelector('button[aria-label="发送任务"]')).toBeNull()
    expect(container.querySelector('button[aria-label="停止生成"]')).toBeNull()
  })

  it('executing + empty draft → the same slot morphs to 停止生成', async () => {
    const container = await mountOverFetch(payloadWith({ execution: 'executing', lastTurnEnd: null }))
    const stop = control(container, '停止生成')
    expect(stop.getAttribute('data-composer-action')).toBe('stop')
    expect(stop.disabled).toBe(false)
    expect(container.querySelector('button[aria-label="追加到队列"]')).toBeNull()
    expect(container.querySelector('button[aria-label="发送任务"]')).toBeNull()
  })

  it('paused → the same slot morphs to 继续会话', async () => {
    const container = await mountOverFetch(payloadWith({ execution: 'executing', paused: true }))
    const resume = control(container, '继续会话')
    expect(resume.getAttribute('data-composer-action')).toBe('resume')
    expect(container.querySelector('button[aria-label="发送任务"]')).toBeNull()
  })

  it('renders no 继续会话 on a normal idle session', async () => {
    const container = await mountOverFetch(desktopSessionPayload())
    expect(container.querySelector('button[aria-label="继续会话"]')).toBeNull()
    expect(control(container, '发送任务').getAttribute('data-composer-action')).toBe('send')
  })
})

describe('composer v2 chips discipline', () => {
  it('renders no chips row until something is actually selected', async () => {
    const container = await mountOverFetch(preSessionPayload())
    expect(container.querySelector('.composer-chips')).toBeNull()
    await click(composerControl(container, '专家'))
    await click(control(container.querySelector<HTMLElement>('[role="menu"][aria-label="选择主责专家"]')!, '选择专家 望野'))
    const chips = container.querySelector('.composer-chips')
    expect(chips).not.toBeNull()
    expect(chips!.querySelectorAll('.composer-mode-chip, [class*="chip"]').length).toBeGreaterThan(0)
  })
})

describe('composer v2 P2 affordances', () => {
  it('slash options carry command, args and the registry summary', async () => {
    const container = await mountOverFetch(desktopSessionPayload())
    await typeDraft(container, '/')
    const menu = container.querySelector<HTMLElement>('[role="listbox"][aria-label="斜杠指令候选列表"]')
    expect(menu).not.toBeNull()
    const margin = menu!.querySelector<HTMLElement>('[aria-label="选用斜杠指令 /margin"]')
    expect(margin).not.toBeNull()
    expect(margin!.querySelector('.composer-slash-head strong')?.textContent).toBe('/margin')
    expect(margin!.querySelector('.composer-slash-head small')?.textContent).toContain('售价USD')
    expect(margin!.querySelector('.composer-slash-summary')?.textContent).toContain('毛利')
    // A no-arg command renders no args segment; category stays in /help only.
    const help = menu!.querySelector<HTMLElement>('[aria-label="选用斜杠指令 /help"]')
    expect(help!.querySelector('.composer-slash-head small')).toBeNull()
    expect(menu!.textContent).not.toContain('跨境确定性算子')
  })

  it('counts in-play attachments on the 资料 entry and hides the badge at zero', async () => {
    const payload = {
      ...desktopSessionPayload(),
      attachments: {
        state: 'read',
        items: [
          { itemId: 'att-1', name: '清单.pdf', bytes: 10, stage: 'candidate', sentBytes: null, code: null },
          { itemId: 'att-2', name: '报价.csv', bytes: 20, stage: 'stored', sentBytes: null, code: null },
          { itemId: 'att-3', name: '旧稿.md', bytes: 5, stage: 'sent', sentBytes: null, code: null },
        ],
      },
    }
    const container = await mountOverFetch(payload)
    const badge = container.querySelector<HTMLElement>('.composer-entry-badge')
    expect(badge).not.toBeNull()
    // 'sent' is terminal and filtered out of visibleAttachments: 3 rows → badge 2.
    expect(badge!.textContent).toBe('2')

    const empty = await mountOverFetch(desktopSessionPayload())
    expect(empty.querySelector('.composer-entry-badge')).toBeNull()
    act(() => { empty.remove() })
  })

  it('shows the queue depth only for a real read snapshot', async () => {
    const queued = payloadWith({
      queue: {
        state: 'read',
        occurrences: [
          { queueItemId: 'queue:one', position: 'queued', preview: '整理竞品清单', truncated: false },
          { queueItemId: 'queue:two', position: 'steering', preview: '补充头程参数', truncated: null },
        ],
        reason: null,
      },
    })
    const container = await mountOverFetch(queued)
    const badge = container.querySelector<HTMLElement>('.composer-queue-badge')
    expect(badge).not.toBeNull()
    expect(badge!.textContent).toContain('队列 2')

    // unavailable is not "empty": the badge must not render a zero.
    const unavailable = payloadWith({ queue: { state: 'unavailable', occurrences: [], reason: 'queue-read-failed' } })
    const degraded = await mountOverFetch(unavailable)
    expect(degraded.querySelector('.composer-queue-badge')).toBeNull()
    act(() => { degraded.remove() })

    const idle = await mountOverFetch(desktopSessionPayload())
    expect(idle.querySelector('.composer-queue-badge')).toBeNull()
    act(() => { idle.remove() })
  })
})

describe('composer v2 workspace folder entry (C1)', () => {
  const noSessionPayload = () => {
    const base = desktopSessionPayload()
    return {
      ...base, matter: null,
      activeContext: { state: 'inactive', contextGeneration: 4 },
      sessionChannel: { ...base.sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
    }
  }
  const openMaterials = async (container: HTMLElement) => {
    await click(composerControl(container, '资料'))
    return container.querySelector<HTMLElement>('[role="menu"][aria-label="资料"]')!
  }

  it('pre-session: 添加文件夹 adopts a directory and shows it as a removable chip', async () => {
    const base = noSessionPayload()
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/state') return new Response(JSON.stringify(base), { status: 200 })
      if (url === '/.sage/workspace/adopt') {
        return Response.json({ state: 'adopted', workspaceId: 'workspace:picked', path: '/picked/project', title: 'project' })
      }
      return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
    })
    vi.stubGlobal('fetch', fetcher)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(DesktopPage, {
        readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController,
      }))
    })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })

    const menu = await openMaterials(container)
    const item = menu.querySelector<HTMLButtonElement>('button[aria-label="添加文件夹"]')
    expect(item).not.toBeNull()
    expect(item!.disabled).toBe(false)
    await click(item!)
    // The adopt POST carried no body; the picked directory surfaces as a chip + notice.
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/workspace/adopt')).toBe(true)
    const chip = container.querySelector('.composer-chips [aria-label="工作区 project"]')
    expect(chip).not.toBeNull()
    expect(container.textContent).toContain('已选工作区目录「project」')
    // No kickoff ran: nothing was linked or sent.
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/matter/link')).toBe(false)
  })

  it('in-session: 添加文件夹 is disabled with the honest cwd boundary', async () => {
    const container = await mountOverFetch(desktopSessionPayload())
    const menu = await openMaterials(container)
    const item = menu.querySelector<HTMLButtonElement>('button[aria-label="添加文件夹"]')
    expect(item).not.toBeNull()
    expect(item!.disabled).toBe(true)
    expect(menu.textContent).toContain('会话的工作目录在创建时确定')
  })
})


describe('composer six-state presentation (W8-C)', () => {
  const base = { executing: false, paused: false, busy: false, uncertain: false, sendBlocked: null, draft: '' }

  it('composerStateOf resolves all six states by precedence', () => {
    expect(composerStateOf(base)).toBe('idle')
    expect(composerStateOf({ ...base, draft: '继续推进' })).toBe('editing')
    expect(composerStateOf({ ...base, busy: true })).toBe('submitting')
    expect(composerStateOf({ ...base, uncertain: true })).toBe('submitting')
    expect(composerStateOf({ ...base, executing: true })).toBe('running')
    expect(composerStateOf({ ...base, executing: true, paused: true })).toBe('paused')
    expect(composerStateOf({ ...base, executing: true, paused: true, busy: true, sendBlocked: '执行中' })).toBe('paused')
    expect(composerStateOf({ ...base, sendBlocked: '会话流中断', draft: '继续推进' })).toBe('blocked')
  })

  it('idle and editing emit their data-composer-state with no status line', async () => {
    const container = await mountOverFetch(desktopSessionPayload())
    const composer = container.querySelector<HTMLElement>('.home-composer')!
    expect(composer.getAttribute('data-composer-state')).toBe('idle')
    expect(container.querySelector('.composer-status-line')).toBeNull()
    await typeDraft(container, '继续推进Listing优化')
    expect(composer.getAttribute('data-composer-state')).toBe('editing')
    expect(container.querySelector('.composer-status-line')).toBeNull()
  })

  it('executing reads running with an honest queue-or-stop hint', async () => {
    const container = await mountOverFetch(payloadWith({ execution: 'executing', lastTurnEnd: null }))
    const composer = container.querySelector<HTMLElement>('.home-composer')!
    expect(composer.getAttribute('data-composer-state')).toBe('running')
    const line = container.querySelector<HTMLElement>('.composer-status-line')
    expect(line?.getAttribute('data-composer-status')).toBe('running')
    expect(line?.textContent).toContain('正在执行')
  })

  it('paused reads paused with 会话已暂停 and the resume control', async () => {
    const container = await mountOverFetch(payloadWith({ execution: 'executing', paused: true }))
    const composer = container.querySelector<HTMLElement>('.home-composer')!
    expect(composer.getAttribute('data-composer-state')).toBe('paused')
    const line = container.querySelector<HTMLElement>('.composer-status-line')
    expect(line?.getAttribute('data-composer-status')).toBe('paused')
    expect(line?.textContent).toContain('会话已暂停')
    expect(control(container, '继续会话')).not.toBeNull()
  })

  it('stream-broken with a draft reads blocked and names the gate reason', async () => {
    const container = await mountOverFetch(payloadWith({ streamBroken: true }))
    await typeDraft(container, '继续推进Listing优化')
    const composer = container.querySelector<HTMLElement>('.home-composer')!
    expect(composer.getAttribute('data-composer-state')).toBe('blocked')
    const line = container.querySelector<HTMLElement>('.composer-status-line')
    expect(line?.getAttribute('data-composer-status')).toBe('blocked')
    expect(line?.textContent).toContain('暂不可发送')
    expect(line?.textContent).toContain('连接断开')
  })
})
