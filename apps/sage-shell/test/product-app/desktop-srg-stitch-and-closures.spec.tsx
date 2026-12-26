/** @vitest-environment jsdom */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import {
  parseUiSessionPatch,
  readUiSessionSettingsValues,
} from '../../src/appservice/contracts.js'
import { CURATED_MARKET_SKILLS } from '../../src/main/market/curated-skills.js'
import { createSettings } from '../../src/main/settings/settings.js'
import { applyDesktopDocumentTextScale } from '../../src/main/shell/desktop-document.js'
import { AutomationForm } from '../../src/product/app/desktop/automation/automation-form.js'
import { readCommandRecents, recordCommandPick } from '../../src/product/app/desktop/composer/command-recents.js'
import { HomeContent } from '../../src/product/app/desktop/desktop-home-content.js'
import { assembleConversation } from '../../src/product/app/desktop/session/session-assembly.js'
import { SessionMainColumn } from '../../src/product/app/desktop/session/session-main-column.js'
import {
  consumeDraftRecoveryBag,
  consumeUiChromeRecoveryField,
  resetBootUiSessionConsumedForTest,
} from '../../src/product/app/desktop/session/session-window-bag.js'
import { SAGE_SESSION_CSS } from '../../src/product/app/desktop/session/styles-session.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import { SAGE_DESKTOP_CRAFT_CSS } from '../../src/product/app/desktop/ui/styles-craft.js'
import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
const disposers: Array<() => void> = []

function mount(node: ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(node)
  })
  const dispose = () => {
    act(() => {
      root.unmount()
    })
    container.remove()
  }
  disposers.push(dispose)
  return {
    container,
    rerender(next: ReactNode) {
      act(() => {
        root.render(next)
      })
    },
  }
}

afterEach(() => {
  disposers.splice(0).forEach((fn) => fn())
  window.name = ''
  document.documentElement.removeAttribute('data-sage-ui-session')
  document.documentElement.removeAttribute('data-sage-ui-session-sync')
  resetBootUiSessionConsumedForTest()
})

