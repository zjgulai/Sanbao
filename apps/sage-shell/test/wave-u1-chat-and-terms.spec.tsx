/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  D04_05_FORBIDDEN_RULES,
  FORBIDDEN_TERMS,
  checkUiTerminology,
} from '../../../scripts/gates/gate-ui-terminology.mjs'
import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'
import {
  buildCrossBorderSpecContract,
  buildCrossBorderWakerFlow,
  distillCrossBorderMemoryDream,
  evaluateCommercePromptTools,
  evaluateUltraReviewTriad,
  formatSlashCommandHelpMarkdown,
  SLASH_COMMAND_REGISTRY,
} from '../src/product/commerce/overseas-commerce-engine.js'
import {
  estimateSessionUsageLedger,
  evaluateModelRoutingMatrix,
  RELAY_HUB_PRESETS,
} from '../src/product/models/relay-hub-engine.js'
import { Composer } from '../src/product/app/desktop/composer/desktop-composer.js'
import { InstalledPluginsSection } from '../src/product/app/desktop/extensions/installed-plugins-section.js'
import {
  stripInjectedUserContext,
  UserMessageItem,
} from '../src/product/app/desktop/session/session-message-items.js'
import { buildPluginInventoryProjection } from '../src/product/plugin-inventory-projection.js'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')
const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

function mount(element: ReturnType<typeof createElement>): HTMLDivElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

