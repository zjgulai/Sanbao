/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopBootstrapRead } from '../../src/product/app/desktop/client/client.js'
import { ComposerExpertChip } from '../../src/product/app/desktop/composer/composer-context-extras.js'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { EnterprisePane } from '../../src/product/app/desktop/settings/enterprise-pane.js'
import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import {
  attentionBadgeForMatter,
  SidebarAttention,
  type DesktopAttentionSummary,
} from '../../src/product/app/desktop/ui/sidebar-attention.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []

const signedInBootstrap = async (): Promise<DesktopBootstrapRead> => ({
  kind: 'read',
  state: { runtime: 'ready', auth: 'signed-in', theme: 'system', density: 'comfortable', trialActive: false },
})

const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({
  kind: 'unavailable',
  code: null,
})

const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(element)
  })
  cleanups.push(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  return container
}

async function mountDesktop(readBootstrap = unavailableBootstrap): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, {
      readBootstrap,
      preferencesController: inertPreferencesController,
    }))
  })
  cleanups.push(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  return container
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(node: HTMLElement): Promise<void> {
  await act(async () => {
    node.click()
  })
}

function control(container: HTMLElement, label: string): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}

function composerControl(container: HTMLElement, label: string): HTMLButtonElement {
  const scope = container.querySelector<HTMLElement>('.home-composer') ?? container
  const button = scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `composer control ${label}`).not.toBeNull()
  return button!
}

async function typeDraft(container: HTMLElement, text: string): Promise<HTMLTextAreaElement> {
  const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.unstubAllGlobals()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
})