describe('ADR-0642 SRG-01..06 Stitch 2.7 rounded geometry, DOM constancy, uiSession & release closures', () => {
  it('SRG-01: raises fashion-editorial base radius to 12px (ADR-0721 Atelier 3.0) and enforces 14px/10px/999px rounded hierarchy without 3px flattenings', () => {
    expect(resolveSageStyleTokens('fashion-editorial', 'light').radius).toBe('12px')
    expect(resolveSageStyleTokens('fashion-editorial', 'dark').radius).toBe('12px')

    expect(SAGE_DESKTOP_CRAFT_CSS).toContain(
      ':is(.sg-dialog, .settings-modal, .knowledge-dialog, .automation-dialog, .search-dialog, .mcp-form, .mcp-discard, .sg-kickoff-card, .usage-card[role="dialog"], .sage-side-chat-drawer, .sage-action-dock, .small-menu.account-menu, .sg-account-menu) { border-radius: 14px; }',
    )
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain(
      ':is(.small-menu:not(.account-menu):not(.sg-account-menu), .usage-menu, .composer-slash-menu, .model-selector-menu, .composer-advanced-popover, .ws-card-menu, .sg-popover) { border-radius: 10px; }',
    )
    expect(SAGE_DESKTOP_CSS).toContain('.settings-modal { min-width: 300px; max-width: 460px; display: grid; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px;')
    expect(SAGE_DESKTOP_CSS).toContain('.mcp-form { position: relative; display: flex; flex-direction: column; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px;')
    expect(SAGE_SESSION_CSS).toContain('.sage-desktop .composer { border-radius: 14px;')
    expect(SAGE_SESSION_CSS).toContain('html[data-sage-style="fashion-editorial"] .sage-desktop .home-page .home-composer .composer { border-color: var(--sage-border); border-radius: 14px; }')
    expect(SAGE_SESSION_CSS).not.toContain('html[data-sage-style="fashion-editorial"] .sage-desktop .sage-suggestion-chip')
  })

  it('SRG-02: preserves the exact .sage-node-slot and .assistant-message DOM element across streaming-to-durable settle', () => {
    const scrollerRef = { current: null as HTMLDivElement | null }
    const transcriptEndRef = { current: null as HTMLDivElement | null }
    const baseProps = {
      scrollerRef,
      transcriptEndRef,
      measureDistance: () => 0,
      onAnchoredScrollBottom: () => {},
      showScrollBottom: false,
      matterRef: 'MAT-100',
      sessionId: 'sess-1',
      streamBroken: false,
      lastTurnEnd: null,
      messages: [{ role: 'user' as const, text: '核查合规风险' }],
      userFlagProps: () => ({ flagged: false, pending: false, onToggle: () => {} }),
      userFlagPropsForRef: () => ({ flagged: false, pending: false, onToggle: () => {} }),
      assistantFlagged: false,
      assistantFlagPending: false,
      flagControls: false,
      assistantTurn: 0,
      onToggleAssistantFlag: () => {},
      showCompletedReplyActions: true,
      replyMenuOpen: false,
      onReplyMenuOpenChange: () => {},
      replyNote: '',
      onReplyNote: () => {},
      feedbackRequestId: null,
      onFeedbackRequestId: () => {},
      approvals: null,
      clarifications: null,
      pending: [],
      queue: { state: 'read' as const, occurrences: [] },
      settlingStale: null,
      pendingSend: null,
    }

    const streamingTurn = {
      runSeq: 7,
      turn: 0,
      endKind: null,
      parts: [{ kind: 'user' as const, seq: 1, requestId: 'req-1', text: '核查合规风险', files: [] }],
    }
    const streamingNodes = assembleConversation({ executing: true, turns: [streamingTurn] })

    const { container, rerender } = mount(
      <SessionMainColumn
        {...baseProps}
        turns={[streamingTurn]}
        nodes={streamingNodes}
        execution="executing"
        streamPhase="streaming"
        streaming="正在输出欧洲站合规结论"
        streamingReasoning={[]}
      />,
    )

    const streamSlot = container.querySelector('.sage-node-slot[data-node-kind="answer"]')
    const streamMessage = container.querySelector('.assistant-message.sage-chat-answer')
    expect(streamSlot).not.toBeNull()
    expect(streamMessage).not.toBeNull()

    const settledTurn = {
      runSeq: 7,
      turn: 0,
      endKind: 'complete' as const,
      parts: [
        { kind: 'user' as const, seq: 1, requestId: 'req-1', text: '核查合规风险', files: [] },
        { kind: 'text' as const, seq: 4, text: '正在输出欧洲站合规结论（已完成）' },
      ],
    }
    const settledNodes = assembleConversation({ executing: false, turns: [settledTurn] })

    rerender(
      <SessionMainColumn
        {...baseProps}
        lastTurnEnd="complete"
        turns={[settledTurn]}
        nodes={settledNodes}
        execution="idle"
        streamPhase="idle"
        streaming={null}
        streamingReasoning={[]}
      />,
    )

    const settledSlot = container.querySelector('.sage-node-slot[data-node-kind="answer"]')
    const settledMessage = container.querySelector('.assistant-message.sage-chat-answer')
    expect(settledSlot).toBe(streamSlot)
    expect(settledMessage).toBe(streamMessage)
    expect(settledMessage?.textContent).toContain('正在输出欧洲站合规结论（已完成）')
  })

  it('SRG-03: persists uiSession in sage.settings.v1 and hydrates drafts, commandRecents & sidebar chrome on cold boot', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-srg03-'))
    try {
      const store = createSettings({
        file: join(dir, 'preferences', 'settings.v1'),
        now: () => '2026-12-08T00:00:00.000Z',
        randomKey: () => Buffer.alloc(32, 9),
      })
      expect(store.snapshot().families.uiSession).toEqual({
        draftsByMatter: {},
        commandRecents: [],
        sidebarCollapsed: false,
        expandedSidebarGroups: [],
      })

      expect(parseUiSessionPatch({ unknownKey: true })).toBeUndefined()
      expect(parseUiSessionPatch({ sidebarCollapsed: 'yes' })).toBeUndefined()

      const patch = parseUiSessionPatch({
        draftsByMatter: { 'MAT-1': '未发完的跨境周报草稿', __home__: '首页待发想法' },
        commandRecents: ['知识中心', '专家'],
        sidebarCollapsed: true,
        expandedSidebarGroups: ['ws-eu'],
      })
      expect(patch).toBeDefined()
      const saved = store.save({ family: 'uiSession', patch: patch! })
      expect(saved?.readState).toBe('read')

      const reopened = createSettings({
        file: join(dir, 'preferences', 'settings.v1'),
        now: () => '2026-12-08T00:01:00.000Z',
        randomKey: () => Buffer.alloc(32, 9),
      }).snapshot()
      expect(reopened.families.uiSession).toEqual(readUiSessionSettingsValues(patch))

      const baseRes = new Response('<!doctype html><html lang="zh-CN" data-sage-text-scale="standard"><body></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
      const injected = await applyDesktopDocumentTextScale(
        baseRes,
        new Request('dsh-app://app/index.html'),
        'standard',
        reopened.families.uiSession,
      )
      const html = await injected!.text()
      const attrMatch = html.match(/data-sage-ui-session="([^"]+)"/u)
      expect(attrMatch).not.toBeNull()

      const wrapper = document.createElement('div')
      wrapper.innerHTML = `<div data-val="${attrMatch![1]!}"></div>`
      const decoded = wrapper.firstElementChild!.getAttribute('data-val')!
      document.documentElement.setAttribute('data-sage-ui-session', decoded)
      window.name = ''
      resetBootUiSessionConsumedForTest()

      expect(consumeDraftRecoveryBag()).toEqual({
        'MAT-1': '未发完的跨境周报草稿',
        __home__: '首页待发想法',
      })
      expect(consumeUiChromeRecoveryField('sidebarCollapsed')).toBe(true)
      expect(consumeUiChromeRecoveryField('expandedSidebarGroups')).toEqual(['ws-eu'])
      expect(readCommandRecents()).toEqual(['知识中心', '专家'])

      recordCommandPick('自动化')
      expect(readCommandRecents()).toEqual(['知识中心', '专家', '自动化'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('SRG-04: defaults AutomationForm to instruction mode when 0 workflows exist and aligns KickoffPlanSections copy honesty', () => {
    mount(<AutomationForm onClose={() => {}} playbooks={[]} />)
    const buttons = Array.from(document.body.querySelectorAll('button'))
    const promptBtn = buttons.find((b) => b.textContent?.trim() === DESKTOP_COPY.automation.modePrompt)
    expect(promptBtn?.getAttribute('aria-pressed')).toBe('true')
    disposers.splice(0).forEach((fn) => fn())

    const { container } = mount(
      <HomeContent
        suggest={() => {}}
        quickStart={{
          phase: 'confirm',
          goal: '评估德国站新品合规',
          deliverable: '合规核查表',
          responsibility: 'Sage 助手',
          onDeliverableChange: () => {},
          onResponsibilityChange: () => {},
          onStart: () => {},
          onCancel: () => {},
          plan: {
            state: 'ready',
            plan: {
              goal: 'g',
              scope: 's',
              deliverable: 'd',
              constraints: 'c',
              acceptance: 'a',
              capabilityGaps: 'k',
              executionPlan: 'e',
            },
          },
        }}
      />,
    )
    const fold = container.querySelector('details.sg-kickoff-plan-fold') as HTMLDetailsElement
    fold.open = true
    expect(container.textContent).toContain('以下为 AI 生成的计划草稿（7 项预览），供确认参考；交付物与责任方可在上方直接修改。')
    expect(container.textContent).not.toContain('确认前可编辑')
  })

  it('SRG-05 & SRG-06: wires release-update-feed.sh fail-closed guards and ships 4 cross-border pilot skills in CURATED_MARKET_SKILLS', () => {
    const ids = new Set(CURATED_MARKET_SKILLS.map((item) => item.id))
    for (const id of [
      'ecommerce-quarterly-strategy',
      'product-attribute-analyzer',
      'ab-test-setup',
      'conflict-of-interest-check',
    ]) {
      expect(ids.has(id), id).toBe(true)
    }

    const scriptPath = join(REPO_ROOT, 'packaging-sage', 'release-update-feed.sh')
    const helpOut = execFileSync('bash', [scriptPath, '--help'], { encoding: 'utf8' })
    expect(helpOut).toContain('write-update-manifest.mjs')

    expect(() =>
      execFileSync(
        'bash',
        [scriptPath, '--app', join(REPO_ROOT, 'packaging-sage/staging/Sage.app'), '--url', 'http://insecure.example.com/Sage.zip', '--plan'],
        { encoding: 'utf8', stdio: 'pipe' },
      ),
    ).toThrow()

    const readme = readFileSync(join(REPO_ROOT, 'packaging-sage', 'README.md'), 'utf8')
    expect(readme).toContain('packaging-sage/release-update-feed.sh')
  })
})