describe('Wave U1 Slice A — Chat context stripping, slash menu, terminology & styles', () => {
  it('strips both <sage_context_bar> and trailing <sage_output_guideline> from user bubble and edit draft while keeping ecHash/ecSources', () => {
    const userText = '请核对美区便携咖啡机的头程材积重和保本 ROAS'
    const injected = [
      userText,
      '<sage_context_bar>',
      '【EffectiveContext sha256:abcdef012345 · sources:expert:agt-019,memory:MEM-01】',
      '【记忆召回：历史外箱 35x25x15cm】',
      '</sage_context_bar>',
      '<sage_output_guideline>',
      '输出禁止包含内部标签或原始机器码。',
      '</sage_output_guideline>',
    ].join('\n')

    const stripped = stripInjectedUserContext(injected)
    expect(stripped.displayUserText).toBe(userText)
    expect(stripped.ecHash).toBe('abcdef012345')
    expect(stripped.ecSources).toEqual(['expert:agt-019', 'memory:MEM-01'])

    const container = mount(createElement(UserMessageItem, {
      text: injected,
      messageRef: 'msg:u1-1',
    }))
    expect(container.textContent).toContain(userText)
    expect(container.textContent).not.toContain('<sage_context_bar')
    expect(container.textContent).not.toContain('<sage_output_guideline')

    const editBtn = container.querySelector<HTMLButtonElement>('button[aria-label^="编辑消息"]')
    expect(editBtn).not.toBeNull()
    act(() => { editBtn!.click() })
    const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>('input[aria-label^="编辑消息输入"], textarea[aria-label^="编辑消息输入"]')
    expect(input).not.toBeNull()
    expect(input!.value).toBe(userText)
    expect(input!.value).not.toContain('<sage_')
  })

  it('removes internal codenames from slash registry and commerce outputs while keeping legacy prompt matcher compatibility', () => {
    const forbidden = /WakerFlow|Magpie|Dreams|Ultra Review|AGENTS\.md|CLAUDE\.md|\.sage\/rules\/|Spec-Driven/u
    const registryText = JSON.stringify(SLASH_COMMAND_REGISTRY)
    expect(registryText).not.toMatch(forbidden)
    expect(formatSlashCommandHelpMarkdown()).not.toMatch(forbidden)

    const wf = buildCrossBorderWakerFlow('/flow 欧美新品合规上架')
    expect(JSON.stringify({ t: wf.flowTitle, m: wf.flowMarkdown, c: wf.tableColumns })).not.toMatch(forbidden)
    expect(buildCrossBorderSpecContract('新品上架').specMarkdown).not.toMatch(forbidden)
    expect(JSON.stringify(evaluateUltraReviewTriad({ text: '售价 $29.99 采购 ¥45' }))).not.toMatch(forbidden)
    expect(distillCrossBorderMemoryDream({ text: '售价 $29.99 采购 ¥45' }).dreamSummaryMarkdown).not.toMatch(forbidden)
    expect(estimateSessionUsageLedger({ text: '核算' }).usageMarkdown).not.toMatch(forbidden)
    expect(JSON.stringify(evaluateModelRoutingMatrix('/model deep'))).not.toMatch(forbidden)
    expect(JSON.stringify(RELAY_HUB_PRESETS)).not.toMatch(forbidden)

    // Backward-compatible prompt tool matching for historical messages
    const legacyEvaluated = evaluateCommercePromptTools('【WakerFlow 七要素跨境业务流】【Magpie 本地用量与缓存账单核算】【Magpie 跨中转站模型路由与三档分流矩阵】')
    expect(legacyEvaluated.declarations.length).toBeGreaterThanOrEqual(3)
    expect(legacyEvaluated.promptBlock).not.toMatch(/WakerFlow|Magpie/u)
  })

  it('enforces Wave U1 gate-ui-terminology rules (catches Credits/tags/codenames, allows lowercase credits, preserves 34+24 contracts)', () => {
    expect(FORBIDDEN_TERMS).toHaveLength(34)
    expect(D04_05_FORBIDDEN_RULES).toHaveLength(24)

    for (const sample of [
      '可用 Credits 余额',
      '内容 <sage_context_bar> 泄露',
      '内容 <sage_output_guideline> 泄露',
      '启动 WakerFlow 编排',
      '复制 Magpie 导入链接',
      '运行 Ultra Review 互审',
      '模型外 Case Control',
      '支持 Skills装配',
    ]) {
      const res = checkUiTerminology({
        files: [{ path: 'apps/sage-shell/src/product/app/desktop/sample.tsx', text: `<p>${sample}</p>` }],
      })
      expect(res.passed, sample).toBe(false)
    }

    const ok = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/sample.tsx', text: '<p>当前可用 120 credits</p>' }],
    })
    expect(ok.passed).toBe(true)
  })

  it('locks slash menu flex-shrink/min-height, below placement, and P0-05 market-card-actions wrapping in styles-overhaul.ts', () => {
    const css = readFileSync(resolve(REPO_ROOT, 'apps/sage-shell/src/product/app/desktop/styles-overhaul.ts'), 'utf8')
    expect(css).toMatch(/\.sage-desktop \.composer-slash-menu\[data-placement="below"\][\s\S]*?top:\s*calc\(100% \+ 8px\)/u)
    expect(css).toMatch(/\.sage-desktop \.composer-slash-menu > \[role="group"\][\s\S]*?flex-shrink:\s*0/u)
    expect(css).toMatch(/\.sage-desktop \.composer-slash-option\s*\{[\s\S]*?flex-shrink:\s*0;[\s\S]*?min-height:\s*36px;[\s\S]*?box-sizing:\s*border-box;/u)
    expect(css).toMatch(/\.sage-desktop \.extension-card \.market-card-actions\s*\{[^}]*flex-wrap:\s*wrap;[^}]*row-gap:\s*8px;/u)
  })

  it('places slash menu below on home surface and closes it on document Escape even when focus moved outside textarea', () => {
    const container = mount(createElement(Composer, {
      draft: '/',
      changeDraft: vi.fn(),
      notice: '',
      setNotice: vi.fn(),
      navigate: vi.fn(),
      busy: false,
      uncertain: false,
      hasSession: false,
      executing: false,
      paused: false,
      contextUsage: null,
      workspaceRoot: undefined,
      onAction: vi.fn(async () => undefined),
      modelRoutesController: {
        snapshot: () => ({ read: { kind: 'loading' as const }, busy: false, notice: '' }),
        subscribe: () => () => undefined,
        refresh: async () => undefined,
        save: async () => ({ ok: true as const }),
        remove: async () => ({ ok: true as const }),
        test: async () => ({ ok: true as const }),
        setDefault: async () => ({ ok: true as const }),
      } as never,
      sessionColumn: false,
    }))

    const menu = container.querySelector<HTMLElement>('.composer-slash-menu')
    expect(menu).not.toBeNull()
    expect(menu!.getAttribute('data-placement')).toBe('below')

    // Move focus to body, then press Escape
    act(() => { document.body.focus() })
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('.composer-slash-menu')).toBeNull()
  })

  it('updates installed plugins copy, expert AGT-002 copy, and removes visible requestId/cloud-signed-out/Credits in Slice A', () => {
    const proj = buildPluginInventoryProjection({
      installStatus: { kind: 'read', installs: [{ mountId: 'demo-ext', name: 'dsh-plugin-demo', spec: '1.0.0', state: 'installed', mountDeclared: true }], job: null },
      runtime: { state: 'read', entries: [], code: null },
      declaredPlugins: [],
    })
    const container = mount(createElement(InstalledPluginsSection, {
      projection: proj,
      query: '',
      onOpen: vi.fn(),
      onOpenMarket: vi.fn(),
    }))
    expect(container.textContent).toContain('已安装扩展包 · 1 项')
    expect(container.textContent).not.toContain('社区已安装插件')
    expect(container.textContent).not.toContain('arm64 裁剪验证')
    expect(container.textContent).not.toContain('dsh-plugin-seller-protocol')

    const agt002 = EXPERT_REGISTRY.experts.find((entry) => entry.id === 'AGT-002')
    expect(agt002).toBeDefined()
    expect(agt002!.mission).toContain('技能组合装配')
    expect(agt002!.mission).toContain('事项流程管控')
    expect(agt002!.mission).not.toContain('Skills装配')
    expect(agt002!.mission).not.toContain('Case Control')

    const railSrc = readFileSync(resolve(REPO_ROOT, 'apps/sage-shell/src/product/app/desktop/session/session-rail-sections.tsx'), 'utf8')
    expect(railSrc).not.toContain('（回执 ${outcome.requestId}）')
    const entSrc = readFileSync(resolve(REPO_ROOT, 'apps/sage-shell/src/product/app/desktop/settings/enterprise-pane.tsx'), 'utf8')
    expect(entSrc).toContain('当前未登录云端账号，企业审计同步暂不可用')
    expect(entSrc).not.toContain('原因码：${item.code}')
    for (const rel of [
      'apps/sage-shell/src/product/app/desktop/extensions/store-run-lifecycle-cards.tsx',
      'apps/sage-shell/src/product/app/desktop/settings/topup-confirm-modal.tsx',
      'apps/sage-shell/src/product/app/desktop/ui/sidebar-usage-entry.tsx',
      'apps/sage-shell/src/web-harness/harness-scenario-presets-m2.ts',
      'apps/sage-shell/src/web-harness/harness-scenario-presets-m3.ts',
    ]) {
      expect(readFileSync(resolve(REPO_ROOT, rel), 'utf8'), rel).not.toMatch(/\bCredits\b/u)
    }
  })
})