describe('CUX-15 (B5) frontend: sidebar 等你处理 n, matter badges, deep-link Dock focus, and A12 copy', () => {
  it('hides SidebarAttention at total=0 and renders ordered badges when items exist', async () => {
    const emptyHost = mountElement(createElement(SidebarAttention, {
      summary: {
        state: 'read',
        total: 0,
        counts: { approval: 0, clarification: 0, failed: 0 },
        items: [],
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
      onSelectItem: () => undefined,
    }))
    expect(emptyHost.querySelector('.sidebar-attention')).toBeNull()
    expect(mountElement(createElement(SidebarAttention, {
      summary: null,
      onSelectItem: () => undefined,
    })).querySelector('.sidebar-attention')).toBeNull()

    const summary: DesktopAttentionSummary = {
      state: 'read',
      total: 3,
      counts: { approval: 1, clarification: 1, failed: 1 },
      items: [
        {
          kind: 'approval',
          matterRef: 'matter:a',
          matterTitle: '库存写回审批',
          requestId: 'appr-1',
          label: 'write_file · orders.csv',
          updatedAt: '2026-12-02T01:00:00.000Z',
        },
        {
          kind: 'clarification',
          matterRef: 'matter:b',
          matterTitle: '国家范围确认',
          requestId: 'clar-1',
          label: '选择站点',
          updatedAt: '2026-12-02T02:00:00.000Z',
        },
        {
          kind: 'failed',
          matterRef: 'matter:c',
          matterTitle: '竞品抓取任务',
          requestId: null,
          label: '回合被中断',
          updatedAt: '2026-12-02T03:00:00.000Z',
        },
      ],
      updatedAt: '2026-12-02T03:01:00.000Z',
    }
    const onSelect = vi.fn()
    const populatedHost = mountElement(createElement(SidebarAttention, { summary, onSelectItem: onSelect }))
    expect(populatedHost.querySelector('.sidebar-attention')).not.toBeNull()
    expect(populatedHost.querySelector('.sidebar-attention-header .sidebar-badge')?.textContent).toBe('3')
    expect(populatedHost.querySelector('.sidebar-attention-header')?.getAttribute('aria-label')).toBe('等你处理 3 项')
    expect(populatedHost.querySelector('.sidebar-attention-header')?.getAttribute('aria-controls')).toBe('sidebar-attention-list')
    expect(populatedHost.querySelector('#sidebar-attention-list')).not.toBeNull()
    const rows = [...populatedHost.querySelectorAll<HTMLButtonElement>('.sidebar-attention-item')]
    expect(rows.map((row) => row.getAttribute('data-attention-kind'))).toEqual(['approval', 'clarification', 'failed'])
    expect(rows[0]!.getAttribute('role')).not.toBe('listitem')
    expect(rows[0]!.closest('[role="listitem"]')).not.toBeNull()
    expect(rows[0]!.textContent).toContain('待确认')
    expect(rows[1]!.textContent).toContain('待回答')
    expect(rows[2]!.textContent).toContain('没有完成')

    expect(attentionBadgeForMatter(summary, 'matter:a')).toEqual({ kind: 'approval', label: '待确认' })
    expect(attentionBadgeForMatter(summary, 'matter:b')).toEqual({ kind: 'clarification', label: '待回答' })
    expect(attentionBadgeForMatter(summary, 'matter:c')).toEqual({ kind: 'failed', label: '没有完成' })
    expect(attentionBadgeForMatter(summary, 'matter:none')).toBeNull()

    await click(rows[0]!)
    expect(onSelect).toHaveBeenCalledWith(summary.items[0])
  })

  it('returns focus to the header when the focused row disappears from a refresh', async () => {
    const item = (matterRef: string) => ({
      kind: 'approval' as const, matterRef, matterTitle: matterRef, requestId: null,
      label: '等待确认', updatedAt: '2026-12-02T03:00:00.000Z',
    })
    const twoItems: DesktopAttentionSummary = {
      state: 'read', total: 2, counts: { approval: 2, clarification: 0, failed: 0 },
      items: [item('matter:a'), item('matter:b')], updatedAt: '2026-12-02T03:01:00.000Z',
    }
    const oneItem: DesktopAttentionSummary = { ...twoItems, total: 1, counts: { approval: 1, clarification: 0, failed: 0 }, items: [item('matter:a')] }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => root.render(createElement(SidebarAttention, { summary: twoItems, onSelectItem: () => undefined })))
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    const second = container.querySelectorAll<HTMLButtonElement>('.sidebar-attention-item')[1]!
    act(() => { second.focus() })
    expect(document.activeElement).toBe(second)
    act(() => root.render(createElement(SidebarAttention, { summary: oneItem, onSelectItem: () => undefined })))
    expect(document.activeElement).toBe(container.querySelector('.sidebar-attention-header'))
  })

  it('moves focus to the fallback when the whole section drops to zero', () => {
    const one = {
      state: 'read' as const, total: 1, counts: { approval: 1, clarification: 0, failed: 0 },
      items: [{ kind: 'approval' as const, matterRef: 'matter:a', matterTitle: 'matter:a', requestId: null, label: '等待确认', updatedAt: '2026-12-02T03:00:00.000Z' }],
      updatedAt: '2026-12-02T03:01:00.000Z',
    }
    const zero = { ...one, total: 0, counts: { approval: 0, clarification: 0, failed: 0 }, items: [] }
    const fallback = document.createElement('button')
    fallback.setAttribute('data-sidebar-attention-fallback', '')
    document.body.append(fallback)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => root.render(createElement(SidebarAttention, { summary: one, onSelectItem: () => undefined })))
    cleanups.push(() => { act(() => root.unmount()); container.remove(); fallback.remove() })
    act(() => { container.querySelector<HTMLButtonElement>('.sidebar-attention-item')!.focus() })
    act(() => root.render(createElement(SidebarAttention, { summary: zero, onSelectItem: () => undefined })))
    expect(document.activeElement).toBe(fallback)
  })

  it('switches matter and scrolls/focuses .sage-action-dock on sidebar click and sage:attention-deeplink event', async () => {
    const scrollIntoView = vi.fn()
    const proto = HTMLElement.prototype as { scrollIntoView?: (arg?: unknown) => void }
    const origScroll = proto.scrollIntoView
    proto.scrollIntoView = scrollIntoView
    cleanups.push(() => {
      if (origScroll === undefined) delete proto.scrollIntoView
      else proto.scrollIntoView = origScroll
    })

    const base = desktopSessionPayload()
    const otherMatterRef = 'matter:other'
    const targetMatterRef = base.activeContext.matterId
    let selectedMatter = otherMatterRef
    let gen = base.activeContext.contextGeneration

    const matterList = {
      state: 'read' as const,
      code: null,
      items: [
        {
          itemId: otherMatterRef,
          matterRef: otherMatterRef,
          workspaceTitle: '工作区一',
          title: '普通运行任务',
          partition: 'in-progress' as const,
          triggers: [],
          acceptanceCandidateCount: 0,
          lifecycle: 'active' as const,
          updatedAt: '2026-12-02T01:00:00Z',
        },
        {
          itemId: targetMatterRef,
          matterRef: targetMatterRef,
          workspaceTitle: '工作区一',
          title: '高风险写回审批',
          partition: 'action' as const,
          triggers: [],
          acceptanceCandidateCount: 0,
          lifecycle: 'active' as const,
          updatedAt: '2026-12-02T02:00:00Z',
        },
      ],
      counts: { action: 1, inProgress: 1, acceptance: 0 },
    }

    const attentionPayload: DesktopAttentionSummary = {
      state: 'read',
      total: 1,
      counts: { approval: 1, clarification: 0, failed: 0 },
      items: [{
        kind: 'approval',
        matterRef: targetMatterRef,
        matterTitle: '高风险写回审批',
        requestId: 'appr-deep-1',
        label: '修改 orders.csv',
        updatedAt: '2026-12-02T02:00:00.000Z',
      }],
      updatedAt: '2026-12-02T02:00:01.000Z',
    }

    const stateForCurrentMatter = () => ({
      ...base,
      activeContext: { ...base.activeContext, matterId: selectedMatter, contextGeneration: gen },
      matter: { ...base.matter, matter: { ...base.matter.matter, matterId: selectedMatter } },
      matterList,
      matterLinks: { ...base.matterLinks, links: base.matterLinks.links.map((l) => ({ ...l, matterRef: selectedMatter })) },
      runMonitor: { ...base.runMonitor, matterRef: selectedMatter },
      sessionApprovals: selectedMatter === targetMatterRef
        ? {
            state: 'read',
            code: null,
            at: '2026-12-02T02:00:00Z',
            lapsed: [],
            receipts: [],
            pending: [{
              requestId: 'appr-deep-1',
              toolName: 'write_file',
              callId: 'c-deep-1',
              reason: '确认写回清单',
              withdrawable: false,
              raisedAt: '2026-12-02T02:00:00Z',
            }],
          }
        : base.sessionApprovals,
    })

    const selectCalls: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/state') return Response.json(stateForCurrentMatter())
      if (url === '/.sage/attention') return Response.json(attentionPayload)
      if (url === '/.sage/context/select') {
        const body = JSON.parse(String(init?.body)) as { readonly matterId: string; readonly expectedContextGeneration: number }
        selectCalls.push(body)
        selectedMatter = body.matterId
        gen += 1
        return Response.json({
          state: 'selected',
          context: { state: 'active', matterId: selectedMatter, contextGeneration: gen },
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    }))

    const container = await mountDesktop(signedInBootstrap)
    await settle()
    await settle()

    expect(container.querySelector('.sidebar-attention-header .sidebar-badge')?.textContent).toBe('1')
    const sidebarRowBadge = container.querySelector('button.sidebar-tree-matter[aria-label^="高风险写回审批"] .sidebar-attention-badge')
    expect(sidebarRowBadge?.textContent).toBe('待确认')

    // Click attention entry for inactive target matter -> switches matter and focuses dock once rendered.
    await click(container.querySelector<HTMLElement>('.sidebar-attention-item')!)
    await settle()
    await settle()

    expect(selectCalls).toHaveLength(1)
    const dock = container.querySelector<HTMLElement>('.sage-action-dock[data-request-id="appr-deep-1"]')
    expect(dock).not.toBeNull()
    expect(scrollIntoView).toHaveBeenCalled()
    expect(dock!.contains(document.activeElement)).toBe(true)

    // Switch away to Settings, then verify A12 honest label + OS deep-link brings user back to Dock.
    await click(control(container, '账号与设置'))
    await click(control(container, '账号与设置页'))
    await settle()
    expect(container.querySelector('.sage-action-dock')).toBeNull()
    await click(control(container, '设置项 成员与部门'))
    expect(container.querySelector('.settings-pane [data-feature-gate-id="enterprise.admin-panes"]')).not.toBeNull()

    scrollIntoView.mockClear()
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:attention-deeplink', {
        detail: { matterRef: targetMatterRef, requestId: 'appr-deep-1' },
      }))
    })
    await settle()
    const restoredDock = container.querySelector<HTMLElement>('.sage-action-dock[data-request-id="appr-deep-1"]')
    expect(restoredDock).not.toBeNull()
    expect(scrollIntoView).toHaveBeenCalled()
    expect(restoredDock!.contains(document.activeElement)).toBe(true)
  })

  it('A12 piggyback: unlanded EnterprisePane renders honest FeatureGateNotice without fabricated metrics', () => {
    const host = mountElement(createElement(EnterprisePane, { id: 'quota' }))
    expect(host.querySelector('[data-feature-gate-id="enterprise.admin-panes"]')).not.toBeNull()
    expect(host.textContent).toContain('后续版本开放')
    expect(host.querySelector('input, select')).toBeNull()
  })
})

