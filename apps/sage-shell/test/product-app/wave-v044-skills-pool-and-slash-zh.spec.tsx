/** @vitest-environment jsdom */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveBridgeCall } from '../../src/host/bridge-endpoints.js'
import { writeExtensionsCategoryLayer } from '../../src/main/extensions/extensions.js'
import { buildLocalSkillsRoster } from '../../src/main/main-collaboration-knowledge-wiring.js'
import { createInputSelections } from '../../src/main/session/input-selections.js'
import type { SagePaths } from '../../src/profile/paths.js'
import { parseInputSelections, type DesktopInputSkill } from '../../src/product/app/desktop/client/client-workspace-and-inputs.js'
import { ComposerInputsEntry } from '../../src/product/app/desktop/composer/composer-inputs-entry.js'
import {
  buildComposerSlashSuggestions,
  ComposerSlashMenu,
  MAX_SLASH_VISIBLE,
} from '../../src/product/app/desktop/composer/composer-slash-and-preview.js'
import { Composer } from '../../src/product/app/desktop/composer/desktop-composer.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { SLASH_COMMAND_REGISTRY } from '../../src/product/commerce/overseas-commerce-engine.js'

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

function mount(node: React.ReactElement): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  act(() => { el.dispatchEvent(new Event('input', { bubbles: true })) })
}

function makeSkill(name: string, overrides: Partial<DesktopInputSkill> = {}): DesktopInputSkill {
  return {
    name,
    description: '技能说明',
    source: 'preset',
    provider: 'sage-overseas',
    userInvocable: true,
    modelInvocable: true,
    ...overrides,
  }
}

