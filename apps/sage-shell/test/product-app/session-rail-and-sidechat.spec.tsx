/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DesktopArtifacts } from '../../src/product/app/desktop/client/client.js'
import { ArtifactRail } from '../../src/product/app/desktop/session/session-artifact-rail.js'
import { SessionRailTechDetail } from '../../src/product/app/desktop/session/session-rail-tech-detail.js'
import { SessionSideChatDrawer } from '../../src/product/app/desktop/session/session-side-chat-drawer.js'
import { useArtifactAutopen, type ArtifactAutopenResult } from '../../src/product/app/desktop/session/use-artifact-autopen.js'
import { useArtifactStageController, useDeliverableStageAutoOpen } from '../../src/product/app/desktop/session/artifact-stage-pane.js'
import { resolveSideChatQuotedExcerpt, resolveStageAutoOpenCandidate } from '../../src/product/app/desktop/session/session-view-helpers.js'
import { selectMatterWithCasRetry } from '../../src/product/app/desktop/matter/matter-open-cas.js'
import { useComposerWorkspacePick } from '../../src/product/app/desktop/composer/composer-workspace-pick.js'
import type { DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DesktopSideChats } from '../../src/product/app/desktop/session/session.js'

const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

function mountElement(element: ReactNode): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => {
    root.render(element)
  })
  mounted.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

function AutopenHarness({
  matterRef,
  artifacts,
  onAutoOpen,
  onSnapshot,
}: {
  readonly matterRef: string
  readonly artifacts?: DesktopArtifacts
  readonly onAutoOpen: (artifactId: string) => void
  readonly onSnapshot: (state: ArtifactAutopenResult) => void
}): ReactNode {
  const result = useArtifactAutopen({ matterRef, artifacts, onAutoOpen })
  onSnapshot(result)
  return createElement('div', { 'data-autopen-id': result.autoOpenedArtifactId ?? '' })
}

const SIDE_CHATS_SAMPLE: DesktopSideChats = {
  state: 'read',
  code: null,
  items: [{
    sideChatId: 'side-1',
    sessionId: 'sess-side-1',
    atSeq: 1,
    createdAt: '2026-12-01T08:00:00Z',
    execution: 'idle',
    lastTurnEnd: 'completed',
  }],
}

const BANNED_CHAR_ICONS = /[⑂⋯▾▸‹›]/u