describe('CUX-16 (B6) frontend: turn-1 agentPreset JSON without [@preset:] prefix and C11 session lock', () => {
  it('sends clean prompt text + JSON agentPreset before session starts and locks expert selectors after sessionId exists', async () => {
    const base = desktopSessionPayload()
    let hasSession = false
    const sendBodies: Array<Record<string, unknown>> = []

    const buildPayload = () => ({
      ...base,
      sessionChannel: {
        ...base.sessionChannel,
        state: hasSession ? 'read' : 'no-session',
        sessionId: hasSession ? 'session:created-1' : null,
        transcript: [],
        reply: { text: null, endKind: null, failed: false, actions: [] },
        lastTurnEnd: null,
      },
    })

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/state') return Response.json(buildPayload())
      if (url === '/.sage/session/send') {
        const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>
        sendBodies.push(parsed)
        hasSession = true
        return Response.json({
          state: 'accepted',
          sessionId: 'session:created-1',
          requestId: 'req-preset-1',
          mode: 'queue',
          agentPreset: parsed.agentPreset ?? null,
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    }))

    const container = await mountDesktop(unavailableBootstrap)
    await click(composerControl(container, '专家'))
    const menu = container.querySelector<HTMLElement>('[role="menu"][aria-label="选择主责专家"]')!
    await click(control(menu, '选择专家 望野'))
    await typeDraft(container, '请诊断德国站高花费词')
    await click(control(container, '发送任务'))
    await settle()
    await settle()

    expect(sendBodies).toHaveLength(1)
    expect(sendBodies[0]).toMatchObject({
      text: '请诊断德国站高花费词',
      mode: 'queue',
    })
    expect(typeof sendBodies[0]?.agentPreset).toBe('string')
    expect((sendBodies[0]?.agentPreset as string).length).toBeGreaterThan(0)
    expect(String(sendBodies[0]?.text)).not.toContain('[@preset:')

    // Active session locks 专家 button, 主责 binding button, and selected expert chip (C11).
    const expertBtn = composerControl(container, '专家')
    const bindingBtn = container.querySelector<HTMLButtonElement>('button.composer-binding')!
    const chip = container.querySelector<HTMLElement>('.composer-chips span[aria-label^="已选专家"]')!
    expect(expertBtn.disabled).toBe(true)
    expect(expertBtn.getAttribute('data-expert-locked')).toBe('true')
    expect(expertBtn.getAttribute('title')).toBe('专家在任务开始时确定')
    expect(bindingBtn.disabled).toBe(true)
    expect(bindingBtn.getAttribute('data-expert-locked')).toBe('true')
    expect(bindingBtn.getAttribute('title')).toBe('专家在任务开始时确定')
    expect(chip.getAttribute('data-expert-locked')).toBe('true')
    expect(chip.getAttribute('title')).toBe('专家在任务开始时确定')
    expect(chip.querySelector('button[aria-label^="移除专家"]')).toBeNull()

    const chipHost = mountElement(createElement(ComposerExpertChip, {
      expert: { id: 'AGT-001', alias: '望野', title: '广告优化' },
      presetId: 'ops-ads',
      locked: true,
      onRemove: () => undefined,
    }))
    const lockedChip = chipHost.querySelector<HTMLElement>('[aria-label="已选专家 望野"]')!
    expect(lockedChip.getAttribute('title')).toBe('专家在任务开始时确定')
    expect(lockedChip.getAttribute('data-expert-locked')).toBe('true')
    expect(lockedChip.querySelector('button[aria-label^="移除专家"]')).toBeNull()
  })
})