describe('Wave WF-8B v0.4.4 skills pool (500/1200) and Chinese slash discovery', () => {
  it('widens host skills/snapshot to 500 and preserves optional displayName', async () => {
    const skills = Array.from({ length: 540 }, (_, i) => ({
      name: `host-skill-${String(i)}`,
      ...(i === 499 ? { displayName: '第500个宿主技能' } : {}),
      description: `desc-${String(i)}`,
      source: 'user',
      provider: 'fs',
      invocation: { modelInvocable: true, userInvocable: true },
    }))
    const ctx = { get: (name: string) => (name === 'skills' ? { snapshot: async () => ({ skills, complete: true }) } : undefined) }
    const answer = await resolveBridgeCall(ctx, 'skills/snapshot')
    expect(answer.ok).toBe(true)
    if (!answer.ok) return
    const result = answer.result as { skills: Array<{ name: string; displayName?: string }> }
    expect(result.skills).toHaveLength(500)
    expect(result.skills[499]).toMatchObject({ name: 'host-skill-499', displayName: '第500个宿主技能' })
    expect('displayName' in result.skills[0]!).toBe(false)
  })

  it('keeps 500 host + 1200 local skills without clipping and backfills Chinese displayName on name collision', async () => {
    const hostRows = Array.from({ length: 520 }, (_, i) => ({
      name: i === 0 ? 'overlap-zh-skill' : `host-${String(i)}`,
      ...(i === 0 ? { displayName: 'overlap-zh-skill' } : {}),
      description: `h-${String(i)}`,
      source: 'user',
      provider: 'fs',
      userInvocable: true,
      modelInvocable: true,
    }))
    const localRows = [
      makeSkill('overlap-zh-skill', { displayName: '月度对账助手', source: 'user', provider: 'local' }),
      makeSkill('overlap-zh-skill', { displayName: '预置覆盖名', source: 'preset' }),
      ...Array.from({ length: 1210 }, (_, i) => makeSkill(`local-${String(i)}`, { displayName: `本地技能-${String(i)}` })),
    ]
    const store = createInputSelections({
      callBridge: async () => ({ ok: true, result: { skills: hostRows, complete: true } }),
      now: () => '2027-01-02T00:00:00.000Z',
      plugins: () => ({ state: 'read', rows: [] }),
      localSkills: () => localRows,
    })
    const status = await store.read({ matterRef: 'matter:pool' })
    expect(status.state).toBe('read')
    expect(status.skills).toHaveLength(500 + 1200)
    expect(status.skills[0]?.displayName).toBe('月度对账助手')
    expect(store.select({ matterRef: 'matter:pool', kind: 'skill', ref: 'host-499' })).toMatchObject({ state: 'selected' })
    expect(store.select({ matterRef: 'matter:pool', kind: 'skill', ref: 'local-1199' })).toMatchObject({ state: 'selected' })

    const parsed = parseInputSelections(status)
    expect(parsed?.skills[0]?.displayName).toBe('月度对账助手')
    expect(parsed?.skills).toHaveLength(1700)
    expect(parseInputSelections({ ...status, skills: [{ ...hostRows[0]!, displayName: 123 }] })).toBeNull()
  })

  it('passes Chinese displayName through buildLocalSkillsRoster and preserves userSkillRows precedence', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-v044-skills-'))
    cleanups.push(() => { rmSync(root, { recursive: true, force: true }) })
    const paths = { root, harnessHome: join(root, 'harness') } as SagePaths
    writeExtensionsCategoryLayer(paths, 'skills', [
      { id: 'product-selection', name: '自定义选品雷达', version: '1.0.0' },
      { id: 'my-reconcile-tool', name: '私域对账工具', version: '1.0.0' },
    ])
    for (const id of ['product-selection', 'my-reconcile-tool']) {
      mkdirSync(join(paths.harnessHome, 'skills', id), { recursive: true })
      writeFileSync(join(paths.harnessHome, 'skills', id, 'SKILL.md'), '---\nname: test\ndescription: demo\n---\nbody\n')
    }
    const roster = buildLocalSkillsRoster(paths)
    expect(roster.find((s) => s.name === 'product-selection')).toMatchObject({ source: 'user', displayName: '自定义选品雷达' })
    expect(roster.find((s) => s.name === 'my-reconcile-tool')).toMatchObject({ source: 'user', displayName: '私域对账工具' })
    expect(roster.find((s) => s.name === 'p2s-multi-currency-pnl-reconciliation')?.displayName).toBe('多币种P&L对账')
  })

  it('ranks slug prefix > Chinese title prefix > title/desc substring, renders Chinese title + /slug, and caps slash DOM at 40', () => {
    const skills: DesktopInputSkill[] = [
      makeSkill('desc-only-reconcile', { displayName: '财务报表', description: '支持对账与汇总' }),
      makeSkill('p2s-multi-currency-pnl-reconciliation', { description: '跨币种核算' }),
      makeSkill('reconcile-prefix', { displayName: '对账核销台', description: '先对账' }),
      makeSkill('p2s-causal-voc-sentiment-attribution', { description: '评论因果分析' }),
      makeSkill('p2s-multilingual-customer-service-translation', { description: '客服翻译' }),
      makeSkill('product-selection', { description: '循证选品' }),
      makeSkill('market-insight-product-selection', { description: '市场机会' }),
      makeSkill('reconcile-slug-item', { displayName: '结算工具', description: 'slug hit' }),
      ...Array.from({ length: 80 }, (_, i) => makeSkill(`bulk-skill-${String(i)}`, { displayName: `批量对账项-${String(i)}` })),
    ]
    const selections = {
      state: 'read' as const,
      skills,
      skillsNote: null,
      plugins: [],
      pluginsNote: null,
      selected: [],
      code: null,
      at: '2027-01-02T00:00:00.000Z',
    }

    const byReconcile = buildComposerSlashSuggestions({ slashPrefix: '/对账', registry: SLASH_COMMAND_REGISTRY, inputSelections: selections })
    expect(byReconcile).toHaveLength(MAX_SLASH_VISIBLE)
    expect(byReconcile[0]?.command).toBe('/reconcile-prefix')
    expect(byReconcile.some((item) => item.command === '/p2s-multi-currency-pnl-reconciliation')).toBe(true)

    const bySlugPrefix = buildComposerSlashSuggestions({ slashPrefix: '/reconcile', registry: SLASH_COMMAND_REGISTRY, inputSelections: selections })
    expect(bySlugPrefix[0]?.command).toBe('/reconcile-prefix')
    expect(bySlugPrefix[1]?.command).toBe('/reconcile-slug-item')

    const bySentiment = buildComposerSlashSuggestions({ slashPrefix: '/情绪', registry: SLASH_COMMAND_REGISTRY, inputSelections: selections })
    expect(bySentiment.map((i) => i.command)).toEqual(expect.arrayContaining([
      '/p2s-causal-voc-sentiment-attribution',
      '/p2s-multilingual-customer-service-translation',
    ]))

    const bySelection = buildComposerSlashSuggestions({ slashPrefix: '/选品', registry: SLASH_COMMAND_REGISTRY, inputSelections: selections })
    expect(bySelection[0]?.command).toBe('/product-selection')
    expect(bySelection.some((i) => i.command === '/market-insight-product-selection')).toBe(true)

    const menuDom = mount(createElement(ComposerSlashMenu, {
      items: [...byReconcile, makeSkill('extra-over-cap')].map((x) => ('command' in x ? x : { command: `/${x.name}`, syntax: `/${x.name}`, summary: 'extra', kind: 'skill' as const, skillName: x.name })),
      activeIndex: 0,
      onPick: () => {},
    }))
    expect(menuDom.querySelectorAll('[role="option"]')).toHaveLength(40)
    const firstOpt = menuDom.querySelector('[aria-label="选用斜杠指令 /reconcile-prefix"]')!
    expect(firstOpt.querySelector('.composer-slash-head strong')?.textContent).toBe('对账核销台')
    expect(firstOpt.querySelector('.composer-slash-head small')?.textContent).toBe('/reconcile-prefix')

    // Composer integration: typing /选品 is no longer blocked by ASCII-only pre-filter
    let draft = '/选品'
    const composerDom = mount(createElement(Composer, {
      draft,
      changeDraft: (next: string) => { draft = next },
      notice: '',
      setNotice: () => {},
      navigate: () => {},
      busy: false,
      uncertain: false,
      hasSession: true,
      executing: false,
      paused: false,
      contextUsage: null,
      workspaceRoot: undefined,
      onAction: async () => {},
      modelRoutesController: createModelRoutesController({ refresh: () => {}, navigateToSettings: () => {} }),
      inputSelections: selections,
    }))
    expect(composerDom.querySelector('[aria-label="选用斜杠指令 /product-selection"]')).not.toBeNull()
  })

  it('supports Chinese search, Chinese display labels, and 60-item cap inside ComposerInputsEntry', () => {
    const skills: DesktopInputSkill[] = [
      makeSkill('product-selection', { description: '循证选品' }),
      ...Array.from({ length: 85 }, (_, i) => makeSkill(`pnl-skill-${String(i)}`, { displayName: `对账模板-${String(i)}` })),
    ]
    const dom = mount(createElement(ComposerInputsEntry, {
      open: true,
      onOpenChange: () => {},
      inputSelections: {
        state: 'read',
        skills,
        skillsNote: null,
        plugins: [],
        pluginsNote: null,
        selected: [],
        code: null,
        at: '2027-01-02T00:00:00.000Z',
      },
      navigate: () => {},
      onPickSkill: () => {},
    }))
    act(() => { dom.querySelector<HTMLButtonElement>('button[role="menuitem"][aria-label="技能"]')!.click() })
    expect(dom.querySelectorAll('button[aria-label^="选择技能 "]')).toHaveLength(60)
    const search = dom.querySelector<HTMLInputElement>('input[aria-label="搜索技能"]')!
    setInputValue(search, '选品')
    const matched = dom.querySelectorAll<HTMLButtonElement>('button[aria-label^="选择技能 "]')
    expect(matched).toHaveLength(1)
    expect(matched[0]?.getAttribute('aria-label')).toBe('选择技能 product-selection')
    expect(matched[0]?.textContent).toContain('选品分析')
    setInputValue(search, '对账')
    expect(dom.querySelectorAll('button[aria-label^="选择技能 "]')).toHaveLength(60)
  })
})
