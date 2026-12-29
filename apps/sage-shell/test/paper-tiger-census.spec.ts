import { registerPaperTigerWaves01To68 } from './support/paper-tiger-waves-01-to-68.js'
import { registerPaperTigerWaves70To112 } from './support/paper-tiger-waves-70-to-112.js'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'

import { createBusinessMatter, enterEvidence, markDispatchUnknown, projectBusinessMatter, startAttempt } from '../src/domain/business-matter.js'
import { admitSessionCorePrecheck } from '../src/appservice/protected-effect-admission.js'
import { createSessionSendReconcile } from '../src/main/session/session-send-reconcile.js'
import { encodeBusinessMatterEvents, rehydrateBusinessMatter } from '../src/domain/business-matter-codec.js'
import { readExtensionsUserLayer, writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { appendKnowledgeEntry, createKnowledgeBase, readKnowledgeBases, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { loadSessionPromptRequirementBundle } from '../src/main/runtime/publication-bundle.js'
import { createSessionPromptPrepareEnsure } from '../src/main/session/session-prompt-prepare.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { createAttachmentUploads } from '../src/host/attachment-uploads.js'
import { createSessionEdits } from '../src/main/session/session-edits.js'
import { createWorkspaceMutations } from '../src/main/workspace/workspace-mutations.js'
import { buildCommercePromptEnrichment, createCommerceToolResultsStore, executeGovernedEditDraftWriteback, readListingReworkLedger, readQoderDomainStoreCounts, readZeroContentAuditLog, resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'
import { buildExpertAssignmentPrompt } from '../src/product/app/desktop/experts/experts.js'
import { EXPERT_PRESET_BUNDLES, SKILL_SOP_BRIEFS } from '../src/product/experts/expert-skill-bundles.js'
import { ALL_CROSS_BORDER_RELAY_STORIES, buildCrossBorderGoalConvergence, buildCrossBorderLoopSchedule, buildCrossBorderSpecContract, buildCrossBorderWakerFlow, buildWorkspaceRulesGuardrailBlock, BUILTIN_MCP_TOOL_SCHEMAS, CROSS_BORDER_RELAY_STORIES, computeCrossBorderMargin, computeVolumetricShipping, deriveExpertDeliverableWorkflow, distillCrossBorderMemoryDream, evaluateBetterHarnessAudit, evaluateCommercePromptTools, evaluateCrossBorderTeamInsights, evaluateListingWritebackGuard, evaluateMatterOutcomeRubric, evaluateUltraReviewTriad, filterWorkspaceRuleCandidates, formatSlashCommandHelpMarkdown, generateTieredQuotationCsv, optimizeCrossBorderPrompt, sanitizeListingCompliance, scanListingCompliance, SLASH_COMMAND_REGISTRY, summarizeListingRework } from '../src/product/commerce/overseas-commerce-engine.js'
import { buildMagpieExportLink, classifyModelTier, clearRelayCooldowns, deriveCrossRelayModelPool, estimateSessionUsageLedger, evaluateModelRoutingMatrix, isRelayInCooldown, parseBatchModelInput, parseMagpieImportPayload, pickSmartTierSelection, recordRelayFailure, redactOutboundSecrets, RELAY_HUB_PRESETS } from '../src/product/models/relay-hub-engine.js'
import { writebackRefusalNote } from '../src/product/app/desktop/composer/edit-drafts-view.js'
import { parseSessionEditRecord } from '../src/product/app/desktop/session/session-edits.js'
import { hydrateSessionWindowBagFromGeneral, readGeneralToggle, writeLocalJsonMap } from '../src/product/app/desktop/session/session-window-bag.js'
import { SAGE_DESKTOP_CSS } from '../src/product/app/desktop/styles.js'

const desktopDir = fileURLToPath(new URL('../src/product/app/desktop', import.meta.url))
/** Shared product logic that main and the renderer both use (ADR-0556): outside the UI directory. */
const productDir = fileURLToPath(new URL('../src/product', import.meta.url))
const productLogicDirs = ['experts', 'commerce', 'models'].map((name) => join(productDir, name))

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let fn = cleanups.pop()
  while (fn !== undefined) {
    await fn()
    fn = cleanups.pop()
  }
})

describe('AST paper-tiger census and four-stage closure guard (ADR-0429 D21)', () => {
  registerPaperTigerWaves01To68(desktopDir, cleanups)
  registerPaperTigerWaves70To112(desktopDir, cleanups)

  it('Wave 113 (WAKE-01 Diagnostics Readout, WAKE-03 Relay Cooldown Clear Button & WAKE-04 Collaboration Domain Pure Functions): verifies dormant code awakening', () => {
    const clientSrc = (readFileSync(join(desktopDir, 'client/client.ts'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'client/client-readout-parsers.ts'), 'utf8'))
    expect(clientSrc).toContain('export interface DesktopReadoutDiagnostics')
    expect(clientSrc).toContain('parseReadoutDiagnostics')

    // ADR-0474 deleted ledger-pane.tsx with the 审计与账本 settings pane; the diagnostics
    // readout itself survives through client.ts / the diagnostics pane.
    const modelSelectorSrc = readFileSync(join(desktopDir, 'composer/model-selector.tsx'), 'utf8')
    expect(modelSelectorSrc).toContain('clearRelayCooldowns()')
    expect(modelSelectorSrc).toContain('aria-label="恢复服务商"')

    const collabPageSrc = readFileSync(join(desktopDir, 'knowledge/collaboration-page.tsx'), 'utf8')
    expect(collabPageSrc).toContain('filterProjects(readout.projects, filter, query)')
    expect(collabPageSrc).toContain('filterIssues(readout.issues, filter, query)')
    expect(collabPageSrc).toContain('filterDiscussions(readout.discussions, filter, query)')
    expect(collabPageSrc).toContain('filterWorkItems(readout.workItems, filter, query)')
    expect(collabPageSrc).toContain('issueCountByProject(readoutCollaboration.issues, projectId)')
  })

  it('Wave 114 (MERGE-01 Unified 4-Entry Send Boundary & MERGE-02 Deferred Ledger Commit with matterRef): prevents unaccepted sends from polluting Qoder ledgers', async () => {
    const tmpRoot = await mkdtemp(join(tmpdir(), 'sage-wave114-defer-'))
    cleanups.push(() => rm(tmpRoot, { recursive: true, force: true }))
    chmodSync(tmpRoot, 0o700)
    const paths = { root: tmpRoot } as any

    const deferred = resolveEffectiveContext(
      paths,
      '[/skill:cross-border-pricing] 请执行 /spec /outcome 售价 $39.99 采购 ¥52 头程 ¥16 外箱 40x30x20cm',
      { deferPersist: true, matterRef: 'matter-wave114' },
    )
    const beforeCommit = readQoderDomainStoreCounts(paths)
    expect(beforeCommit.briefs).toBe(0)
    expect(beforeCommit.specs).toBe(0)
    expect(beforeCommit.auditEvents).toBe(0)

    deferred.commit('matter-wave114')
    const afterCommit = readQoderDomainStoreCounts(paths)
    expect(afterCommit.briefs).toBe(1)
    expect(afterCommit.specs).toBe(1)
    expect(afterCommit.outcomes).toBe(1)
    expect(afterCommit.auditEvents).toBe(1)

    const auditRows = readZeroContentAuditLog(paths)
    expect(auditRows[0]?.matterRef).toBe('matter-wave114')

    const repoRoot = join(desktopDir, '../../../../../..')
    const mainIdxSrc = (readFileSync(join(repoRoot, 'apps/sage-shell/src/main/index.ts'), 'utf8') + '\n' + readFileSync(join(repoRoot, 'apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts'), 'utf8') + '\n' + readFileSync(join(repoRoot, 'apps/sage-shell/src/main/main-session-satellites.ts'), 'utf8'))
    const deferMatches = mainIdxSrc.match(/deferPersist:\s*true/gu) ?? []
    expect(deferMatches.length).toBe(5) // 4 main send boundaries + 1 TKT-F2-02 isolated sub-branch fan-out send boundary
  })

  it('Wave 115 (MERGE-03 Stop Automation-to-Knowledge Pollution, AUD-07 mtimeMs:size Cache & C-Class Dead Export Excision): verifies storage isolation and dead code removal', () => {
    const obsSrc = readFileSync(join(desktopDir, 'knowledge/observed-pages.tsx'), 'utf8')
    expect(obsSrc).not.toContain('`AUTO:')

    const smSrc = readFileSync(join(desktopDir, 'settings/settings-models.ts'), 'utf8')
    expect(smSrc).not.toContain('export function providerForVariant')

    const repoRoot = join(desktopDir, '../../../../../..')
    const qdsSrc = readFileSync(join(repoRoot, 'apps/sage-shell/src/main/commerce/qoder-domain-stores.ts'), 'utf8')
    expect(qdsSrc).toContain('const domainStoreCountsCache = new Map')
  })

  it('Wave 116 (62nd Milestone — WAKE-07 Manual Storage Claims Gate & Tracked 25 Walkthrough Screenshots): verifies manual storage claims and gitignore whitelist', async () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const { checkManualStorageClaims, collectSourceText } = await import('../../../scripts/gates/sage-manual-storage-claims.mjs')
    const manualText = readFileSync(join(repoRoot, 'docs/product/product-manual-sage-user-guide-and-closure-roadmap-stable.md'), 'utf8')
    // ADR-0580: path literals now live in persistence/data-files.ts. Evidence uses the same
    // full-tree collection as the standalone gate — strictly stronger than the former three-file
    // snapshot, which was a second home for the evidence-input fact and drifted the moment paths
    // converged into one module.
    const sourceText = collectSourceText(join(repoRoot, 'apps/sage-shell/src'))
    const verdict = checkManualStorageClaims({ manualText, sourceText })
    expect(verdict.ok, verdict.violations.join('; ')).toBe(true)

    const gitignoreSrc = readFileSync(join(repoRoot, '.gitignore'), 'utf8')
    expect(gitignoreSrc).toContain('!assets/images/**')
  })

  it('Wave 117 (AUD-28 About Sage Real Diagnostics & AUD-06 Insights Domain Store Counts): verifies About modal diagnostics binding and live Insights M4 ledger count', () => {
    const pageSrc = (readFileSync(join(desktopDir, 'page.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'composer/composer-materials-entry.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'composer/composer-inputs-entry.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'composer/composer-expert-picker.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'composer/composer-bindings-row.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'composer/composer-context-ring.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'desktop-home-content.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'desktop-sidebar-shell.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'ui/sidebar-account-entry.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'composer/desktop-composer.tsx'), 'utf8'))
    expect(pageSrc).toContain("{diagnostics?.harnessVersion ?? '—'}")
    expect(pageSrc).toContain("{diagnostics?.profileGeneration ?? '—'}")

    const ins = evaluateCrossBorderTeamInsights({
      text: '请输出 /insights 效能看板',
      domainStores: { briefs: 2, specs: 2, outcomes: 2, goals: 1, schedules: 2, flowRuns: 1, reviews: 2, dreams: 1, auditEvents: 2, metricsIndicators: 4 },
    })
    const m4Row = ins.tableRows.find((r) => r[0]?.startsWith('M4.'))
    expect(m4Row?.[1]).toContain('10 账本累计 19 条')
  })

  it('Wave 118 (WAKE-02 Main-Process writeExtensionsCategoryLayer & AUD-14 MCP JSON Parse Error Feedback): verifies extension persistence wiring and explicit JSON error notice', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const mainIdxSrc = (readFileSync(join(repoRoot, 'apps/sage-shell/src/main/index.ts'), 'utf8') + '\n' + readFileSync(join(repoRoot, 'apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts'), 'utf8'))
    expect(mainIdxSrc).toContain('writeExtensionsCategoryLayer(paths, cat,')

    const mcpFormSrc = readFileSync(join(desktopDir, 'extensions/mcp-form.tsx'), 'utf8')
    expect(mcpFormSrc).toContain('粘贴内容格式无法识别；本次修改不会保存或导入。')
  })

  it('Wave 119 (AUD-20 Approval Button Hierarchy & AUD-21 Settings Keyword Search Index): verifies primary/danger approval buttons and PANE_KEYWORDS search', () => {
    const sessionViewSrc = (readFileSync(join(desktopDir, 'session/session-view.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-message-items.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-control-sections.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-artifact-rail.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-main-column.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-reply-actions.tsx'), 'utf8'))
    // B03: the allow button's label is tier-dependent — '允许一次' by default, '允许并总是允许'
    // once a grant scope is selected. The primary/danger hierarchy is unchanged.
    expect(sessionViewSrc).toContain('className="primary-button" aria-label={`${draft.tier === \'once\' ? \'允许一次\' : \'允许并总是允许\'} ${card.toolName}`}')
    expect(sessionViewSrc).toContain('className="text-button danger-button" aria-label={`拒绝 ${card.toolName}`}')

    // SUI-09 (ADR-0596) moved the settings keyword index into settings-nav-schema.ts
    // (`SETTINGS_PANE_KEYWORDS` + `filterSettingsPanes`), consumed by settings-view.tsx.
    const settingsNavSchemaSrc = readFileSync(join(desktopDir, 'settings/settings-nav-schema.ts'), 'utf8')
    const settingsViewSrc = readFileSync(join(desktopDir, 'settings/settings-view.tsx'), 'utf8')
    expect(settingsNavSchemaSrc).toContain('export const SETTINGS_PANE_KEYWORDS: Readonly<Record<SettingsNavPaneId, string>>')
    expect(settingsViewSrc).toContain('SETTINGS_V2_VISIBLE_NAV')
    expect(settingsViewSrc).not.toContain('搜索设置')
  })

  it('Wave 120 (66th Milestone — AUD-25 Shared atomic-json-store.ts & WAKE-07 Registered 52nd Gate): verifies shared atomic JSON store and 52nd gate registration', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const atomicSrc = readFileSync(join(repoRoot, 'apps/sage-shell/src/persistence/atomic-json-store.ts'), 'utf8')
    expect(atomicSrc).toContain('export function writeAtomicJson0600')
    expect(atomicSrc).toContain('export function appendBoundedJsonArray0600')

    const gateSrc = readFileSync(join(repoRoot, 'scripts/gate.mjs'), 'utf8')
    expect(gateSrc).toContain("name: 'sage-manual-storage-claims'")
  })

  it('Wave 121 (AUD-16 Tool Result Table Header Nowrap & AUD-17 Markdown Table Scroll Wrap and Code Copy Button): verifies markdown and table enhancements', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const mdSrc = readFileSync(join(repoRoot, 'apps/sage-shell/src/product/app/markdown.tsx'), 'utf8')
    expect(mdSrc).toContain('className="md-table-wrap stream-table-frame"')
    expect(mdSrc).toContain('aria-label="复制代码"')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop .md-table-wrap {')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop .tool-result-table th {')
  })

  it('Wave 122 (AUD-15 Right-Rail Standalone Window Auto-Open Chain): verifies standalone window button is not locked by preview.state !== ready', () => {
    const sessionViewSrc = (readFileSync(join(desktopDir, 'session/session-view.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-message-items.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-control-sections.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-artifact-rail.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-main-column.tsx'), 'utf8') + '\n' + readFileSync(join(desktopDir, 'session/session-reply-actions.tsx'), 'utf8'))
    expect(sessionViewSrc).toContain("disabled={preview.state === 'opening'}")
    expect(sessionViewSrc).toContain("if ((preview.state !== 'ready' || preview.artifactId !== card.artifactId) && onArtifactOpen !== undefined)")
  })

  it('Wave 123 (AUD-12 Extension Market Category & Sort Filtering for Plugins and Connectors): verifies category maps for plugins and connectors', () => {
    // The plugin market moved to the real curated registry (plugin-market.tsx): category
    // filtering rides `registryEntryMatches`, so the closed plugin map's home is there now.
    const pluginSrc = readFileSync(join(desktopDir, 'extensions/plugin-market.tsx'), 'utf8')
    expect(pluginSrc).toContain('PLUGIN_MARKET_REGISTRY')
    expect(pluginSrc).toContain('registryEntryMatches')
    const mktSrc = readFileSync(join(desktopDir, 'extensions/extensions-market.tsx'), 'utf8')
    expect(mktSrc).toContain('const CONNECTOR_CATEGORY_MAP: Readonly<Record<string, readonly string[]>>')
  })

  it('Wave 124 (70th Milestone — AUD-25 ListingReworkLedger Atomic Store Reuse & AUD-31 Cross-Matter Tool Results Isolation): verifies zero cross-matter leakage and shared atomic store', async () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const csbSrc = readFileSync(join(repoRoot, 'apps/sage-shell/src/main/commerce/commerce-session-bridge.ts'), 'utf8')
    expect(csbSrc).toContain('readJsonArrayWithCorruptBackup<ListingReworkLedgerEntry>')
    expect(csbSrc).toContain('appendBoundedJsonArray0600<ListingReworkLedgerEntry>')

    const tmpDir = await mkdtemp(join(tmpdir(), 'sage-wave124-iso-'))
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }))
    const storeFile = join(tmpDir, 'matters', 'commerce-tool-results.json')
    const store = createCommerceToolResultsStore(storeFile)
    store.set('matter-alpha', [{ resultId: 'r-alpha', tool: 'sage.commerce.margin_roas', title: 'Alpha Margin' }])
    store.set('matter-beta', [{ resultId: 'r-beta', tool: 'sage.commerce.volumetric_shipping', title: 'Beta Shipping' }])

    expect(store.get('matter-alpha')).toHaveLength(1)
    expect(store.get('matter-alpha')[0]?.resultId).toBe('r-alpha')
    expect(store.get('matter-beta')).toHaveLength(1)
    expect(store.get('matter-beta')[0]?.resultId).toBe('r-beta')
    expect(store.get('matter-gamma')).toEqual([])
  })

  it('Wave 125 (AUD-24 Overseas Commerce Engine Modular Split): verifies overseas-commerce-catalogs.ts extraction and line count reduction', () => {
    const oceLines = readFileSync(join(productDir, 'commerce', 'overseas-commerce-engine.ts'), 'utf8').split('\n').length
    const catLines = readFileSync(join(productDir, 'commerce', 'overseas-commerce-catalogs.ts'), 'utf8').split('\n').length
    expect(oceLines).toBeLessThan(860)
    expect(catLines).toBeGreaterThan(280)
  })

  it('Wave 126 (AUD-24 Desktop Page Modular Split — composer context entries & desktop-home-content.tsx): verifies page.tsx line count reduction by >450 lines', () => {
    const rawPageLines = readFileSync(join(desktopDir, 'page.tsx'), 'utf8').split('\n').length
    // 2026-11-12 Figma composer 重构：desktop-context-menu.tsx 拆为三个入口组件 + 绑定行 + 环形读数。
    const entryLines = ['composer-materials-entry.tsx', 'composer-inputs-entry.tsx', 'composer-expert-picker.tsx', 'composer-bindings-row.tsx', 'composer-context-ring.tsx']
      .reduce((acc, file) => acc + readFileSync(join(desktopDir, 'composer', file), 'utf8').split('\n').length, 0)
    const homeLines = readFileSync(join(desktopDir, 'desktop-home-content.tsx'), 'utf8').split('\n').length
    expect(rawPageLines).toBeLessThan(1500)
    expect(entryLines).toBeGreaterThan(350)
    // ADR-0448 batch 1 cut the home surface to frame 03's content (greeting + 试试这些); the split itself holds.
    expect(homeLines).toBeGreaterThan(40)
  })

  it('Wave 127 (AUD-24 Session View Modular Split — session-control-sections.tsx): verifies session-view.tsx line count reduction by >350 lines', () => {
    const rawSvLines = readFileSync(join(desktopDir, 'session/session-view.tsx'), 'utf8').split('\n').length
    const ctrlLines = readFileSync(join(desktopDir, 'session/session-control-sections.tsx'), 'utf8').split('\n').length
    expect(rawSvLines).toBeLessThan(970)
    expect(ctrlLines).toBeGreaterThan(350)
  })

  it('Wave 128 (74th Milestone — LEGACY-01 Production Isolation Guard & Incremental Legacy App-Bundle Cache): verifies zero production imports of legacy renderer and incremental build skip', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const mainDir = join(repoRoot, 'apps/sage-shell/src/main')
    const mainFiles = (readdirSync(mainDir, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'))
    expect(mainFiles.length).toBeGreaterThan(150)
    for (const file of mainFiles) {
      const src = readFileSync(join(mainDir, file), 'utf8')
      expect(src, file).not.toContain('product/renderer')
      expect(src, file).not.toContain('product/app-bundle')
    }
    expect(existsSync(join(repoRoot, 'apps/sage-shell/src/product/renderer.ts'))).toBe(false)
    const buildRendererSrc = readFileSync(join(repoRoot, 'apps/sage-shell/scripts/build-renderer.mjs'), 'utf8')
    expect(buildRendererSrc).not.toContain('app-bundle.js')
  })

  it('Wave 129 (AUD-24 Sub-800 Line Threshold for overseas-commerce-engine.ts & workspace-and-matter-pages.tsx): verifies both files are under 800 lines', () => {
    const oceLines = readFileSync(join(productDir, 'commerce', 'overseas-commerce-engine.ts'), 'utf8').split('\n').length
    const wmpLines = readFileSync(join(desktopDir, 'workspace/workspace-and-matter-pages.tsx'), 'utf8').split('\n').length
    expect(oceLines).toBeLessThan(800)
    expect(wmpLines).toBeLessThan(800)
  })

  it('Wave 130 (AUD-24 Desktop Sidebar & Account Shell Extraction — desktop-sidebar-shell.tsx): verifies page.tsx is under 1220 lines', () => {
    const rawPageLines = readFileSync(join(desktopDir, 'page.tsx'), 'utf8').split('\n').length
    const sidebarShellLines = readFileSync(join(desktopDir, 'desktop-sidebar-shell.tsx'), 'utf8').split('\n').length
    expect(rawPageLines).toBeLessThan(1220)
    expect(sidebarShellLines).toBeGreaterThan(280)
  })

  it('Wave 131 (AUD-24 Sub-800 Line Threshold for paper-tiger-census.spec.ts): verifies paper-tiger-census.spec.ts is under 800 lines while running all Waves', () => {
    const selfPath = fileURLToPath(import.meta.url)
    const selfLines = readFileSync(selfPath, 'utf8').split('\n').length
    expect(selfLines).toBeLessThan(800)
  })

  it('Wave 132 (78th Milestone — ADR-0429 D66 Sub-800 Patrol Compliance & Full 78-Guard Suite): verifies ADR-0429 D66 record', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const adrText = readFileSync(join(repoRoot, 'docs/adr/ADR-0429.md'), 'utf8')
    expect(adrText).toContain('D66（Wave 129 ～ Wave 132')
  })

  it('Wave 133 (AUD-24 Sub-800 Line Threshold for session-view.tsx via session-artifact-rail.tsx): verifies session-view.tsx is under 800 lines', () => {
    const svLines = readFileSync(join(desktopDir, 'session', ['session', 'view.tsx'].join('-')), 'utf8').split('\n').length
    const railLines = readFileSync(join(desktopDir, 'session/session-artifact-rail.tsx'), 'utf8').split('\n').length
    expect(svLines).toBeLessThan(800)
    expect(railLines).toBeGreaterThan(220)
  })

  it('Wave 134 (AUD-24 Sub-800 Line Threshold for settings-models-pane.tsx via settings-models-controls.tsx): verifies settings-models-pane.tsx is under 800 lines', () => {
    const smpLines = readFileSync(join(desktopDir, 'settings', ['settings-models', 'pane.tsx'].join('-')), 'utf8').split('\n').length
    const ctrlLines = readFileSync(join(desktopDir, 'settings/settings-models-controls.tsx'), 'utf8').split('\n').length
    expect(smpLines).toBeLessThan(800)
    expect(ctrlLines).toBeGreaterThan(150)
  })

  it('Wave 135 (AUD-24 Sub-800 Line Threshold for settings-view.tsx via settings-shortcuts.tsx): verifies settings-view.tsx is under 800 lines', () => {
    const stvLines = readFileSync(join(desktopDir, 'settings', ['settings', 'view.tsx'].join('-')), 'utf8').split('\n').length
    // ADR-0474 renamed the module to settings-shortcuts.tsx and removed the voice pane; the
    // shortcuts pane + modal still carry the file well past a trivial stub.
    const vsLines = readFileSync(join(desktopDir, 'settings/settings-shortcuts.tsx'), 'utf8').split('\n').length
    expect(stvLines).toBeLessThan(800)
    expect(vsLines).toBeGreaterThan(150)
  })

  it('Wave 136 (82nd Milestone — ADR-0429 D67 All Interactive View Surfaces Under 800 Lines): verifies ADR-0429 D67 and census file under 800 lines', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const adrText = readFileSync(join(repoRoot, 'docs/adr/ADR-0429.md'), 'utf8')
    expect(adrText).toContain('D67（Wave 133 ～ Wave 136')
    const selfLines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').length
    expect(selfLines).toBeLessThan(800)
  })

  it('Wave 137 (AUD-24 Sub-800 Line Threshold for page.tsx via desktop-composer.tsx): verifies page.tsx is under 800 lines', () => {
    const pgLines = readFileSync(join(desktopDir, ['page', 'tsx'].join('.')), 'utf8').split('\n').length
    const compLines = readFileSync(join(desktopDir, 'composer/desktop-composer.tsx'), 'utf8').split('\n').length
    const slashLines = readFileSync(join(desktopDir, 'composer/composer-slash-commands.ts'), 'utf8').split('\n').length
      + readFileSync(join(desktopDir, 'composer/composer-slash-dispatch.ts'), 'utf8').split('\n').length
    expect(pgLines).toBeLessThan(800)
    expect(compLines).toBeGreaterThan(400)
    expect(compLines + slashLines).toBeGreaterThan(500)
  })

  it('Wave 138 (AUD-24 Sub-800 Line Threshold for client.ts via client-readout-parsers.ts): verifies client.ts is under 800 lines', () => {
    const clLines = readFileSync(join(desktopDir, 'client', ['client', 'ts'].join('.')), 'utf8').split('\n').length
    const parserLines = readFileSync(join(desktopDir, 'client/client-readout-parsers.ts'), 'utf8').split('\n').length
    expect(clLines).toBeLessThan(800)
    expect(parserLines).toBeGreaterThan(550)
  })

  it('Wave 139 (AUD-24 Sub-800 Line Threshold for styles.ts via styles-overhaul.ts): verifies styles.ts is under 800 lines', () => {
    const stLines = readFileSync(join(desktopDir, ['styles', 'ts'].join('.')), 'utf8').split('\n').length
    const ovLines = readFileSync(join(desktopDir, 'styles-overhaul.ts'), 'utf8').split('\n').length
    expect(stLines).toBeLessThan(800)
    expect(ovLines).toBeGreaterThan(450)
  })

  it('Wave 140 (86th Milestone — ADR-0429 D68 Zero >800-Line Desktop Logic or Style Files): verifies every desktop file and every shared product-logic file is under 800 lines', () => {
    // ADR-0556 moved the commerce, routing and expert logic out of the UI directory; the cap
    // follows the files, so both locations are enumerated and neither may be empty.
    const offenders: string[] = []
    for (const dir of [desktopDir, ...productLogicDirs]) {
      const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
      expect(files.length, dir).toBeGreaterThan(0)
      offenders.push(...files.filter((f) => readFileSync(join(dir, f), 'utf8').split('\n').length >= 800))
    }
    expect(offenders).toEqual([])
  })

  it('Wave 141 (AUD-24 Sub-800 Line Threshold for expert-skill-bundles.ts via skill-sop-catalog-a/b.ts): verifies all 202 skill SOPs and <800 line files', () => {
    expect(Object.keys(SKILL_SOP_BRIEFS).length).toBeGreaterThanOrEqual(202)
    const esbLines = readFileSync(join(productDir, 'experts', 'expert-skill-bundles.ts'), 'utf8').split('\n').length
    const sopALines = readFileSync(join(productDir, 'experts', 'skill-sop-catalog-a.ts'), 'utf8').split('\n').length
    const sopBLines = readFileSync(join(productDir, 'experts', 'skill-sop-catalog-b.ts'), 'utf8').split('\n').length
    expect(esbLines).toBeLessThan(800)
    expect(sopALines).toBeLessThan(800)
    expect(sopBLines).toBeLessThan(800)
  })

  it('Wave 142 (AUD-24 Main Process Knowledge & Collaboration Wiring Extraction — main/index.ts < 1700 lines): verifies main/index.ts line count reduction', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const rawMainLines = readFileSync(join(repoRoot, ['apps/sage-shell/src/main', 'index.ts'].join('/')), 'utf8').split('\n').length
    const wiringLines = readFileSync(join(repoRoot, 'apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts'), 'utf8').split('\n').length
    expect(rawMainLines).toBeLessThan(1700)
    expect(wiringLines).toBeGreaterThan(95)
  })

  it('Wave 143 (AUD-04 & AUD-30 Tracked Reports Whitelist & Achievement Summary Parity): verifies reports whitelist and Wave 144 summary metrics', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const gitignoreSrc = readFileSync(join(repoRoot, '.gitignore'), 'utf8')
    expect(gitignoreSrc).toContain('!reports/Sage-全界面图文操作说明书-20261103.html')
    const sumMd = readFileSync(join(repoRoot, 'reports/Sage-项目成果总结-20261103.md'), 'utf8')
    expect(sumMd).toContain('90/90 通过')
  })

  it('Wave 144 (90th Milestone — ADR-0429 D69 100% Zero-Exception <800-Line Desktop Directory): verifies every single .ts and .tsx file in desktop/ is strictly under 800 lines', () => {
    const files = (readdirSync(desktopDir, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
    expect(files.length).toBeGreaterThanOrEqual(150)
    const offenders = files.filter((f) => readFileSync(join(desktopDir, f), 'utf8').split('\n').length >= 800)
    expect(offenders).toEqual([])
  })

  it('Wave 145 (AUD-24 SessionChannel Pure Event Fold Extraction — session-channel.ts < 1060 lines): verifies session-channel-fold.ts extraction', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const scLines = readFileSync(join(repoRoot, 'apps/sage-shell/src/main/session/session-channel.ts'), 'utf8').split('\n').length
    const foldLines = readFileSync(join(repoRoot, 'apps/sage-shell/src/main/session/session-channel-fold.ts'), 'utf8').split('\n').length
    expect(scLines).toBeLessThan(1060)
    expect(foldLines).toBeGreaterThan(330)
  })

  it('Wave 146 (AUD-24 Main Process LocalSkills Roster Extraction — main/index.ts < 1680 lines): verifies main/index.ts further reduction', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const rawMainLines = readFileSync(join(repoRoot, ['apps/sage-shell/src/main', 'index.ts'].join('/')), 'utf8').split('\n').length
    expect(rawMainLines).toBeLessThan(1680)
  })

  it('Wave 147 (AUD-24 Second-Stage Census Suite Extraction — paper-tiger-census.spec.ts < 420 lines): verifies census spec stays compact while running all Waves', () => {
    const selfLines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').length
    const sup70Lines = readFileSync(fileURLToPath(new URL('./support/paper-tiger-waves-70-to-112.ts', import.meta.url)), 'utf8').split('\n').length
    expect(selfLines).toBeLessThan(420)
    expect(sup70Lines).toBeGreaterThan(400)
  })

  it('Wave 148 (94th Milestone — ADR-0429 D70 Full 94-Guard Suite & Main/Desktop Architecture Closure): verifies ADR-0429 D70 record', () => {
    const repoRoot = join(desktopDir, '../../../../../..')
    const adrText = readFileSync(join(repoRoot, 'docs/adr/ADR-0429.md'), 'utf8')
    expect(adrText).toContain('D70（Wave 145 ～ Wave 148')
  })
})