describe('CUX-07 right rail, auto-preview hook, tech detail fold, and side-chat drawer', () => {
  it('triggers onAutoOpen once per matterRef on first ready card and stays suppressed after manual close', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    mounted.push(() => {
      act(() => root.unmount())
      host.remove()
    })

    const onAutoOpen = vi.fn()
    let latest: ArtifactAutopenResult | null = null
    const renderWith = (matterRef: string, artifacts?: DesktopArtifacts) => {
      act(() => {
        root.render(createElement(AutopenHarness, {
          matterRef,
          ...(artifacts === undefined ? {} : { artifacts }),
          onAutoOpen,
          onSnapshot: (snap) => { latest = snap },
        }))
      })
    }

    renderWith('matter:autopen-1', {
      state: 'read',
      cards: [{ artifactId: 'art-pending', name: '草稿.md', kind: 'markdown', bytes: 120, state: 'unconfirmed' }],
      preview: { state: 'closed' },
    })
    expect(onAutoOpen).not.toHaveBeenCalled()

    renderWith('matter:autopen-1', {
      state: 'read',
      cards: [{ artifactId: 'art-ready-1', name: '合规清单.md', kind: 'markdown', bytes: 512, state: 'ready' }],
      preview: { state: 'closed' },
    })
    expect(onAutoOpen).toHaveBeenCalledTimes(1)
    expect(onAutoOpen).toHaveBeenCalledWith('art-ready-1')

    act(() => {
      latest?.markManuallyClosed()
    })
    renderWith('matter:autopen-1', {
      state: 'read',
      cards: [
        { artifactId: 'art-ready-1', name: '合规清单.md', kind: 'markdown', bytes: 512, state: 'ready' },
        { artifactId: 'art-ready-2', name: '利润表.csv', kind: 'csv', bytes: 640, state: 'ready' },
      ],
      preview: { state: 'closed' },
    })
    expect(onAutoOpen).toHaveBeenCalledTimes(1)

    renderWith('matter:autopen-2', {
      state: 'read',
      cards: [{ artifactId: 'art-other-1', name: '新品报告.md', kind: 'markdown', bytes: 320, state: 'ready' }],
      preview: { state: 'closed' },
    })
    expect(onAutoOpen).toHaveBeenCalledTimes(2)
    expect(onAutoOpen).toHaveBeenLastCalledWith('art-other-1')
  })

  it('uses business artifact kind labels without changing raw-kind preview behavior or open identity', () => {
    const onArtifactOpen = vi.fn()
    const dom = mountElement(createElement(ArtifactRail, {
      title: '成果类型',
      artifacts: { state: 'read', cards: [
        { artifactId: 'doc', name: '报告.md', kind: 'markdown', bytes: 30, state: 'ready' },
        { artifactId: 'bin', name: '附件.bin', kind: 'binary', bytes: 30, state: 'ready' },
        { artifactId: 'unknown', name: '新格式.dat', kind: 'new-kind', bytes: 30, state: 'unconfirmed' },
      ], preview: { state: 'closed' } },
      onArtifactOpen,
    }))
    expect([...dom.querySelectorAll('.artifact-kind')].map(el => el.textContent)).toEqual(['文档', '文件', '文件'])
    expect(dom.querySelectorAll('.artifact-kind-note')).toHaveLength(1)
    expect(dom.querySelectorAll('.artifact-card')).toHaveLength(3)
    act(() => { dom.querySelector<HTMLButtonElement>('button[aria-label="面板打开 新格式.dat"]')!.click() })
    expect(onArtifactOpen).toHaveBeenCalledWith('unknown')
  })

  it('folds SessionRailTechDetail under [data-tech-detail="true"] without banned icon characters', () => {
    const emptyDom = mountElement(createElement(SessionRailTechDetail, { sections: [] }))
    expect(emptyDom.querySelector('[data-tech-detail="true"]')).toBeNull()

    const dom = mountElement(createElement(SessionRailTechDetail, {
      sections: [
        { id: 'terminal', label: '终端', content: createElement('p', null, 'exit 0') },
        { id: 'jobs', label: '后台任务', content: createElement('p', null, '0 active') },
        { id: 'archive', label: '运行档案', content: createElement('p', null, 'run-1') },
        { id: 'orchestration', label: '编排', content: createElement('p', null, 'stage-1') },
      ],
    }))
    const details = dom.querySelector<HTMLDetailsElement>('[data-tech-detail="true"]')!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.textContent).toContain('技术详情（4）')
    expect(details.textContent).not.toMatch(BANNED_CHAR_ICONS)
    expect(details.querySelector('summary svg')).not.toBeNull()
  })

  it('keeps ArtifactRail at most 6 tabs, overlays SideChatDrawer, suppresses duplicate side-chat section, and syncs turnStatusSummary', () => {
    const onClose = vi.fn()
    const railDom = mountElement(createElement(ArtifactRail, {
      title: '德国站退货诊断',
      turnStatusSummary: '已完成 · 用时 4 秒 · 查阅 2 份资料 · 生成 1 份成果',
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'art-1', name: '退货归因.md', kind: 'markdown', bytes: 900, state: 'ready' }],
        preview: { state: 'ready', artifactId: 'art-1', name: '退货归因.md', kind: 'markdown', content: '# OK', truncated: false },
      },
      materialsCount: 2,
      participants: [{ id: 'exp-1', name: '合规专家', role: '审核' }],
      companionBrowser: createElement('div', null, 'browser-pane'),
      threadSections: [
        { id: 'side-chats', label: '侧聊', content: createElement('p', { 'data-legacy-sidechat': 'true' }, '旧入口') },
        { id: 'extra-note', label: '事项补充', content: createElement('p', null, '补充内容') },
      ],
      techDetailSections: [
        { id: 'terminal', label: '终端', content: createElement('p', null, '终端详情') },
      ],
      sideChatDrawer: {
        open: true,
        sideChats: SIDE_CHATS_SAMPLE,
        matterRef: 'matter:one',
        onClose,
      },
    }))

    expect(railDom.querySelectorAll('[role="tab"]')).toHaveLength(6)
    expect(railDom.querySelector('[data-rail-turn-summary="true"]')?.textContent).toContain('查阅 2 份资料')
    expect(railDom.querySelector('[data-legacy-sidechat="true"]')).toBeNull()
    expect(railDom.querySelector('#artifact-rail-panel-thread [data-tech-detail="true"]')?.textContent).toContain('技术详情（1）')

    const drawer = railDom.querySelector('[data-panel="side-chat"]')!
    expect(drawer).not.toBeNull()
    expect(drawer.querySelector('.side-chats-section')).not.toBeNull()
    act(() => {
      drawer.querySelector<HTMLButtonElement>('button[aria-label="关闭侧聊抽屉"]')?.click()
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    const readOnlyDrawerDom = mountElement(createElement(SessionSideChatDrawer, {
      open: true,
      sideChats: SIDE_CHATS_SAMPLE,
    }))
    expect(readOnlyDrawerDom.querySelector('button[aria-label="关闭侧聊抽屉"]')).toBeNull()
  })

  it('P1-2/P1-3/P1-6: binds workspace pick, auto-opens Live Artifact Stage with mutex and dismissal memory, resolves side-chat excerpt, and retries stale CAS', async () => {
    // P1-2: selectWorkspace binds pendingWorkspace directly
    let pickedId: string | null = null
    function WorkspacePickHarness(): ReactNode {
      const pick = useComposerWorkspacePick({ sessionActive: false, setNotice: () => undefined })
      pickedId = pick.pendingWorkspace?.workspaceId ?? null
      return createElement('button', {
        type: 'button',
        'data-pick-ws': 'true',
        onClick: () => pick.selectWorkspace({ workspaceId: 'ws-eu', title: '欧洲站', path: '/tmp/ws-eu' }),
      }, 'pick')
    }
    const wsDom = mountElement(createElement(WorkspacePickHarness))
    act(() => { wsDom.querySelector<HTMLButtonElement>('[data-pick-ws]')!.click() })
    expect(pickedId).toBe('ws-eu')

    // P1-3: auto-open on ready deliverable, close suppresses re-pop, new deliverable re-opens, closes legacy preview
    const onArtifactClose = vi.fn()
    let stageRef: ReturnType<typeof useArtifactStageController> | null = null
    let suppressFlag = false
    function StageAutoHarness({
      execution,
      artifacts,
    }: {
      readonly execution: 'idle' | 'executing'
      readonly artifacts: DesktopArtifacts
    }): ReactNode {
      const stage = useArtifactStageController({ matterRef: 'matter:stage-auto' })
      stageRef = stage
      const candidate = resolveStageAutoOpenCandidate({ nodes: [], artifacts })
      const { suppressLegacyAutopen } = useDeliverableStageAutoOpen({
        stage,
        matterRef: 'matter:stage-auto',
        execution,
        candidate,
        previewState: artifacts.preview.state,
        onArtifactClose,
      })
      suppressFlag = suppressLegacyAutopen
      return createElement('div', { 'data-stage-open': String(stage.open) })
    }
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    mounted.push(() => { act(() => root.unmount()); host.remove() })
    const art1: DesktopArtifacts = {
      state: 'read',
      cards: [{ artifactId: 'a-1', name: '利润表.xlsx', kind: 'xlsx', bytes: 100, state: 'ready' }],
      preview: { state: 'ready', artifactId: 'a-1', name: '利润表.xlsx', kind: 'xlsx', version: 'v1', expanded: false, window: false },
    }
    act(() => { root.render(createElement(StageAutoHarness, { execution: 'executing', artifacts: { state: 'read', cards: [], preview: { state: 'closed' } } })) })
    expect(stageRef?.open).toBe(false)
    act(() => { root.render(createElement(StageAutoHarness, { execution: 'executing', artifacts: art1 })) })
    expect(stageRef?.open).toBe(true)
    expect(suppressFlag).toBe(true)
    expect(onArtifactClose).toHaveBeenCalledTimes(1)
    act(() => { stageRef?.closeStage() })
    expect(stageRef?.open).toBe(false)
    // Next poll with the same deliverable signature must NOT re-open.
    act(() => { root.render(createElement(StageAutoHarness, { execution: 'idle', artifacts: art1 })) })
    expect(stageRef?.open).toBe(false)
    // New deliverable in a later turn auto-opens.
    act(() => {
      root.render(createElement(StageAutoHarness, {
        execution: 'idle',
        artifacts: {
          state: 'read',
          cards: [...art1.cards, { artifactId: 'a-2', name: '复核报告.md', kind: 'markdown', bytes: 200, state: 'ready' }],
          preview: { state: 'closed' },
        },
      }))
    })
    expect(stageRef?.open).toBe(true)

    // P1-6: selection wins over assistant body; never falls back to turn status summary
    expect(resolveSideChatQuotedExcerpt({
      selection: '  选中片段  ',
      messages: [{ role: 'assistant', text: '完整回复' }],
    })).toBe('选中片段')
    expect(resolveSideChatQuotedExcerpt({
      selection: '',
      messages: [{ role: 'user', text: '提问' }, { role: 'assistant', text: 'A'.repeat(200) }],
    })).toHaveLength(160)
    expect(resolveSideChatQuotedExcerpt({
      selection: '',
      messages: [{ role: 'user', text: '只有用户消息' }],
      turns: [],
    })).toBeNull()

    // P1-6: selectMatterWithCasRetry succeeds quietly when context already switched, otherwise retries with fresh generation
    const readAlready = async (): Promise<DesktopRead> => ({
      kind: 'read',
      activeContext: { state: 'active', matterId: 'matter:new', contextGeneration: 5 },
    } as DesktopRead)
    const fetchSpy = vi.fn(async () => Response.json({
      state: 'selected',
      context: { state: 'active', matterId: 'matter:other', contextGeneration: 9 },
    }))
    vi.stubGlobal('fetch', fetchSpy)
    expect(await selectMatterWithCasRetry({ matterRef: 'matter:new', expectedGeneration: 2, readState: readAlready, preferReadFirst: true }))
      .toEqual({ state: 'selected', alreadyActive: true })
    expect(fetchSpy).not.toHaveBeenCalled()

    const readFresh = async (): Promise<DesktopRead> => ({
      kind: 'read',
      activeContext: { state: 'active', matterId: 'matter:old', contextGeneration: 8 },
    } as DesktopRead)
    const res = await selectMatterWithCasRetry({ matterRef: 'matter:other', expectedGeneration: 8, readState: readFresh })
    expect(res).toEqual({ state: 'selected', alreadyActive: false })
  })
})