describe('CUX-17 (B7) frontend: running 插话 (steer) button, paused hiding, and 插队 queue badge', () => {
  it('renders both 插话 and 追加到队列 while executing with draft, sends mode=steer, and hides steer when paused/idle', async () => {
    const base = desktopSessionPayload()
    const sendRequests: Array<Record<string, unknown>> = []
    let modeState: 'executing' | 'paused' | 'idle' = 'executing'

    const currentPayload = () => ({
      ...base,
      sessionChannel: {
        ...base.sessionChannel,
        execution: modeState === 'executing' ? 'executing' : 'idle',
        paused: modeState === 'paused',
        queue: {
          state: 'read',
          reason: null,
          occurrences: [
            { queueItemId: 'queue:steer-1', position: 'steering', requestId: null, preview: '先停下只看德国站', truncated: false },
          ],
        },
      },
    })

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/state') return Response.json(currentPayload())
      if (url === '/.sage/session/send') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        sendRequests.push(body)
        return Response.json({
          state: 'accepted',
          sessionId: base.sessionChannel.sessionId,
          requestId: 'req-steer-ui-1',
          mode: body.mode,
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    }))

    const container = await mountDesktop(unavailableBootstrap)

    // Steering queue row renders 插队 badge + locked hint without edit/remove buttons.
    expect(container.textContent).toContain('插队')
    expect(container.textContent).toContain('已经开始处理，不能修改。')
    expect(container.querySelector('button[aria-label="编辑项 先停下只看德国站"]')).toBeNull()
    expect(container.querySelector('button[aria-label="移除项 先停下只看德国站"]')).toBeNull()

    // Executing with empty draft shows stop only (no steer).
    expect(container.querySelector('button[data-composer-action="steer"]')).toBeNull()

    // Executing with non-empty draft renders both 插话 (steer) and 追加到队列 (queue).
    const input = await typeDraft(container, '请先核对德国站 ACOS')
    const steerBtn = container.querySelector<HTMLButtonElement>('button[data-composer-action="steer"]')
    const queueBtn = container.querySelector<HTMLButtonElement>('button[data-composer-action="queue"]')
    expect(steerBtn).not.toBeNull()
    expect(steerBtn!.textContent).toBe('插话')
    expect(queueBtn).not.toBeNull()
    expect(queueBtn!.getAttribute('aria-label')).toBe('追加到队列')

    await click(steerBtn!)
    await settle()
    expect(sendRequests).toHaveLength(1)
    expect(sendRequests[0]).toMatchObject({
      matterRef: base.activeContext.matterId,
      text: '请先核对德国站 ACOS',
      mode: 'steer',
    })
    expect(input.value).toBe('')

    // Paused hides steer button even with draft.
    modeState = 'paused'
    const pausedContainer = await mountDesktop(unavailableBootstrap)
    await typeDraft(pausedContainer, '暂停态输入')
    expect(pausedContainer.querySelector('button[data-composer-action="steer"]')).toBeNull()
    expect(pausedContainer.querySelector('button[data-composer-action="resume"]')).not.toBeNull()

    // Idle hides steer button.
    modeState = 'idle'
    const idleContainer = await mountDesktop(unavailableBootstrap)
    await typeDraft(idleContainer, '空闲态输入')
    expect(idleContainer.querySelector('button[data-composer-action="steer"]')).toBeNull()
    expect(idleContainer.querySelector('button[data-composer-action="send"]')).not.toBeNull()
  })
})
