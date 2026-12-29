/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { describeControlRefusal, retryableForRefusal } from '../../src/product/app/desktop/session/session-controls.js'
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_SESSION_OPERATION_TIMEOUT_MS } from '../../src/product/contracts.js'
import { useDesktopSession } from '../../src/product/app/desktop/session/session-controller.js'
import { submitDesktopSession } from '../../src/product/app/desktop/session/session-transport.js'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { ToolResultsSection } from '../../src/product/app/desktop/session/session-control-sections.js'
import { openDesktopArtifact } from '../../src/product/app/desktop/session/artifacts.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []
const blocked: DesktopRead = { kind: 'blocked', code: 'projection-read-unavailable' }
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}
const snapshot = () => classifyDesktopState(desktopSessionPayload())
const productionMatterList = {
  state: 'read' as const, code: null,
  items: [{ itemId: 'item:one', matterRef: 'matter:one', title: '当前事项', partition: 'action' as const, triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const, updatedAt: '2026-10-13T00:00:00Z' }],
  counts: { action: 1, inProgress: 0, acceptance: 0 },
}
const productionSnapshot = () => classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: productionMatterList })
const ack = () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(yes => { resolve = yes })
  return { promise, resolve }
}
async function mount(
  readState: () => Promise<DesktopRead>,
  readBootstrap: () => Promise<DesktopBootstrapRead> = unavailableBootstrap,
  preferencesController: DevicePreferencesController = inertPreferencesController,
) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = async (reader: () => Promise<DesktopRead>) => {
    await act(async () => {
      root.render(createElement(DesktopPage, {
        readState: reader,
        readBootstrap,
        preferencesController,
      }))
    })
  }
  await render(readState)
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return { container, render }
}
function write(container: HTMLElement, text: string) {
  const input = container.querySelector('textarea')!
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
  return input
}
const control = (container: HTMLElement, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
// B2 (ADR-0491 D8): the rail starts closed; a ready/opening preview opens it by itself.
// Open it through the same toggle the user presses — idempotent when already open.
const openRail = async (container: HTMLElement) => {
  if (container.querySelector('.artifact-rail')) return
  await click(control(container, '侧面板'))
}
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('default desktop session submission lifecycle', () => {
  it('cold-start §4.3: surfaces MISSING_CREDENTIAL turn failure and model-settings deep link on SessionView and WorkspacePage', async () => {
    const failedPayload = {
      ...desktopSessionPayload(),
      sessionChannel: {
        ...desktopSessionPayload().sessionChannel,
        lastTurnEnd: 'error',
        reply: {
          text: null,
          endKind: 'error',
          failed: true,
          actions: [],
          error: {
            code: 'MISSING_CREDENTIAL',
            message: 'llm-deepseek: no API key for provider route "deepseek-official"',
          },
        },
      },
    }
    const read = vi.fn(async () => classifyDesktopState(failedPayload))
    const { container } = await mount(read)
    const alert = container.querySelector('.turn-failure-note') as HTMLElement
    expect(alert).not.toBeNull()
    expect(alert.textContent).toContain('缺少凭证')
    const cfgBtn = alert.querySelector<HTMLButtonElement>('button[aria-label="前往模型设置"]')
    expect(cfgBtn).not.toBeNull()

    // Switch to 工作区 page and verify unrelated session failures no longer pollute the workspace overview (ADR-0587 D4).
    await click(control(container, '工作区'))
    expect(container.querySelector('.ws-overview')).not.toBeNull()
    expect(container.querySelector('[data-workspace-turn-failure="named"]')).toBeNull()
  })

  it('B08: a QUOTA turn failure offers 前往模型设置 like every model-service kind, while network failures do not', async () => {
    const quotaPayload = {
      ...desktopSessionPayload(),
      sessionChannel: {
        ...desktopSessionPayload().sessionChannel,
        lastTurnEnd: 'error',
        reply: {
          text: null, endKind: 'error', failed: true, actions: [],
          error: { code: 'ACCOUNT_QUOTA', message: 'account quota exhausted' },
        },
      },
    }
    const quotaRead = vi.fn(async () => classifyDesktopState(quotaPayload))
    const { container: quotaContainer } = await mount(quotaRead)
    const quotaAlert = quotaContainer.querySelector('.turn-failure-note') as HTMLElement
    expect(quotaAlert.textContent).toContain('配额耗尽')
    expect(quotaAlert.querySelector('button[aria-label="前往模型设置"]')).not.toBeNull()

    const netPayload = {
      ...desktopSessionPayload(),
      sessionChannel: {
        ...desktopSessionPayload().sessionChannel,
        lastTurnEnd: 'error',
        reply: {
          text: null, endKind: 'error', failed: true, actions: [],
          error: { code: 'TRANSPORT', message: 'socket hang up' },
        },
      },
    }
    const netRead = vi.fn(async () => classifyDesktopState(netPayload))
    const { container: netContainer } = await mount(netRead)
    const netAlert = netContainer.querySelector('.turn-failure-note') as HTMLElement
    expect(netAlert.textContent).toContain('网络中断')
    expect(netAlert.querySelector('button[aria-label="前往模型设置"]')).toBeNull()
  })

  it('offers the real session candidate when the production matter slot is null', async () => {
    const fetcher = vi.fn(async () => ack())
    vi.stubGlobal('fetch', fetcher)
    const read = vi.fn(async () => productionSnapshot())
    const { container } = await mount(read)
    expect(container.querySelector('[aria-label="当前会话"]')).not.toBeNull()
    const draft = write(container, '首条消息')
    await click(control(container, '发送任务'))
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(fetcher.mock.calls.filter(([url]) => url === '/.sage/session/send')).toHaveLength(1)
    expect(draft.value).toBe('')
    expect(container.textContent).toContain('已进入收件箱')
  })

  it('keeps the production draft if the fresh read loses the default workspace', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const fresh = classifyDesktopState({
      ...desktopSessionPayload(), matter: null,
      matterLinks: { state: 'read', links: [], trail: [] },
    })
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(productionSnapshot()).mockResolvedValue(fresh)
    const { container } = await mount(read)
    const draft = write(container, '仍然保留的输入')
    await click(control(container, '发送任务'))
    expect(container.textContent).toContain('上下文已失效')
    expect(draft.value).toBe('仍然保留的输入')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('renders the actual session and clears only the accepted submitted draft', async () => {
    const requests: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { requests.push([url, JSON.parse(String(init.body))]); return ack() })
    const read = vi.fn(async () => snapshot())
    const { container } = await mount(read)
    expect(container.querySelector('[aria-label="当前会话"]')).not.toBeNull()
    expect(container.querySelector('.reply-body')?.textContent).toContain('实际回复')
    const input = write(container, '新的问题')
    await click(control(container, '发送任务'))
    expect(requests).toEqual([['/.sage/session/send', { matterRef: 'matter:one', workspaceRoot: '/controlled/workspace', text: '新的问题', mode: 'queue' }]])
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(input.value).toBe('')
    expect(container.textContent).toContain('已进入收件箱')
    expect(container.querySelector('.message-scroll')?.textContent).not.toContain('新的问题')
  })

  it('does not post if the fresh read withdraws the context and keeps the draft', async () => {
    const post = vi.fn()
    vi.stubGlobal('fetch', post)
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(snapshot()).mockResolvedValue(blocked)
    const { container } = await mount(read)
    const input = write(container, '仍然是我的草稿')
    await click(control(container, '发送任务'))
    expect(container.textContent).toContain('上下文已失效')
    expect(container.querySelector('.message-scroll')).toBeNull()
    expect(input.value).toBe('仍然是我的草稿')
    expect(post).not.toHaveBeenCalled()
  })

  it('coalesces repeated clicks while pending and preserves newer text on a late acknowledgement', async () => {
    const reply = deferred<Response>()
    const fetcher = vi.fn(() => reply.promise)
    vi.stubGlobal('fetch', fetcher)
    const { container } = await mount(async () => snapshot())
    const input = write(container, '提交的原文')
    await act(async () => { control(container, '发送任务').click(); control(container, '发送任务').click() })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(control(container, '发送任务').disabled).toBe(true)
    write(container, '等待时编辑的新版本')
    await act(async () => { reply.resolve(ack()) })
    expect(input.value).toBe('等待时编辑的新版本')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('locks an unknown operation across successful rereads instead of resubmitting it', async () => {
    // ADR-0297: the reconciliation read fires alongside the rereads — an unavailable answer
    // (no read policy in this fixture) keeps the gate exactly as locked as before.
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/attempt-status'
      ? Response.json({ state: 'unavailable', code: 'session-attempt-status-unavailable' })
      : Response.json({ state: 'refused', code: 'protected-effect-outcome-unknown' }))
    vi.stubGlobal('fetch', fetcher)
    const { container, render } = await mount(async () => snapshot())
    const input = write(container, '不能重复的请求')
    await click(control(container, '发送任务'))
    expect(container.textContent).toContain('结果未知')
    expect(control(container, '发送任务').disabled).toBe(true)
    await render(async () => snapshot())
    await click(control(container, '发送任务'))
    expect(input.value).toBe('不能重复的请求')
    expect(fetcher.mock.calls.filter(([url]) => url === '/.sage/session/send')).toHaveLength(1)
  })

  it('settles the uncertainty gate only when the reconciliation read shows no active attempt (ADR-0297)', async () => {
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/attempt-status'
      ? Response.json({
          state: 'read', matterRef: 'matter:one', active: null,
          last: { attemptId: 'attempt:one', status: 'succeeded' },
        })
      : Response.json({ state: 'refused', code: 'protected-effect-outcome-unknown' }))
    vi.stubGlobal('fetch', fetcher)
    const { container } = await mount(async () => snapshot())
    const input = write(container, '不能重复的请求')
    await click(control(container, '发送任务'))
    // The post-action background read carries the reconciliation: no active attempt answers,
    // so the gate settles with the settlement named — and the kept draft is sendable again.
    expect(container.textContent).toContain('已核对：上一条发送已结算（成功）')
    expect(control(container, '发送任务').disabled).toBe(false)
    expect(input.value).toBe('不能重复的请求')
  })

  it('renders the live stream while the turn executes and settles onto the durable projection when the stream closes (ADR-0298 / CUX-02)', async () => {
    const encoder = new TextEncoder()
    let streamBody!: ReadableStreamDefaultController<Uint8Array>
    const flushFrame = () => act(async () => {
      await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) })
    })
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { streamBody = controller },
        }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const executing = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null },
    })
    const settled = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'idle', lastTurnEnd: 'completed' },
    })
    let current = executing
    const { container, render } = await mount(async () => current)
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/session/stream')).toBe(true)

    // ADR-0299 + CUX-02: rAF merges frame deltas and renders live headings immediately on frame tick.
    await act(async () => { streamBody.enqueue(encoder.encode('data: {"text":"## 半标题\\n- 一项"}\n\n')) })
    await flushFrame()
    const live = container.querySelector('.streaming-message')
    expect(live?.textContent).toContain('半标题')
    expect(live?.querySelector('h2')?.textContent).toBe('半标题')
    expect(live?.querySelector('li')?.textContent).toBe('一项')

    // CUX-02 Settling Bridge: while durable poll still reports executing, live text stays visible (zero blank flash).
    await act(async () => { streamBody.close() })
    expect(container.querySelector('.streaming-message')?.textContent).toContain('半标题')

    // Once durable projection settles to idle, presentation-only stream buffer clears.
    current = settled
    await render(async () => current)
    expect(container.querySelector('.streaming-message')).toBeNull()
  })

  it('drops malformed frames instead of rendering them, and renders only the well-formed one (ADR-0298)', async () => {
    // The negative half of the stream contract. `consumeSessionStream` skips a frame it cannot
    // parse (`session.ts`, the JSON.parse catch), and that skip is a product claim: a garbled
    // frame must leave the live region unchanged rather than paint a partial or invented reply.
    // Asserting only the success case would leave "we skip malformed frames" as a comment.
    const encoder = new TextEncoder()
    let streamBody!: ReadableStreamDefaultController<Uint8Array>
    const flushFrame = () => act(async () => {
      await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) })
    })
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { streamBody = controller },
        }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const executing = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null },
    })
    const settled = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'idle', lastTurnEnd: 'completed' },
    })
    let current = executing
    const { container } = await mount(async () => current)

    const push = async (raw: string) => {
      await act(async () => { streamBody.enqueue(encoder.encode(raw)) })
      await flushFrame()
    }

    // 1. Unparseable JSON.
    await push('data: not-json\n\n')
    expect(container.querySelector('.streaming-message')).toBeNull()

    // 2. Valid JSON whose `text` is not a string: a frame the client must not treat as a delta.
    await push('data: {"text":123}\n\n')
    expect(container.querySelector('.streaming-message')).toBeNull()

    // 3. A frame with no `data: ` line at all (an SSE comment / unknown field).
    await push(': keep-alive\n\n')
    expect(container.querySelector('.streaming-message')).toBeNull()

    // 4. Valid payload after the malformed ones: the region paints, so the three above are a
    //    real filter and not a stream that simply never worked.
    await push('data: {"text":"### 正常到达"}\n\n')
    const live = container.querySelector('.streaming-message')
    expect(live?.querySelector('h3')?.textContent).toBe('正常到达')
    expect(live?.textContent).not.toContain('not-json')
    expect(live?.textContent).not.toContain('123')

    // 5. A delta never arrives before its own frame: the region holds exactly the last good text.
    expect(live?.querySelector('h3')?.textContent).toBe('正常到达')
    current = settled
    await act(async () => { streamBody.close() })
  })

  it('renders reasoning frames as a collapsed 思考过程 block, never as answer text (T7)', async () => {
    const encoder = new TextEncoder()
    let streamBody!: ReadableStreamDefaultController<Uint8Array>
    const flushFrame = () => act(async () => {
      await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) })
    })
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { streamBody = controller },
        }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const executing = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null },
    })
    const settled = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'idle', lastTurnEnd: 'completed' },
    })
    let current = executing
    const { container } = await mount(async () => current)
    const push = async (raw: string) => {
      await act(async () => { streamBody.enqueue(encoder.encode(raw)) })
      await flushFrame()
    }

    // Reasoning frames accumulate per block index and stay out of the answer body.
    await push('data: {"reasoning":"先分析","block":0}\n\n')
    await push('data: {"reasoning":"清楚","block":0}\n\n')
    const live = container.querySelector('.streaming-message')
    expect(live?.querySelector('.reasoning-toggle')?.textContent).toContain('思考过程')
    expect(live?.querySelector('.reasoning-toggle')?.textContent).toContain('先分析')
    expect(live?.querySelector('.reply-body')).toBeNull()
    // A reasoning frame never leaks into the answer, and a malformed reasoning frame is skipped.
    await push('data: {"reasoning":42}\n\n')
    expect(live?.querySelectorAll('.reasoning-block')).toHaveLength(1)
    await push('data: {"text":"正文"}\n\n')
    expect(live?.querySelector('.reply-body')?.textContent).toContain('正文')
    expect(live?.querySelector('.reply-body')?.textContent).not.toContain('先分析')
    // When durable projection settles on stream close, the whole live region clears — reasoning included.
    current = settled
    await act(async () => { streamBody.close() })
    expect(container.querySelector('.streaming-message')).toBeNull()
    expect(container.querySelector('.reasoning-block')).toBeNull()
  })

  it('renders the artifact rail, posts the chosen action, and re-reads (ADR-0300)', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'opened', preview: { state: 'ready', artifactId: 'artifact:one', name: '清单.html', kind: 'html', version: 'v1', expanded: false, window: false } }))
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withCard = classifyDesktopState({
      ...payload,
      artifacts: { state: 'read', cards: [{ artifactId: 'artifact:one', name: '清单.html', kind: 'html', bytes: 2048, state: 'ready', source: 'changes-observed', observedAt: '2026-10-11T00:00:00Z', version: 'v1' }], preview: { state: 'closed' } },
    })
    const read = vi.fn(async () => withCard)
    const { container } = await mount(read)
    // CUX-09 (useArtifactAutopen): ready artifact card opens the right rail automatically on first view.
    await openRail(container)
    expect(container.querySelector('.artifact-rail')).not.toBeNull()
    expect(container.querySelector('.artifact-name')?.textContent).toBe('清单.html')
    const calls = read.mock.calls.length
    await click(control(container, '面板打开 清单.html'))
    const openCall = fetcher.mock.calls.find(([url]) => url === '/.sage/artifacts/open')
    expect(openCall).toBeDefined()
    expect(JSON.parse(String(openCall?.[1]?.body))).toEqual({ artifactId: 'artifact:one' })
    // The action answers through its own route; the projection is then re-read.
    expect(read.mock.calls.length).toBeGreaterThan(calls)
  })

  it('shows the open preview status with its controls and avoids the panel edge (ADR-0300)', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'closed' }))
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withPreview = classifyDesktopState({
      ...payload,
      artifacts: { state: 'read', cards: [], preview: { state: 'ready', artifactId: 'artifact:one', name: '清单.html', kind: 'html', version: 'v1', expanded: false, window: false } },
    })
    const { container } = await mount(async () => withPreview)
    // Cards are empty but the preview keeps the rail alive; the layout avoids the fixed panel.
    // B2: an opening/ready preview opens the rail by itself — no toggle click needed.
    expect(container.querySelector('.artifact-rail')).not.toBeNull()
    expect(container.querySelector('.session-layout.preview-open')).not.toBeNull()
    expect(container.querySelector('[data-artifact-preview="ready"]')?.textContent).toContain('清单.html')
    await click(control(container, '关闭预览'))
    const closeCall = fetcher.mock.calls.find(([url]) => url === '/.sage/artifacts/close')
    expect(closeCall).toBeDefined()
    expect(JSON.parse(String(closeCall?.[1]?.body))).toEqual({})
  })

  it('offers retry on a failed preview and omits a malformed artifact slot (ADR-0300)', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'opened', preview: { state: 'ready' } }))
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const failed = classifyDesktopState({
      ...payload,
      artifacts: { state: 'read', cards: [], preview: { state: 'failed', artifactId: 'artifact:one', name: '清单.html', code: 'artifact-version-moved', retryable: true } },
    })
    const { container } = await mount(async () => failed)
    await click(control(container, '侧面板'))
    await click(control(container, '重试打开'))
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/artifacts/retry')).toBe(true)

    // A malformed slot is omitted entirely: the rail keeps its thread/environment sections, with no cards or preview.
    const malformed = classifyDesktopState({ ...payload, artifacts: { state: 'read', cards: [{ artifactId: 'x' }], preview: { state: 'closed' } } })
    expect('artifacts' in malformed).toBe(false)
    const second = await mount(async () => malformed)
    await click(control(second.container, '侧面板'))
    expect(second.container.querySelector('.artifact-rail')).not.toBeNull()
    expect(second.container.querySelector('.artifact-card, [data-artifact-preview]')).toBeNull()
  })

  it('renders the settled turn process footer and the live write row (ADR-0301)', async () => {
    const payload = desktopSessionPayload()
    const settled = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        turnProcess: { durationMs: 12000, iterations: 3, fileWrites: [{ name: 'edit', file: 'demo.html', state: 'done', durationMs: 3000 }] },
      },
    })
    const { container } = await mount(async () => settled)
    const status = container.querySelector('.session-turn-status')
    expect(status?.textContent).toContain('已完成')
    expect(status?.textContent).toContain('用时 12 秒')
    expect(status?.textContent).toContain('3 步')
    const stepsDetails = status?.querySelector<HTMLDetailsElement>('details.session-turn-steps')!
    expect(stepsDetails.open).toBe(false)
    await act(async () => { stepsDetails.querySelector('summary')!.click() })
    expect(stepsDetails.textContent).toContain('修改文件')
    expect(stepsDetails.textContent).toContain('demo.html')
    expect(stepsDetails.textContent).toContain('完成')

    // The executing window shows the running write status; the live stream subscription rides along.
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/stream'
      ? new Response(new ReadableStream<Uint8Array>({ start() { /* stays open */ } }), { headers: { 'content-type': 'text/event-stream' } })
      : ack())
    vi.stubGlobal('fetch', fetcher)
    const executing = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        execution: 'executing', lastTurnEnd: null,
        turnProcess: { durationMs: null, iterations: null, fileWrites: [{ name: 'write', file: 'demo.html', state: 'running', durationMs: null }] },
      },
    })
    const live = await mount(async () => executing)
    const liveStatus = live.container.querySelector('.session-turn-status[data-status="running"]')
    expect(liveStatus?.textContent).toContain('正在生成文件：demo.html')
  })

  it('renders the change steps and the review diff with red/green lines (ADR-0302)', async () => {
    const payload = desktopSessionPayload()
    const settled = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        turnProcess: {
          durationMs: 8000, iterations: 2,
          fileWrites: [{
            name: 'edit', file: 'demo.html', state: 'done', durationMs: 2000,
            added: 2, removed: 2,
            hunks: [{ old: 'line-a\nline-b', new: 'line-a\nline-c' }],
          }],
        },
      },
    })
    const { container } = await mount(async () => settled)
    const status = container.querySelector('.session-turn-status')!
    expect(status.textContent).toContain('用时 8 秒')
    const stepsSummary = status.querySelector<HTMLElement>('details.session-turn-steps > summary')!
    await act(async () => { stepsSummary.click() })
    const item = status.querySelector('.session-step-row')!
    expect(item.textContent).toContain('修改文件')
    expect(item.textContent).toContain('demo.html')
    await click(item.querySelector('[data-tech-detail="true"] summary') as HTMLElement)
    expect(item.querySelector('[data-tech-detail="true"]')?.textContent).toContain('+2 -2')
    expect(item.querySelector('.diff-old')?.textContent).toContain('- line-b')
    expect(item.querySelector('.diff-new')?.textContent).toContain('+ line-c')
  })

  it('shows the context-occupancy chip only when the projection carries both figures (ADR-0303)', async () => {
    const payload = desktopSessionPayload()
    const withUsage = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, contextUsage: { pressureTokens: 12000, contextWindow: 80000 } },
    })
    const { container } = await mount(async () => withUsage)
    // X-C03 (ADR-0546 D5): the ring lives in the 高级 popover; open it before asserting.
    const toggle = container.querySelector<HTMLButtonElement>('button[aria-label="高级设置：模型与上下文读数"]')
    expect(toggle).not.toBeNull()
    toggle!.click()
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('.context-ring')?.getAttribute('aria-label')).toBe('当前上下文 12K / 80K (15%)')

    // A context without the projection renders no ring (absent, never an invented number).
    const plain = await mount(async () => snapshot())
    expect(plain.container.querySelector('.context-ring')).toBeNull()
  })

  // ADR-0448 Q1-A: retired with the 运行模式 page（ADR-0304）.

  it('opens the quick appearance submenu and saves through the shared controller (ADR-0305)', async () => {
    const saves: unknown[] = []
    const read = {
      kind: 'read' as const,
      value: {
        requested: { theme: 'light' as const, language: 'zh' as const, density: 'comfortable' as const, fontStyle: 'sans' as const, contentWidth: 'standard' as const, terminalTheme: 'follow' as const, fileIcons: 'product' as const, iconAppearance: 'system' as const, style: 'sage' as const },
        savedAt: null, effectiveTheme: 'light' as const,
      },
    }
    const controller: DevicePreferencesController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: async () => read,
      save: async (patch) => { saves.push(patch); return { outcome: 'saved', read } },
    }
    const { container } = await mount(async () => snapshot(), unavailableBootstrap, controller)
    await click(control(container, '账号与设置'))
    await click(control(container, '外观'))
    const appearance = container.querySelector('[aria-label="快捷外观"]')
    expect(appearance).not.toBeNull()
    for (const label of ['明暗模式', '语言', '字体风格', '内容宽度']) {
      expect(container.querySelector(`select[aria-label="${label}"]`)).not.toBeNull()
    }
    // Each menu carries its authoritative option set and shows the stored value — the three
    // rows below the theme had only "the select exists" before, which is not a behaviour.
    const optionSets: ReadonlyArray<[string, readonly string[], string]> = [
      ['语言', ['zh', 'en'], 'zh'],
      ['字体风格', ['sans', 'serif'], 'sans'],
      ['内容宽度', ['standard', 'wide'], 'standard'],
    ]
    for (const [label, options, stored] of optionSets) {
      const menu = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
      expect([...menu.options].map((option) => option.value), label).toEqual([...options])
      expect(menu.value, label).toBe(stored)
    }
    // Saving each goes through the shared controller with exactly that one key.
    for (const [label, options, stored] of optionSets) {
      const next = options.find((option) => option !== stored)!
      const menu = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(menu, next)
      await act(async () => { menu.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    expect(saves).toEqual([
      { language: 'en' },
      { fontStyle: 'serif' },
      { contentWidth: 'wide' },
    ])

    const select = container.querySelector<HTMLSelectElement>('select[aria-label="明暗模式"]')!
    // The theme menu carries its own authoritative option set, including `system` — the value
    // that means "follow the OS" and is the reason the menu exists rather than a plain toggle.
    expect([...select.options].map((option) => option.value)).toEqual(['light', 'dark', 'system'])
    expect(select.value).toBe('light')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'dark')
    await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(saves.at(-1)).toEqual({ theme: 'dark' })

    // An unreadable controller shows the honest note instead of invented values.
    const plain = await mount(async () => snapshot())
    await click(control(plain.container, '账号与设置'))
    await click(control(plain.container, '外观'))
    expect(plain.container.querySelector('.appearance-note')?.textContent).toContain('偏好暂时读不出来')
  })

  it('navigates to the extension management page from the sidebar (ADR-0306)', async () => {
    const { container } = await mount(async () => snapshot())
    await click(control(container, '扩展'))
    expect(container.querySelector('.extensions-page')).not.toBeNull()
    expect(container.querySelector('.extensions-page h1')?.textContent).toBe('扩展管理')
    expect(container.textContent).toContain('管理本机已安装的扩展包、连接器和技能。')
  })

  it('renders the approval wait card and posts the real answer with honest refusals (ADR-0313 S03)', async () => {
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/approval-answer'
      ? Response.json({ state: 'refused', code: 'protected-effect-unavailable' })
      : url === '/.sage/session/approval-withdraw'
        ? Response.json({ state: 'recorded', receipt: { receiptId: 'r1', requestId: 'approval:1', outcome: 'withdrawn', at: '2026-10-11T00:00:00Z' } })
        : ack())
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withApprovals = classifyDesktopState({
      ...payload,
      sessionApprovals: {
        state: 'read', code: null, at: null, lapsed: [], receipts: [],
        pending: [{ requestId: 'approval:1', toolName: 'run_shell', callId: null, reason: '需要读取工作区', withdrawable: true, raisedAt: '2026-10-11T00:00:00Z' }],
      },
    })
    const { container } = await mount(async () => withApprovals)
    expect(container.querySelector('.sage-action-dock.sage-approval-card')?.getAttribute('data-approval-tool')).toBe('run_shell')
    expect(container.textContent).toContain('需要读取工作区')
    await click(container.querySelector('.sage-action-dock button.primary-button')!)
    const answer = fetcher.mock.calls.find(([url]) => url === '/.sage/session/approval-answer')
    expect(JSON.parse(String(answer?.[1]?.body))).toEqual({ matterRef: 'matter:one', requestId: 'approval:1', outcome: 'allowed-once' })
    expect(container.textContent).toContain('控制操作暂不可用——可稍后重试。')
    await click(control(container, '撤回等待 run_shell'))
    const withdraw = fetcher.mock.calls.find(([url]) => url === '/.sage/session/approval-withdraw')
    expect(JSON.parse(String(withdraw?.[1]?.body))).toEqual({ matterRef: 'matter:one', requestId: 'approval:1' })
    expect(container.textContent).toContain('已撤回等待')
  })

  it('renders the clarification wait card, posts the answer to /.sage/session/clarification-answer, and reports honest refusals (WP-3c)', async () => {
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/clarification-answer'
      ? Response.json({ state: 'refused', code: 'clarification-paused' })
      : ack())
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withClarifications = classifyDesktopState({
      ...payload,
      sessionClarifications: {
        state: 'read', code: null,
        pending: [{
          requestId: 'clar:1',
          questions: [{
            questionId: 'q1',
            question: '这次优先验证哪一部分？',
            header: '范围确认',
            detail: '仅影响当前回合',
            options: [
              { label: '小型示例', description: '最小闭环' },
              { label: '完整流程', description: '端到端' },
            ],
            multiSelect: false,
            intentKind: null,
            approveLabel: '确认选择',
          }],
          run: { runSeq: 1, turn: 1 },
          raisedAt: '2026-10-16T00:00:00Z',
        }],
        deferred: [{
          requestId: 'clar:2',
          questions: [{
            questionId: 'q2',
            question: '暂缓的问题',
            header: null,
            detail: null,
            options: [{ label: '选项一', description: null }],
            multiSelect: false,
            intentKind: null,
            approveLabel: null,
          }],
          run: null,
          raisedAt: '2026-10-16T00:00:00Z',
          reason: 'stopped',
        }],
        receipts: [{
          requestId: 'clar:0',
          state: 'unknown',
          submittedAt: '2026-10-16T00:00:00Z',
          code: null,
          verifyOnly: true,
        }],
      },
    })
    const { container } = await mount(async () => withClarifications)
    const dock = container.querySelector('.sage-action-dock.sage-clarification-card')
    expect(dock).not.toBeNull()
    expect(dock?.textContent).toContain('这次优先验证哪一部分？')
    expect(container.querySelector('.clarifications-section')?.textContent).toContain('暂缓的问题 · 待继续')
    expect(container.querySelector('.sage-receipt-line[data-request-id="clar:0"]')?.textContent).toContain('澄清结果未知（已记录，待核对，不自动重试）')
    const submitBtn = control(container, '确认选择')
    expect(submitBtn.hasAttribute('disabled')).toBe(true)
    await click(control(container, '选择 小型示例'))
    expect(submitBtn.hasAttribute('disabled')).toBe(false)
    await click(submitBtn)
    const call = fetcher.mock.calls.find(([url]) => url === '/.sage/session/clarification-answer')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      matterRef: 'matter:one',
      requestId: 'clar:1',
      answers: [{ questionId: 'q1', selected: ['小型示例'] }],
    })
    expect(dock?.textContent).toContain('会话已暂停：停止可能已中止该提问——回答不会送达；继续会话后再回答。')
  })

  it('posts the custom clarification draft and omits the custom field when only presets are chosen (QDR.S02.clarification.custom)', async () => {
    const fetcher = vi.fn(async () => ack())
    vi.stubGlobal('fetch', fetcher)
    const withClarifications = classifyDesktopState({
      ...desktopSessionPayload(),
      sessionClarifications: {
        state: 'read', code: null,
        pending: [{
          requestId: 'clar:1',
          questions: [{
            questionId: 'q1',
            question: '这次优先验证哪一部分？',
            header: '范围确认',
            detail: '仅影响当前回合',
            options: [
              { label: '小型示例', description: '最小闭环' },
              { label: '完整流程', description: '端到端' },
            ],
            multiSelect: false,
            intentKind: null,
            approveLabel: '确认选择',
          }],
          run: { runSeq: 1, turn: 1 },
          raisedAt: '2026-10-16T00:00:00Z',
        }],
        deferred: [],
        receipts: [],
      },
    })

    // Negative control first: preset only — the body must not carry a custom field at all.
    const presetOnly = await mount(async () => withClarifications)
    await click(control(presetOnly.container, '选择 小型示例'))
    await click(control(presetOnly.container, '确认选择'))
    const presetCall = fetcher.mock.calls.find(([url]) => url === '/.sage/session/clarification-answer')
    const presetBody = JSON.parse(String(presetCall?.[1]?.body)) as { answers: Array<Record<string, unknown>> }
    expect(presetBody.answers).toEqual([{ questionId: 'q1', selected: ['小型示例'] }])
    expect(Object.hasOwn(presetBody.answers[0]!, 'custom')).toBe(false)

    // Positive: type in inline custom draft, submit — the body carries the trimmed custom value.
    fetcher.mockClear()
    const withCustom = await mount(async () => withClarifications)
    const customArea = withCustom.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="补充说明 这次优先验证哪一部分？"]')
    expect(customArea).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(customArea, '  补充：仅验证澄清卡  ')
    await act(async () => { customArea!.dispatchEvent(new Event('input', { bubbles: true })) })
    await click(control(withCustom.container, '确认选择'))
    const customCall = fetcher.mock.calls.find(([url]) => url === '/.sage/session/clarification-answer')
    const customBody = JSON.parse(String(customCall?.[1]?.body)) as { answers: Array<Record<string, unknown>> }
    expect(customBody.answers).toEqual([{ questionId: 'q1', selected: [], custom: '补充：仅验证澄清卡' }])
  })

  it('derives the control refusal families from the code set alone (ADR-0317 stage 7)', () => {
    // The route body stays {state, code}: retryability and wording are the code's own meaning.
    expect(retryableForRefusal('protected-effect-unavailable')).toBe(true)
    expect(retryableForRefusal(null)).toBe(true)
    expect(retryableForRefusal('protected-effect-denied')).toBe(false)
    expect(retryableForRefusal('protected-effect-stale')).toBe(false)
    expect(retryableForRefusal('protected-effect-outcome-unknown')).toBe(false)

    expect(describeControlRefusal('protected-effect-unavailable')).toContain('可稍后重试')
    expect(describeControlRefusal('protected-effect-denied')).toContain('授权')
    expect(describeControlRefusal('protected-effect-stale')).toContain('刷新')
    expect(describeControlRefusal('protected-effect-outcome-unknown')).toContain('不自动重试')
    // Route-specific codes keep their own wording — the shared home does not claim them.
    expect(describeControlRefusal('queue-item-not-found')).toBeNull()
    expect(describeControlRefusal(null)).toBeNull()
  })

  it('shows the model-queue card with the service facts and a verify reread (ADR-0313 S05)', async () => {
    const payload = desktopSessionPayload()
    const withQueue = classifyDesktopState({
      ...payload,
      modelQueue: {
        state: 'read', verdict: 'retrying', verifyOnly: false, reason: null, at: null,
        retries: [{ retryId: 'retry:1', turn: 1, attempt: 2, maxAttempts: 3, delayMs: 5000, provider: 'provider:local', failureCode: 'rate-limited', started: false }],
      },
    })
    const { container } = await mount(async () => withQueue)
    const card = container.querySelector('.model-queue-card')
    expect(card?.textContent).toContain('正在重试')
    expect(card?.textContent).toContain('rate-limited')
    expect(card?.textContent).toContain('服务计划 5s 后重试')

    const unknown = classifyDesktopState({
      ...payload,
      modelQueue: { state: 'read', verdict: 'unknown', retries: [], verifyOnly: true, reason: 'timeout', at: null },
    })
    const read = vi.fn(async () => unknown)
    const second = await mount(read)
    const calls = read.mock.calls.length
    await click(control(second.container, '核对排队状态'))
    expect(read.mock.calls.length).toBeGreaterThan(calls)
  })

  it('lists pending inputs and queue occurrences with edit/remove on the real routes (ADR-0313 S07)', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'ok' }))
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withLists = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        pending: [{ itemId: 'pending:1', text: '补充说明', state: 'pending', note: null, editable: true }],
        queue: { state: 'read', occurrences: [{ queueItemId: 'queue:1', position: 'queued', requestId: null, preview: '排队消息' }] },
      },
    })
    const { container } = await mount(async () => withLists)
    expect(container.querySelector('[aria-label="待继续输入"]')?.textContent).toContain('补充说明')
    expect(container.querySelector('[aria-label="队列"]')?.textContent).toContain('排队消息')
    await click(control(container, '编辑项 补充说明'))
    const input = container.querySelector<HTMLInputElement>('input[aria-label="编辑 补充说明"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '改后的说明')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    await click(control(container, '保存修改'))
    const editCall = fetcher.mock.calls.find(([url]) => url === '/.sage/session/pending')
    expect(JSON.parse(String(editCall?.[1]?.body))).toEqual({ action: 'edit', itemId: 'pending:1', text: '改后的说明' })
    await click(control(container, '移除项 排队消息'))
    const removeCall = fetcher.mock.calls.find(([url]) => url === '/.sage/session/queue')
    expect(JSON.parse(String(removeCall?.[1]?.body))).toEqual({ action: 'remove', itemId: 'queue:1' })
  })

  // ADR-0448 Q1-A: retired with the 运行模式 page（ADR-0313 S06）.

  it('names every control refusal and re-reads the fold even when the service refuses (ADR-0313 review)', async () => {
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/pending'
      ? Response.json({ state: 'refused', code: 'protected-effect-unavailable' })
      : url === '/.sage/session/queue'
        ? Response.json({ state: 'refused', code: 'queue-item-not-found' })
        : ack())
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withLists = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        pending: [{ itemId: 'pending:1', text: '补充说明', state: 'pending', note: null, editable: true }],
        queue: { state: 'read', occurrences: [{ queueItemId: 'queue:1', position: 'queued', requestId: null, preview: '排队消息' }] },
      },
    })
    const read = vi.fn(async () => withLists)
    const { container } = await mount(read)
    const reads = read.mock.calls.length
    await click(control(container, '编辑项 补充说明'))
    const input = container.querySelector<HTMLInputElement>('input[aria-label="编辑 补充说明"]')!
    // A whitespace-only save is refused locally: nothing is posted and the editor stays open.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '   ')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    await click(control(container, '保存修改'))
    expect(container.textContent).toContain('未提交（内容为空）。')
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/session/pending')).toBe(false)
    expect(container.querySelector('input[aria-label="编辑 补充说明"]')).not.toBeNull()
    // A real edit refused by the service is named, the editor stays open, and the fold is re-read.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '改后的说明')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    await click(control(container, '保存修改'))
    expect(container.textContent).toContain('控制操作暂不可用——可稍后重试。')
    expect(container.querySelector('input[aria-label="编辑 补充说明"]')).not.toBeNull()
    const readsAfterEdit = read.mock.calls.length
    expect(readsAfterEdit).toBeGreaterThan(reads)
    await click(control(container, '移除项 排队消息'))
    expect(container.textContent).toContain('这一条已经开始处理，不在排队里了。')
    expect(read.mock.calls.length).toBeGreaterThan(readsAfterEdit)
  })

  // ADR-0448 Q1-A: retired with the 运行模式 page（ADR-0313 review）.

  it('echoes an indeterminate approval receipt as unknown, never as a recorded decision (ADR-0313 review)', async () => {
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/approval-answer'
      ? Response.json({ state: 'recorded', receipt: { receiptId: 'r2', requestId: 'approval:2', outcome: 'allowed-once', state: 'unknown', at: '2026-10-11T00:00:00Z' } })
      : ack())
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withApprovals = classifyDesktopState({
      ...payload,
      sessionApprovals: {
        state: 'read', code: null, at: null, lapsed: [], receipts: [],
        pending: [{ requestId: 'approval:2', toolName: 'run_shell', callId: null, reason: null, withdrawable: false, raisedAt: '2026-10-11T00:00:00Z' }],
      },
    })
    const { container } = await mount(async () => withApprovals)
    await click(container.querySelector('.sage-action-dock button.primary-button')!)
    expect(container.textContent).toContain('结果未知（已记录，待核对，不自动重试）。')
    expect(container.textContent).not.toContain('已提交并等待服务记录。')
  })

  it('offers queue editing only for the queued position and names an unavailable snapshot (ADR-0313 review)', async () => {
    const payload = desktopSessionPayload()
    const withMixed = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        // A modern payload states truncation itself; the renderer must not infer it.
        queue: { state: 'read', reason: null, occurrences: [
          { queueItemId: 'queue:1', position: 'queued', requestId: null, preview: '排队消息', truncated: false },
          { queueItemId: 'queue:2', position: 'steering', requestId: null, preview: '插队消息', truncated: false },
        ] },
      },
    })
    const first = await mount(async () => withMixed)
    expect(first.container.querySelector('button[aria-label="编辑项 插队消息"]')).toBeNull()
    expect(first.container.querySelector('button[aria-label="移除项 插队消息"]')).toBeNull()
    expect(first.container.textContent).toContain('已经开始处理，不能修改。')
    expect(first.container.querySelector('button[aria-label="编辑项 排队消息"]')).not.toBeNull()
    const unavailableQueue = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        queue: { state: 'unavailable', occurrences: [], reason: 'bridge-stream-closed' },
      },
    })
    const second = await mount(async () => unavailableQueue)
    expect(second.container.textContent).toContain('排队信息没加载出来')
    expect(second.container.textContent).toContain('请刷新再看')
  })

  it('keeps a truncated queue row removable while editing stays locked (ADR-0437 D3)', async () => {
    // The old renderer guessed truncation from `preview.length >= 140`, which mis-handled a
    // message of exactly 140 characters AND left the "请删除后重发" advice pointing at a
    // disabled button, because edit and remove shared one `editable` flag.
    const payload = desktopSessionPayload()
    const withTruncated = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        queue: { state: 'read', reason: null, occurrences: [
          { queueItemId: 'queue:t', position: 'queued', requestId: null, preview: 'x'.repeat(140), truncated: true },
          { queueItemId: 'queue:e', position: 'queued', requestId: null, preview: 'y'.repeat(140), truncated: false },
        ] },
      },
    })
    const { container } = await mount(async () => withTruncated)
    expect(container.querySelector('button[aria-label="编辑项 ' + 'x'.repeat(140) + '"]')).toBeNull()
    expect(container.querySelector('button[aria-label="移除项 ' + 'x'.repeat(140) + '"]')).not.toBeNull()
    // Exactly 140 characters is NOT truncated when the producer says so.
    expect(container.querySelector('button[aria-label="编辑项 ' + 'y'.repeat(140) + '"]')).not.toBeNull()
  })

  it('treats a legacy queue payload without `truncated` as unknown integrity, not as complete (ADR-0437 D3)', async () => {
    // Compat rule: absence is not "complete". Editing off, removal still available, row kept.
    const payload = desktopSessionPayload()
    const legacy = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        queue: { state: 'read', occurrences: [
          { queueItemId: 'queue:legacy', position: 'queued', requestId: null, preview: '旧版载荷' },
        ] },
      },
    })
    const { container } = await mount(async () => legacy)
    expect(container.querySelector('button[aria-label="编辑项 旧版载荷"]')).toBeNull()
    expect(container.querySelector('button[aria-label="移除项 旧版载荷"]')).not.toBeNull()
    expect(container.textContent).toContain('这条历史排队内容无法编辑')
  })

  it('does not claim a failed queue snapshot for a matter that was never sent (ADR-0437 D2)', async () => {
    const payload = desktopSessionPayload()
    const neverSent = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, state: 'no-session', sessionId: null, queue: { state: 'no-session', occurrences: [], reason: null } },
    })
    const { container } = await mount(async () => neverSent)
    expect(container.textContent).not.toContain('排队信息暂时读不出来')
  })

  it('lists terminals, pages the read-only output by the exact body, and names each gap (ADR-0314 M03)', async () => {
    const fetcher = vi.fn(async (url: string) => url === '/.sage/session/terminal-read'
      ? Response.json({ state: 'read', text: '第 1 行\n第 2 行', totalLines: 12, lineBegin: 0, lineEnd: 2, truncated: false })
      : ack())
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withTerminal = classifyDesktopState({
      ...payload,
      terminal: {
        state: 'read', reason: null,
        terminals: [{ terminalId: 't-1', name: '构建', type: 'shell', status: { kind: 'exited', exitCode: 1, signal: null } }],
      },
    })
    const { container } = await mount(async () => withTerminal)
    await openRail(container)
    await act(async () => { container.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!.click() })
    const section = container.querySelector('[aria-label="集成终端"]')
    expect(section?.textContent).toContain('构建 · shell')
    expect(section?.textContent).toContain('已退出（exitCode 1）')
    await click(control(container, '打开输出 构建'))
    const call = fetcher.mock.calls.find(([url]) => url === '/.sage/session/terminal-read')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ terminalId: 't-1' })
    expect(container.textContent).toContain('第 1 行')
    expect(container.textContent).toContain('只读运行观察（第 0–2 行 / 共 12 行）')
    await click(control(container, '关闭输出 构建'))
    expect(container.textContent).not.toContain('第 1 行')

    const unavailable = classifyDesktopState({
      ...payload,
      terminal: { state: 'unavailable', reason: 'bridge-provider-unavailable', terminals: [] },
    })
    const second = await mount(async () => unavailable)
    await openRail(second.container)
    expect(second.container.querySelector('[aria-label="集成终端"]')?.textContent)
      .toContain('终端暂时读不出来，这不代表当前没有终端。')
    const noSession = classifyDesktopState({
      ...payload,
      terminal: { state: 'no-session', reason: null, terminals: [] },
    })
    const third = await mount(async () => noSession)
    await openRail(third.container)
    expect(third.container.querySelector('[aria-label="集成终端"]')?.textContent)
      .toContain('还没有会话：没有终端可读。')
    // A malformed terminal slot is omitted — absence is not an empty roster.
    const malformed = classifyDesktopState({
      ...payload,
      terminal: { state: 'read', reason: null, terminals: [{ terminalId: '' }] },
    })
    const fourth = await mount(async () => malformed)
    await openRail(fourth.container)
    expect(fourth.container.querySelector('[aria-label="集成终端"]')).toBeNull()
  })

  it('renders typed tool results, names refusals and unsupported declarations, and opens an image artifact (ADR-0314 M05)', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'opened' }))
    vi.stubGlobal('fetch', fetcher)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(ToolResultsSection, {
        onArtifactOpen: openDesktopArtifact,
        toolResults: {
          state: 'read',
          results: [
            { resultId: 'r1', tool: 'bash', title: 'bash', at: '1720000000000', turn: null, state: 'read', fields: [{ kind: 'text', text: '命令输出' }] },
            { resultId: 'r2', tool: 'fetch', title: 'fetch', at: '', turn: null, state: 'read', fields: [{ kind: 'refused', code: 'tool-result-image-not-permitted' }] },
            { resultId: 'r3', tool: 'chart', title: 'chart', at: '', turn: null, state: 'unsupported', declaredType: 'chart' },
            { resultId: 'r4', tool: 'screenshot', title: 'screenshot', at: '', turn: null, state: 'read', fields: [{ kind: 'image', name: '图.png', artifactId: 'art-9', version: 'v1' }] },
            { resultId: 'r5', tool: 'search', title: 'search', at: '', turn: null, state: 'read', fields: [{ kind: 'link', label: '文档', host: 'example.com', url: 'https://example.com/x' }] },
            { resultId: 'r6', tool: 'stats', title: 'stats', at: '', turn: null, state: 'read', fields: [{ kind: 'table', columns: ['列A', '列B'], rows: [['a', 'b']] }] },
          ],
        },
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    const section = container.querySelector('[aria-label="工具结果"]')
    expect(section?.textContent).toContain('工具结果（6）')
    expect(section?.textContent).toContain('命令输出')
    // ADR-0314 review: a title equal to the tool name renders once — never「bash · bash」.
    expect(section?.textContent).not.toContain('bash · bash')
    expect(section?.textContent).toContain('未受理。')
    expect(section?.textContent).toContain('不支持的结果类型（chart）。')
    // Link renders as plain text with host (no click action); table renders its columns and cells.
    expect(section?.textContent).toContain('文档（example.com）')
    expect(section?.textContent).toContain('列A')
    expect(section?.textContent).toContain('b')
    await click(control(container, '打开图片产物 图.png'))
    const openCall = fetcher.mock.calls.find(([url]) => url === '/.sage/artifacts/open')
    expect(JSON.parse(String(openCall?.[1]?.body))).toEqual({ artifactId: 'art-9' })

    const unavailHost = document.createElement('div')
    document.body.append(unavailHost)
    const unavailRoot = createRoot(unavailHost)
    await act(async () => {
      unavailRoot.render(createElement(ToolResultsSection, {
        toolResults: { state: 'unavailable', reason: 'tool-results-provider-unavailable' },
      }))
    })
    cleanups.push(() => { act(() => unavailRoot.unmount()); unavailHost.remove() })
    expect(unavailHost.querySelector('[aria-label="工具结果"]')?.textContent)
      .toContain('工具结果暂时读不出来——不据此断言无结果。')
  })

  it('maps every known open failure to a sentence and never promises an unwired system-open path (ADR-0314 review)', async () => {
    const payload = desktopSessionPayload()
    const withCards = classifyDesktopState({
      ...payload,
      artifacts: {
        state: 'read',
        cards: [
          { artifactId: 'art-o', name: 'report.docx', kind: 'office', bytes: 10, state: 'ready' },
          { artifactId: 'art-b', name: 'archive.zip', kind: 'binary', bytes: 10, state: 'ready' },
        ],
        preview: { state: 'failed', artifactId: 'art-o', name: 'report.docx', code: 'artifact-too-large', retryable: true },
      },
    })
    const { container } = await mount(async () => withCards)
    await openRail(container)
    // The card labels state the honest fact and promise nothing unwired.
    expect(container.textContent).not.toContain('原格式预览尚未接通')
    expect(container.textContent).toContain('不支持预览')
    expect(container.textContent).not.toContain('系统应用')
    // The failed block speaks in a sentence; the raw code never reaches the user.
    expect(container.textContent).toContain('打开失败：文件超过预览上限，未读取')
    expect(container.textContent).not.toContain('artifact-too-large')
  })

  it('binds each terminal output page to its own row under late responses (ADR-0314 review)', async () => {
    const slow = deferred<Response>()
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/session/terminal-read') {
        const body = JSON.parse(String(init?.body)) as { terminalId: string }
        if (body.terminalId === 't-1') return slow.promise
        return Response.json({ state: 'read', text: 'B 输出', totalLines: 3, lineBegin: 0, lineEnd: 1, truncated: false })
      }
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const payload = desktopSessionPayload()
    const withTerminals = classifyDesktopState({
      ...payload,
      terminal: { state: 'read', reason: null, terminals: [
        { terminalId: 't-1', name: '慢', type: 'shell', status: { kind: 'running' } },
        { terminalId: 't-2', name: '快', type: 'shell', status: { kind: 'running' } },
      ] },
    })
    const { container } = await mount(async () => withTerminals)
    await openRail(container)
    await click(control(container, '打开输出 慢'))
    await click(control(container, '打开输出 快'))
    expect(container.textContent).toContain('B 输出')
    // The slow page for t-1 lands late — it must never render under t-2's open state.
    await act(async () => { slow.resolve(Response.json({ state: 'read', text: 'A 输出', totalLines: 9, lineBegin: 0, lineEnd: 1, truncated: false })) })
    expect(container.textContent).toContain('B 输出')
    expect(container.textContent).not.toContain('A 输出')

    // A route-named read refusal passes through with its own code (review fix: no flattening).
    const refuse = vi.fn(async (url: string) => url === '/.sage/session/terminal-read'
      ? Response.json({ state: 'unavailable', code: 'terminal-no-session' })
      : ack())
    vi.stubGlobal('fetch', refuse)
    await act(async () => { container.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!.click() })
    const second = await mount(async () => withTerminals)
    await openRail(second.container)
    await act(async () => { second.container.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!.click() })
    await click(control(second.container, '打开输出 慢'))
    expect(second.container.textContent).toContain('输出未受理。')
  })

  it('does not clear a new-context draft or display a previous request receipt after reader replacement', async () => {
    const pending = deferred<Response>()
    vi.stubGlobal('fetch', () => pending.promise)
    const { container, render } = await mount(async () => snapshot())
    write(container, '旧上下文文本')
    await click(control(container, '发送任务'))
    await render(async () => blocked)
    const input = write(container, '新上下文草稿')
    await act(async () => { pending.resolve(ack()) })
    expect(input.value).toBe('新上下文草稿')
    expect(container.querySelector('[data-desktop-read="blocked"]')).not.toBeNull()
    expect(container.textContent).not.toContain('已进入收件箱')
  })

  it('shows stopped/resumed state only after the follow-up projection, not from the receipt alone', async () => {
    const payload = desktopSessionPayload()
    const executing = classifyDesktopState({ ...payload, sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null } })
    const paused = classifyDesktopState({ ...payload, sessionChannel: { ...payload.sessionChannel, execution: 'idle', paused: true } })
    const follow = deferred<DesktopRead>()
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(executing).mockReturnValueOnce(follow.promise).mockResolvedValue(paused)
    const paths: string[] = []
    vi.stubGlobal('fetch', async (url: string) => { paths.push(url); return Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], code: null }) })
    const { container } = await mount(read)
    await click(control(container, '停止生成'))
    expect(container.querySelector('[data-session-state="paused"]')).toBeNull()
    await act(async () => { follow.resolve(paused) })
    expect(container.querySelector('[data-session-state="paused"]')).not.toBeNull()
    expect(control(container, '继续会话')).not.toBeNull()
    // ADR-0298: the live-stream subscription rides alongside; the command path is the assertion.
    expect(paths.filter((path) => path !== '/.sage/session/stream')).toEqual(['/.sage/session/stop'])
  })

  it('decouples stop from streamBroken/inFlight/uncertain and auto-resumes empty paused send (P0-1)', async () => {
    const payload = desktopSessionPayload()
    const brokenExecuting = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null, streamBroken: true },
    })
    expect(brokenExecuting.kind === 'read' ? brokenExecuting.session?.canSubmit : null).toBe(false)
    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      seen.push(url)
      if (url === '/.sage/session/stop') return Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], code: null })
      if (url === '/.sage/session/resume') return Response.json({ state: 'resumed', paused: false, drained: [], consumed: [], code: null })
      return ack()
    })
    const stopDirect = await submitDesktopSession(brokenExecuting.kind === 'read' ? brokenExecuting.session! : null, { kind: 'stop' })
    expect(stopDirect).toEqual({ kind: 'settled', action: 'stop', interrupted: false })

    const mountedStop = await mount(async () => brokenExecuting)
    await click(control(mountedStop.container, '停止生成'))
    expect(seen).toContain('/.sage/session/stop')
    expect(mountedStop.container.textContent).not.toContain('连接刚断开，本次没发出去')

    // Controller-level stop works even when a send is in flight or the matter is uncertain.
    const slowSend = deferred<Response>()
    let stopCalls = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/.sage/session/send') return slowSend.promise
      if (url === '/.sage/session/stop') {
        stopCalls += 1
        return Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], code: null })
      }
      return Response.json({ state: 'unavailable' })
    })
    let ctrl!: ReturnType<typeof useDesktopSession>
    let probeRead = snapshot()
    const readProbe = async () => probeRead
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    function Probe() {
      ctrl = useDesktopSession(readProbe)
      return null
    }
    await act(async () => { root.render(createElement(Probe)) })
    cleanups.push(() => { act(() => root.unmount()); host.remove() })
    await act(async () => { ctrl.changeDraft('挂起的请求') })
    let sendPromise!: Promise<void>
    await act(async () => {
      sendPromise = ctrl.actOnSession('send')
      await Promise.resolve()
    })
    await act(async () => { await ctrl.actOnSession('stop') })
    expect(stopCalls).toBe(1)
    await act(async () => {
      slowSend.resolve(Response.json({ state: 'refused', code: 'protected-effect-outcome-unknown' }))
      await sendPromise
    })
    expect(ctrl.uncertain).toBe(true)
    probeRead = brokenExecuting
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    await act(async () => { await ctrl.actOnSession('stop') })
    expect(stopCalls).toBe(2)
    expect(ctrl.uncertain).toBe(false)
    expect(ctrl.notice).not.toContain('连接刚断开，本次没发出去')

    // Auto-resume before send when paused with empty pending queue.
    const pausedEmpty = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'idle', paused: true, pending: [] },
    })
    const sendSeq: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      sendSeq.push(url)
      if (url === '/.sage/session/resume') return Response.json({ state: 'resumed', paused: false, drained: [], consumed: [], code: null })
      return ack()
    })
    const readPaused = async () => pausedEmpty
    let pausedCtrl!: ReturnType<typeof useDesktopSession>
    const pausedHost = document.createElement('div')
    document.body.append(pausedHost)
    const pausedRoot = createRoot(pausedHost)
    function PausedProbe() {
      pausedCtrl = useDesktopSession(readPaused)
      return null
    }
    await act(async () => { pausedRoot.render(createElement(PausedProbe)) })
    cleanups.push(() => { act(() => pausedRoot.unmount()); pausedHost.remove() })
    await act(async () => { pausedCtrl.changeDraft('暂停后继续发送') })
    await act(async () => { await pausedCtrl.actOnSession('send') })
    expect(sendSeq.filter((url) => url !== '/.sage/session/stream')).toEqual(['/.sage/session/resume', '/.sage/session/send'])
  })

  it('uses 30s session operation timeout and reconciles awaiting-evidence / turn-running uncertainty (P0-2)', async () => {
    expect(SAGE_REQUEST_TIMEOUT_MS).toBe(5_000)
    expect(SAGE_SESSION_OPERATION_TIMEOUT_MS).toBe(30_000)
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    vi.stubGlobal('fetch', async () => ack())
    const s = snapshot()
    if (s.kind !== 'read' || s.session === undefined) throw new Error('expected session')
    await submitDesktopSession(s.session, { kind: 'send', text: '检查超时' })
    expect(timeoutSpy).toHaveBeenCalledWith(30_000)
    timeoutSpy.mockRestore()

    const payload = desktopSessionPayload()
    let current = snapshot()
    let attemptEvidence: 'awaiting-evidence' | 'turn-running' = 'awaiting-evidence'
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/.sage/session/attempt-status') {
        return Response.json({
          state: 'read', matterRef: 'matter:one', last: null,
          active: { attemptId: 'att:1', requestId: 'req:1', dispatchUnknown: true, evidence: attemptEvidence },
        })
      }
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return Response.json({ state: 'refused', code: 'protected-effect-outcome-unknown' })
    })
    let ctrl!: ReturnType<typeof useDesktopSession>
    const readCurrent = async () => current
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    function Probe() {
      ctrl = useDesktopSession(readCurrent)
      return null
    }
    await act(async () => { root.render(createElement(Probe)) })
    cleanups.push(() => { act(() => root.unmount()); host.remove() })
    await act(async () => { ctrl.changeDraft('核对中请求') })
    await act(async () => { await ctrl.actOnSession('send') })
    expect(ctrl.uncertain).toBe(true)

    // Still locked after 1st awaiting-evidence poll when snapshot unchanged/non-executing.
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    expect(ctrl.uncertain).toBe(true)

    // Unlocks after 2 consecutive awaiting-evidence polls while idle and unchanged (D95-05).
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    expect(ctrl.uncertain).toBe(false)
    expect(ctrl.notice).toContain('已核对：未检测到运行中的生成，已解除发送锁定，可重新发送。')

    // Re-arms on unknown send and unlocks immediately when attempt-status reports turn-running.
    await act(async () => { await ctrl.actOnSession('send') })
    expect(ctrl.uncertain).toBe(true)
    attemptEvidence = 'turn-running'
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    expect(ctrl.uncertain).toBe(false)
    expect(ctrl.notice).toContain('已核对：会话正在执行，已恢复实时流式跟随。')

    // Also unlocks on awaiting-evidence when durable projection moves to executing.
    attemptEvidence = 'awaiting-evidence'
    await act(async () => { await ctrl.actOnSession('send') })
    expect(ctrl.uncertain).toBe(true)
    current = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null },
    })
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    expect(ctrl.uncertain).toBe(false)
  })

  // S08.reply.continued: resuming must produce a NEW assistant turn, not merely clear the paused
  // badge. The prior test stopped at the pause projection; this one follows the reply through.
  it('resumes on its own route and renders the new assistant turn', async () => {
    const payload = desktopSessionPayload()
    const paused = classifyDesktopState({ ...payload, sessionChannel: { ...payload.sessionChannel, execution: 'idle', paused: true } })
    const continued = classifyDesktopState({
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        execution: 'executing', lastTurnEnd: null, paused: false,
        transcript: [
          ...payload.sessionChannel.transcript,
          { role: 'user', text: '继续追问', source: 'history', at: '2026-10-05T00:00:05Z', attachments: [], messageRef: 'request:next' },
          { role: 'assistant', text: '续作回复', source: 'history', at: '2026-10-05T00:00:06Z', attachments: [] },
        ],
      },
    })
    // The projection only flips after the command lands: the surface must not invent the turn.
    let resumed = false
    const read = vi.fn<() => Promise<DesktopRead>>(async () => (resumed ? continued : paused))
    const paths: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      paths.push(url)
      if (url !== '/.sage/session/resume') return ack()
      resumed = true
      return Response.json({ state: 'resumed', paused: false, drained: [], consumed: [], code: null })
    })
    const { container } = await mount(read)
    expect(container.textContent).not.toContain('续作回复')
    await click(control(container, '继续会话'))
    // Resume rides its own route — never /send, never /stop.
    expect(paths.filter((path) => path !== '/.sage/session/stream')).toEqual(['/.sage/session/resume'])
    expect(container.textContent).toContain('继续追问')
    expect(container.textContent).toContain('续作回复')
  })

  it('polls an executing session without creating output or reissuing a command', async () => {
    vi.useFakeTimers()
    const payload = desktopSessionPayload()
    const executing = classifyDesktopState({ ...payload, sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null } })
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(executing).mockResolvedValue(blocked)
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const { container } = await mount(read)
    write(container, '轮询不擦的输入')
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(read).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[aria-label="当前会话"]')).toBeNull()
    expect(container.querySelector('textarea')?.value).toBe('轮询不擦的输入')
    // ADR-0298: the only permissible transport here is the live-stream subscription.
    expect(fetcher.mock.calls.filter(([url]) => url !== '/.sage/session/stream')).toEqual([])
  })

  it('keeps the rendered session and its stop control while a background poll is still in flight', async () => {
    vi.useFakeTimers()
    const payload = desktopSessionPayload()
    const executing = classifyDesktopState({ ...payload, sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null } })
    const follow = deferred<DesktopRead>()
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(executing).mockReturnValueOnce(follow.promise).mockResolvedValue(executing)
    vi.stubGlobal('fetch', vi.fn())
    const { container } = await mount(read)
    expect(container.querySelector('[aria-label="当前会话"]')).not.toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(read).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[aria-label="当前会话"]')).not.toBeNull()
    expect(container.querySelector('[data-session-state="executing"]')).not.toBeNull()
    expect(control(container, '停止生成')).not.toBeNull()
    await act(async () => { follow.resolve(executing) })
    expect(container.querySelector('[aria-label="当前会话"]')).not.toBeNull()
  })
})

describe('the review summary through the real state read (QDR.P16.review.summary, ADR-0383 D1/D2.6)', () => {
  /** No injected readState port: <DesktopPage /> mounts with its production `readDesktopState`,
   *  so the wire body rides the real client (`/.sage/state` → `classifyDesktopState` → the
   *  session view's turn-process footer) and only global fetch is stubbed. The other two mount reads (bootstrap,
   *  device preferences) are answered unavailable and never reach the review card. */
  async function mountProduction(): Promise<HTMLElement> {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(DesktopPage)) })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    return container
  }

  it('drives the real readDesktopState over a stubbed global fetch: the turn-process footer carries the turn facts and an all-null turnProcess carries none (QDR.P16.review.summary)', async () => {
    const payload = desktopSessionPayload()
    let wire: unknown = {
      ...payload,
      sessionChannel: { ...payload.sessionChannel, turnProcess: { durationMs: 12000, endedAt: 1760000000000, iterations: 3, fileWrites: [] } },
      runMonitor: { state: 'read', steps: { state: 'idle', lastTurnEnd: 'completed', observedRecords: 4, reason: null }, axes: [] },
    }
    const fetcher = vi.fn(async (url: string) => url === '/.sage/state'
      ? Response.json(wire)
      : Response.json({ state: 'unavailable', code: 'w1-stub-unwired' }))
    vi.stubGlobal('fetch', fetcher)
    // Positive: the wire body reaches the review card through the real read client.
    const positive = await mountProduction()
    expect(fetcher.mock.calls.filter(([url]) => url === '/.sage/state')).toHaveLength(1)
    // Phase B unifies turn facts in SessionTurnStatus inside the conversation stream.
    const status = positive.querySelector('.session-turn-status')
    expect(status).not.toBeNull()
    expect(status?.textContent).toContain('用时 12 秒')
    expect(status?.textContent).toContain('3 步')
    // Negative control: an all-null turnProcess renders no facts, never invented ones.
    wire = payload
    const emptyTurn = await mountProduction()
    const emptyStatus = emptyTurn.querySelector('.session-turn-status')
    expect(emptyStatus?.textContent ?? '').not.toContain('用时 12 秒')
    expect(emptyStatus?.textContent ?? '').not.toContain('3 步')
  })

  it('drives the real readDesktopState and clarification answer route for waiting, custom answer, and submitted receipts with negative control (QDR.S02.clarification.waiting / custom / submitted)', async () => {
    const payload = desktopSessionPayload()
    let wire: unknown = {
      ...payload,
      sessionClarifications: {
        state: 'read',
        code: null,
        pending: [{
          requestId: 'clar:live',
          questions: [{
            questionId: 'q1',
            question: '这次优先验证哪一部分？',
            header: '范围确认',
            detail: '仅影响当前回合',
            options: [
              { label: '小型示例', description: '最小闭环' },
              { label: '完整流程', description: '端到端' },
            ],
            multiSelect: false,
            intentKind: null,
            approveLabel: '确认选择',
          }],
          run: { runSeq: 1, turn: 1 },
          raisedAt: '2026-10-25T00:00:00Z',
        }],
        deferred: [],
        receipts: [{
          requestId: 'clar:0',
          state: 'effective',
          submittedAt: '2026-10-25T00:00:00Z',
          code: null,
          verifyOnly: false,
        }],
      },
    }
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/state') return Response.json(wire)
      if (url === '/.sage/session/clarification-answer') {
        return Response.json({ state: 'recorded', receipt: { requestId: 'clar:live', state: 'accepted', submittedAt: '2026-10-25T00:00:01Z', code: null, verifyOnly: false } })
      }
      return Response.json({ state: 'unavailable', code: 'w6-stub-unwired' })
    })
    vi.stubGlobal('fetch', fetcher)

    const positive = await mountProduction()
    const dock = positive.querySelector('.sage-action-dock.sage-clarification-card')
    expect(dock).not.toBeNull()
    expect(dock?.textContent).toContain('这次优先验证哪一部分？')
    expect(positive.querySelector('.sage-receipt-line[data-request-id="clar:0"]')?.textContent).toContain('已回答 · 答案已随请求发送')

    const customArea = positive.querySelector<HTMLTextAreaElement>('textarea[aria-label="补充说明 这次优先验证哪一部分？"]')!
    expect(customArea).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(customArea, '  先完成小型示例  ')
    await act(async () => { customArea.dispatchEvent(new Event('input', { bubbles: true })) })
    await click(control(positive, '确认选择'))

    const postCall = fetcher.mock.calls.find(([url]) => url === '/.sage/session/clarification-answer')
    expect(postCall).toBeDefined()
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
      matterRef: 'matter:one',
      requestId: 'clar:live',
      answers: [{ questionId: 'q1', selected: [], custom: '先完成小型示例' }],
    })

    // Negative control: when sessionClarifications is empty/unavailable, no clarification card or dock renders.
    wire = { ...payload, sessionClarifications: { state: 'read', code: null, pending: [], deferred: [], receipts: [] } }
    const negative = await mountProduction()
    expect(negative.querySelector('.clarifications-section')).toBeNull()
    expect(negative.querySelector('.sage-action-dock')).toBeNull()
  })

  it('renders completed reply actions and suggestion chips on a completed turn and omits them while executing (QDR.M01.reply.actions)', async () => {
    const payload = desktopSessionPayload()
    let wire: unknown = payload
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/.sage/state'
      ? Response.json(wire)
      : Response.json({ state: 'unavailable', code: 'w6-stub-unwired' })))

    const completed = await mountProduction()
    const actions = completed.querySelector('.reply-actions')
    expect(actions).not.toBeNull()
    expect(control(completed, '复制回复')).toBeDefined()
    expect(control(completed, '评价回复')).toBeDefined()
    expect(control(completed, '从回复新建侧聊')).toBeDefined()
    expect(control(completed, '更多回复操作')).toBeDefined()

    await click(control(completed, '更多回复操作'))
    const menuEl = completed.querySelector('[aria-label="更多回复操作菜单"]')
    expect(menuEl?.textContent).toContain('反馈此回复')
    const feedbackItem = Array.from(menuEl?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? []).find((b) => b.textContent?.includes('反馈此回复'))!
    await click(feedbackItem)
    expect(completed.textContent).toContain('反馈未提交：当前版本未接入该能力。')

    // 伪建议 chip 已按 Figma 对齐删除（2026-11-12 composer 重构）；回复操作菜单保留为真实后续动作入口。
    expect(completed.querySelector('.suggestion-chips')).toBeNull()

    // Negative control: while executing, reply actions do not render.
    wire = {
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null },
    }
    const running = await mountProduction()
    expect(running.querySelector('.reply-actions')).toBeNull()
  })

  it('keeps message-anchor engineering coordinates out of the ordinary session UI (B4-01)', async () => {
    const payload = desktopSessionPayload()
    const fetcher = vi.fn(async (url: string) => url === '/.sage/state'
      ? Response.json(payload)
      : Response.json({ state: 'unavailable', code: 'w6-stub-unwired' }))
    vi.stubGlobal('fetch', fetcher)

    const container = await mountProduction()
    const session = container.querySelector('.session-page')
    expect(session).not.toBeNull()
    // The trigger and its float preview are gone from the ordinary session.
    expect(session?.querySelector('.message-anchor')).toBeNull()
    expect(session?.querySelector('#message-anchor-preview')).toBeNull()
    expect(session?.textContent).not.toContain('锚点')
    // The transcript itself still renders: the removal targeted coordinates, not messages.
    expect(session?.querySelector('.user-message')).not.toBeNull()
    // Nothing on mount asks the service for anchors; the route stays reachable for developer mode.
    expect(fetcher.mock.calls.filter(([url]) => url === '/.sage/session/anchors')).toHaveLength(0)
  })

  it('removes the top-bar terminal entry and keeps the session-area integrated terminal read-only roster (Q3-03, QDR.P14.terminal.entry)', async () => {
    const payload = {
      ...desktopSessionPayload(),
      terminal: {
        state: 'read',
        reason: null,
        terminals: [{ terminalId: 'term:1', name: 'build', type: 'shell', status: { kind: 'running' } }],
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/.sage/state'
      ? Response.json(payload)
      : Response.json({ state: 'unavailable', code: 'w6-stub-unwired' })))

    const container = await mountProduction()
    await openRail(container)
    await act(async () => { container.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!.click() })
    expect(container.querySelector('button[aria-label="终端"]')).toBeNull()
    const terminal = container.querySelector<HTMLElement>('section[aria-label="集成终端"]')
    expect(terminal).not.toBeNull()
    expect(terminal?.querySelector('.session-drawer-body')).not.toBeNull()
    expect(terminal?.textContent).toContain('build · shell')
    expect(terminal?.textContent).toContain('运行中')
  })

  it('drives the real readDesktopState over stubbed global fetch for session running, file writing, completed reply, changes summary, diff review, edit expanded, HTML artifact card, HTML preview, and interrupted/continued turns with negative controls (QDR.S01.session.running / QDR.M01.reply.completed / QDR.M02.file.writing / QDR.A02.output.html / QDR.A01.changes.created / QDR.P14.preview.html / QDR.A01.diff.created / QDR.M02.edit.expanded / QDR.A01.diff.modified / QDR.S08.reply.interrupted / QDR.S08.reply.continued)', async () => {
    const payload = desktopSessionPayload()

    // 1. QDR.S01.session.running & QDR.M02.file.writing (executing + running write row)
    let wire: unknown = {
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        execution: 'executing',
        lastTurnEnd: null,
        turnProcess: {
          durationMs: null,
          endedAt: null,
          iterations: 1,
          fileWrites: [{ name: 'write', file: 'demo.html', state: 'running', durationMs: null, added: null, removed: null, hunks: [] }],
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/.sage/state') return Response.json(wire)
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return Response.json({ state: 'unavailable', code: 'stub-unwired' })
    }))
    const runningContainer = await mountProduction()
    expect(runningContainer.querySelector('[data-session-state="executing"]')?.textContent).toBe('正在执行')
    expect(runningContainer.querySelector('.session-turn-status[data-status="running"]')?.textContent).toContain('正在生成文件：demo.html')
    expect(runningContainer.querySelector('.session-turn-status[data-status="complete"]')).toBeNull()

    // 2. QDR.M01.reply.completed + QDR.A01.changes.created + QDR.A01.diff.created + QDR.M02.edit.expanded + QDR.A01.diff.modified + QDR.A02.output.html + QDR.P14.preview.html
    wire = {
      ...payload,
      sessionChannel: {
        ...payload.sessionChannel,
        execution: 'idle',
        lastTurnEnd: 'completed',
        turnProcess: {
          durationMs: 12000,
          endedAt: 1760000000000,
          iterations: 4,
          fileWrites: [
            {
              name: 'write',
              file: 'demo.html',
              state: 'done',
              durationMs: 2000,
              added: 67,
              removed: 0,
              hunks: [{ old: null, new: '<!doctype html>\n<h1>纸飞机清单</h1>' }],
            },
            {
              name: 'edit',
              file: 'demo.html',
              state: 'done',
              durationMs: 1000,
              added: 4,
              removed: 4,
              hunks: [{ old: '<h1>纸飞机清单</h1>', new: '<h1>今日纸飞机</h1>' }],
            },
          ],
        },
      },
      artifacts: {
        state: 'read',
        cards: [{
          artifactId: 'artifact:demo',
          name: 'demo.html',
          kind: 'html',
          bytes: 2048,
          state: 'ready',
          source: 'changes-observed',
          observedAt: '2026-10-25T00:00:00Z',
          version: 'v1',
        }],
        preview: {
          state: 'ready',
          artifactId: 'artifact:demo',
          name: 'demo.html',
          kind: 'html',
          version: 'v1',
          expanded: false,
          window: false,
        },
      },
    }
    const openFetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/state') return Response.json(wire)
      if (url === '/.sage/artifacts/open') {
        return Response.json({ state: 'opened', preview: (wire as { artifacts: { preview: unknown } }).artifacts.preview })
      }
      return Response.json({ state: 'unavailable', code: 'stub-unwired' })
    })
    vi.stubGlobal('fetch', openFetcher)
    const completedContainer = await mountProduction()
    const doneStatus = completedContainer.querySelector('.session-turn-status[data-status="complete"]')!
    expect(doneStatus.textContent).toContain('已完成')
    expect(doneStatus.textContent).toContain('用时 12 秒')
    expect(doneStatus.textContent).toContain('4 步')
    await click(doneStatus.querySelector('details.session-turn-steps > summary') as HTMLElement)
    const stepRows = [...doneStatus.querySelectorAll('.session-step-row')]
    expect(stepRows).toHaveLength(2)
    expect(stepRows[0]?.textContent).toContain('生成文件')
    expect(stepRows[0]?.textContent).toContain('demo.html')
    expect(stepRows[1]?.textContent).toContain('修改文件')
    expect(stepRows[1]?.textContent).toContain('demo.html')
    for (const row of stepRows) {
      await click(row.querySelector('[data-tech-detail="true"] summary') as HTMLElement)
    }
    const diffNews = Array.from(completedContainer.querySelectorAll('.diff-new')).map((node) => node.textContent)
    expect(diffNews[0]).toContain('+ <h1>纸飞机清单</h1>')
    expect(completedContainer.querySelector('.diff-old')?.textContent).toContain('- <h1>纸飞机清单</h1>')
    expect(diffNews[1]).toContain('+ <h1>今日纸飞机</h1>')
    expect(completedContainer.querySelector('.artifact-name')?.textContent).toBe('demo.html')
    expect(completedContainer.querySelector('.session-layout.preview-open')).not.toBeNull()
    expect(completedContainer.querySelector('[data-artifact-preview="ready"]')?.textContent).toContain('demo.html')
    await click(control(completedContainer, '面板打开 demo.html'))
    expect(openFetcher.mock.calls.some(([url]) => url === '/.sage/artifacts/open')).toBe(true)

    // 3. QDR.S08.reply.interrupted & QDR.S08.reply.continued over POST /.sage/session/stop & POST /.sage/session/resume
    let pausedState = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/.sage/state') {
        return Response.json(pausedState
          ? {
            ...payload,
            sessionChannel: { ...payload.sessionChannel, execution: 'idle', lastTurnEnd: 'aborted', paused: true },
          }
          : {
            ...payload,
            sessionChannel: {
              ...payload.sessionChannel,
              execution: 'idle',
              lastTurnEnd: 'completed',
              paused: false,
              transcript: [
                ...payload.sessionChannel.transcript,
                { role: 'user', text: '继续生成后三段', source: 'history', at: '2026-10-25T00:00:05Z', attachments: [], messageRef: 'req:2' },
                { role: 'assistant', text: '已继续完成剩余内容', source: 'history', at: '2026-10-25T00:00:06Z', attachments: [] },
              ],
            },
          })
      }
      if (url === '/.sage/session/resume') {
        pausedState = false
        return Response.json({ state: 'resumed', paused: false, drained: [], consumed: [], code: null })
      }
      return Response.json({ state: 'unavailable', code: 'stub-unwired' })
    }))
    const interruptedContainer = await mountProduction()
    expect(interruptedContainer.querySelector('[data-session-state="paused"]')?.textContent).toBe('已暂停')
    expect(interruptedContainer.textContent).not.toContain('已继续完成剩余内容')
    await click(control(interruptedContainer, '继续会话'))
    expect(interruptedContainer.textContent).toContain('继续生成后三段')
    expect(interruptedContainer.textContent).toContain('已继续完成剩余内容')
  })
  it('carries approval lapsed and receipts through classifyDesktopState, moves completed receipts out of .session-pending, and surfaces partial receipt warnings without dropping valid pending cards (Contract §5 A3-A4, §8.1)', async () => {
    const payload = desktopSessionPayload()
    // 1. Legacy payload without lapsed/receipts stays valid
    const legacy = classifyDesktopState({
      ...payload,
      sessionApprovals: {
        state: 'read', code: null,
        pending: [{ requestId: 'approval:legacy', toolName: 'run_shell', reason: '旧载荷', withdrawable: false }],
      },
    })
    const mLegacy = await mount(async () => legacy)
    expect(mLegacy.container.querySelector('[data-composer-dock="active"] .sage-action-dock.sage-approval-card')?.getAttribute('data-approval-tool')).toBe('run_shell')

    // 2. Malformed receipts/lapsed alongside valid pending card keeps pending card in Action Dock and shows partial warning
    const malformed = classifyDesktopState({
      ...payload,
      sessionApprovals: {
        state: 'read', code: null,
        pending: [{ requestId: 'approval:live', toolName: 'write_file', reason: '写入配置', withdrawable: true }],
        lapsed: [{ requestId: 'bad' }],
        receipts: 'not-an-array',
      },
    })
    const mMalformed = await mount(async () => malformed)
    const pendingBox = mMalformed.container.querySelector('[data-composer-dock="active"] .sage-action-dock.sage-approval-card')
    expect(pendingBox?.getAttribute('data-approval-tool')).toBe('write_file')
    expect(pendingBox?.querySelector('[data-approval-warning]')?.textContent).toBe('部分确认记录暂时无法显示。当前可处理的请求仍保留。')
    expect(pendingBox?.querySelector('[data-approval-warning]')?.getAttribute('data-approval-warning')).toContain('lapsed-item-malformed')

    // 3. Once pending is empty and only receipts/cold-lapsed remain, composer stays unhijacked and facts stay read-only in conversation
    const settled = classifyDesktopState({
      ...payload,
      sessionApprovals: {
        state: 'read', code: null,
        pending: [],
        lapsed: [{ requestId: 'approval:l1', toolName: 'rm_file', reason: null, withdrawable: false, lapse: 'stopped' }],
        receipts: [
          { requestId: 'approval:r1', state: 'accepted', outcome: 'allowed-once', submittedAt: '2026-11-06T00:00:00Z', code: null, verifyOnly: false },
          { requestId: 'approval:r2', state: 'effective', outcome: 'rejected', submittedAt: '2026-11-06T00:00:01Z', code: null, verifyOnly: false },
        ],
      },
    })
    const mSettled = await mount(async () => settled)
    expect(mSettled.container.querySelector('.sage-action-dock')).toBeNull()
    const historyBox = mSettled.container.querySelector('.conversation .approvals-section')
    expect(historyBox).not.toBeNull()
    expect(historyBox?.textContent).toContain('已失效（会话暂停）')
    expect(historyBox?.querySelector('button')).toBeNull()
    expect(mSettled.container.querySelector('.message-scroll .sage-receipt-line[data-request-id="approval:r1"]')?.textContent).toContain('允许这一次 · 已执行')
    expect(mSettled.container.querySelector('.message-scroll .sage-receipt-line[data-request-id="approval:r2"]')?.textContent).toContain('不允许 · 已记录')
  })

  it('renders a heading for deferred-only clarifications and keeps unknown/effective clarification receipts distinct in unified nodes (Contract §5 B)', async () => {
    const payload = desktopSessionPayload()
    const state = classifyDesktopState({
      ...payload,
      sessionClarifications: {
        state: 'read', code: null,
        pending: [],
        deferred: [{
          requestId: 'clar:def',
          questions: [{ questionId: 'q1', question: '恢复后请确认部署目录', header: null, detail: null, options: [{ label: '默认', description: null }], multiSelect: false, intentKind: null, approveLabel: null }],
          run: null, raisedAt: '2026-11-06T00:00:00Z', reason: 'stopped',
        }],
        receipts: [
          { requestId: 'clar:ok', state: 'effective', submittedAt: '2026-11-06T00:00:01Z', code: null, verifyOnly: false },
          { requestId: 'clar:unk', state: 'unknown', submittedAt: '2026-11-06T00:00:02Z', code: null, verifyOnly: true },
        ],
      },
    })
    const { container } = await mount(async () => state)
    const section = container.querySelector('.clarifications-section')
    expect(section?.textContent).toContain('暂缓的澄清（1）')
    expect(container.querySelector('.message-scroll .sage-receipt-line[data-request-id="clar:ok"]')?.textContent).toContain('已回答 · 答案已随请求发送')
    expect(container.querySelector('.message-scroll .sage-receipt-line[data-request-id="clar:unk"]')?.textContent).toContain('澄清结果未知（已记录，待核对，不自动重试）')
  })
})
