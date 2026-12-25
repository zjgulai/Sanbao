#!/usr/bin/env node
/**
 * Deterministic App-UI U0–U3.5 Closure Verifier (`scripts/acceptance/verify-appui-closure.mjs`).
 *
 * Cross-checks `/private/tmp/sage-appui-u0/` (overridable via `SAGE_APPUI_U0_DIR`) against
 * current repository sources, gates, and T-09 evidence summaries.
 *
 * Exits `0` when ALL checks pass (`0 OPEN`), or `1` when any item is OPEN.
 * Gate hygiene: pure ESM + `node:fs` only (zero child_process spawning),
 * dynamic `repoRoot` discovery via `import.meta.url`, zero hardcoded user home paths.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  D04_05_FORBIDDEN_RULES,
  WAVE_U1_FORBIDDEN_RULES,
  checkUiTerminology,
  collectTerminologyAssetCopy,
  collectTerminologyFiles,
  collectTerminologySkillCopy,
} from '../gates/gate-ui-terminology.mjs'
import { PIN as STITCH_PIN, checkStitchBaselineIntegrity } from '../gates/stitch-baseline-integrity.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const u0Dir = process.env.SAGE_APPUI_U0_DIR ?? join('/private/tmp', 'sage-appui-u0')

function readText(relPath) {
  return readFileSync(join(repoRoot, relPath), 'utf8')
}

function readJsonAbs(absPath) {
  if (!existsSync(absPath)) {
    throw new Error(`Missing required file: ${absPath}`)
  }
  return JSON.parse(readFileSync(absPath, 'utf8'))
}

function walkTsFiles(dirAbs, out = []) {
  for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
    const full = join(dirAbs, entry.name)
    if (entry.isDirectory()) {
      walkTsFiles(full, out)
    } else if (/\.(?:ts|tsx)$/u.test(entry.name) && !/\.spec\.tsx?$/u.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const checks = []
function runCheck(id, title, fn) {
  try {
    const detail = fn()
    checks.push({ id, title, status: 'VERIFIED', detail })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    checks.push({ id, title, status: 'OPEN', detail: message })
  }
}

function assertCond(cond, message) {
  if (!cond) throw new Error(message)
}

// Preload shared reports once
const desktopRootAbs = join(repoRoot, 'apps/sage-shell/src/product/app/desktop')
const desktopFiles = walkTsFiles(desktopRootAbs)
const desktopCombined = desktopFiles.map((f) => readFileSync(f, 'utf8')).join('\n')

const report155 = readJsonAbs(join(u0Dir, 'u35-resealed-155-report.json'))
const geom155 = readJsonAbs(join(u0Dir, 'u35-resealed-155-geometry.json'))
const audit121 = readJsonAbs(join(u0Dir, 'agent-desktop-full-audit-report.json'))
const app13Summary = readJsonAbs(join(repoRoot, 'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-app-pages-13/app-pages-13-summary.json'))
const pilotSummary = readJsonAbs(join(repoRoot, 'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-pilot/pilot-summary.json'))

// ============================================================================
// P0-01..07 (7/7)
// ============================================================================

runCheck('P0-01', 'UI terminology 0 violations (Wave U1 + 24 D04-05) & internal tag stripping', () => {
  assertCond(WAVE_U1_FORBIDDEN_RULES.length >= 8, `Expected >=8 WAVE_U1_FORBIDDEN_RULES, got ${WAVE_U1_FORBIDDEN_RULES.length}`)
  assertCond(D04_05_FORBIDDEN_RULES.length === 24, `Expected 24 D04_05_FORBIDDEN_RULES, got ${D04_05_FORBIDDEN_RULES.length}`)
  const assetCopy = collectTerminologyAssetCopy(repoRoot)
  const skillCopy = collectTerminologySkillCopy(repoRoot)
  const res = checkUiTerminology({
    files: collectTerminologyFiles(repoRoot),
    assets: [...assetCopy.fragments, ...skillCopy.fragments],
    assetIssues: [...assetCopy.issues, ...skillCopy.issues],
  })
  assertCond(res.passed && res.violations.length === 0, `gate-ui-terminology violations (${res.violations.length}): ${res.violations.slice(0, 3).join(' | ')}`)

  const msgItems = readText('apps/sage-shell/src/product/app/desktop/session/session-message-items.tsx')
  const memCand = readText('apps/sage-shell/src/main/memory/memory-candidates.ts')
  const mainLog = readText('apps/sage-shell/src/main/observability/main-logger.ts')
  for (const [name, src] of [['session-message-items.tsx', msgItems], ['memory-candidates.ts', memCand], ['main-logger.ts', mainLog]]) {
    assertCond(src.includes('<sage_context_bar>') && src.includes('<sage_output_guideline>'), `${name} must strip <sage_context_bar> & <sage_output_guideline>`)
  }
  return `terminology=0 violations (WAVE_U1=${WAVE_U1_FORBIDDEN_RULES.length}, D04_05=${D04_05_FORBIDDEN_RULES.length}); tag-strip=3/3`
})

runCheck('P0-02', 'A08e 3 tiers / 3 deliverables / 5 experts / solid-disabled / 0 ledger', () => {
  const card = readText('apps/sage-shell/src/product/app/desktop/session/session-sentiment-workflow-card.tsx')
  const contract = readText('apps/sage-shell/src/product/app/desktop/extensions/store-run-contract.ts')
  const delivery = readText('apps/sage-shell/src/product/app/desktop/session/delivery-acceptance-card.tsx')
  for (const tier of ["['ok',", "['low',", "['insufficient',"]) {
    assertCond(card.includes(tier), `A08e missing sample tier ${tier}`)
  }
  for (const kind of ["kind: 'report'", "kind: 'reviews'", "kind: 'topics'"]) {
    assertCond(card.includes(kind), `A08e missing deliverable ${kind}`)
  }
  const handoffsBlock = /export const EXPERT_HANDOFFS\s*=\s*\[([\s\S]*?)\]/u.exec(contract)?.[1] ?? ''
  const expertCount = (handoffsBlock.match(/expertId\s*:/gu) ?? []).length
  assertCond(expertCount === 5, `Expected 5 EXPERT_HANDOFFS, got ${expertCount}`)
  assertCond(card.includes('ds1-solid-disabled'), 'A08e missing solid-disabled class')
  assertCond(!card.includes('查看执行台账') && !delivery.includes('查看执行台账'), 'A08e / delivery card must have 0 查看执行台账')
  return `tiers=3 deliverables=3 experts=${expertCount} solid-disabled=true ledger=0`
})

runCheck('P0-03', 'A08f 4/4 calculators / abstain "-" / symmetric border-t / 0 "演示剧本 · "', () => {
  const calc = readText('apps/sage-shell/src/product/app/desktop/session/DeterministicCalculatorCard.tsx')
  const css = readText('apps/sage-shell/src/product/app/desktop/session/styles-session.ts')
  const kinds = [
    'gross_margin_breakeven_roas',
    'first_leg_dimensional_freight',
    'listing_compliance_threshold',
    'tiered_1688_procurement_quote',
  ]
  for (const kind of kinds) {
    assertCond(calc.includes(`case '${kind}':`), `A08f missing calculator branch ${kind}`)
  }
  assertCond(calc.includes('det-calc-value-missing">-<'), 'A08f missing abstain "-" value')
  assertCond(/\.det-calc-card \.det-calc-actions\s*\{[^}]*border-top:\s*1px solid/u.test(css), 'A08f footer missing symmetric border-top')
  const allSrcFiles = walkTsFiles(join(repoRoot, 'apps/sage-shell/src'))
  const demoHits = allSrcFiles.filter((f) => readFileSync(f, 'utf8').includes('演示剧本 · '))
  assertCond(demoHits.length === 0, `Found forbidden "演示剧本 · " in ${demoHits.join(', ')}`)
  return `calculators=4/4 abstain="-" footerBorderTop=true demoScriptHits=0`
})

runCheck('P0-04', '0 .shell-topline & screen 70 focus({ preventScroll: true })', () => {
  const toplineHits = desktopFiles.filter((f) => readFileSync(f, 'utf8').includes('shell-topline'))
  assertCond(toplineHits.length === 0, `Found .shell-topline in ${toplineHits.join(', ')}`)
  const modelsControls = readText('apps/sage-shell/src/product/app/desktop/settings/settings-models-controls.tsx')
  assertCond(modelsControls.includes('focus({ preventScroll: true })'), 'Screen 70 settings-models-controls.tsx missing focus({ preventScroll: true })')
  const preventScrollTotal = (desktopCombined.match(/focus\(\{\s*preventScroll:\s*true\s*\}\)/gu) ?? []).length
  assertCond(preventScrollTotal >= 8, `Expected >=8 focus({ preventScroll: true }) calls in desktop, got ${preventScrollTotal}`)
  return `shellTopline=0 screen70PreventScroll=true totalDesktopPreventScroll=${preventScrollTotal}`
})

runCheck('P0-05', 'A17 .market-card-actions flex-wrap: wrap', () => {
  const overhaul = readText('apps/sage-shell/src/product/app/desktop/styles-overhaul.ts')
  assertCond(/\.market-card-actions\s*\{[^}]*flex-wrap:\s*wrap/u.test(overhaul), '.market-card-actions missing flex-wrap: wrap')
  return 'market-card-actions flex-wrap=wrap'
})

runCheck('P0-06', '03 Home safe center & .home-updater-float conditional mount', () => {
  const v2Shell = readText('apps/sage-shell/src/product/app/desktop/ui/styles-v2-shell.ts')
  const pageTsx = readText('apps/sage-shell/src/product/app/desktop/page.tsx')
  const pillTsx = readText('apps/sage-shell/src/product/app/desktop/ui/topline-updater-pill.tsx')
  assertCond(/\.home-page:has\(\.welcome-content\.sg-home\)[^}]*justify-content:\s*safe center/u.test(v2Shell), '03 Home missing justify-content: safe center')
  assertCond(/\.home-updater-float\s*\{[^}]*position:\s*absolute/u.test(v2Shell), '.home-updater-float missing absolute positioning')
  assertCond(pageTsx.includes('const showHomeUpdaterFloat = taskSurface && !sessionActiveView && hasActiveUpdaterState(activeUpdater)'), 'page.tsx missing showHomeUpdaterFloat guard')
  assertCond(pageTsx.includes('{showHomeUpdaterFloat') && pageTsx.includes('<div className="home-updater-float"><ToplineUpdaterPill'), 'page.tsx missing conditional .home-updater-float mount')
  assertCond(pillTsx.includes('if (!hasActiveUpdaterState(updater))') && pillTsx.includes('return null'), 'ToplineUpdaterPill must return null when idle')
  return 'safeCenter=true homeUpdaterFloat=conditional-mount idleReturnsNull=true'
})

runCheck('P0-07', 'app13-workflow & app13-settings-billing passed + store-workflow-section settled state', () => {
  const wf = app13Summary.screens.find((s) => s.id === 'app13-workflow-1440x900')
  const sb = app13Summary.screens.find((s) => s.id === 'app13-settings-billing-1440x900')
  assertCond(wf?.verdict === 'passed', `app13-workflow verdict=${String(wf?.verdict)}`)
  assertCond(sb?.verdict === 'passed', `app13-settings-billing verdict=${String(sb?.verdict)}`)
  const sws = readText('apps/sage-shell/src/product/app/desktop/extensions/store-workflow-section.tsx')
  assertCond(sws.includes("probeReadyRef.current = true") && sws.includes("setProbe('ready')"), 'store-workflow-section.tsx missing settled ready probe handling')
  return `app13-workflow=${wf.verdict} app13-settings-billing=${sb.verdict} storeWorkflowSettled=true`
})

// ============================================================================
// P1-01..07 (7/7)
// ============================================================================

runCheck('P1-01', 'evo-contracts.ts 38/38 exported symbols consumed in desktop & production sources', () => {
  const evoSrc = readText('apps/sage-shell/src/domain/evo-contracts.ts')
  const exported = []
  for (const m of evoSrc.matchAll(/^export\s+(?:async\s+)?(?:function|const|interface|type|class|enum)\s+([A-Za-z0-9_]+)/gmu)) {
    exported.push(m[1])
  }
  assertCond(exported.length === 38, `Expected 38 exported symbols in evo-contracts.ts, got ${exported.length}`)
  const prodFiles = walkTsFiles(join(repoRoot, 'apps/sage-shell/src'))
    .filter((f) => !f.includes('/web-harness/') && !f.endsWith('/domain/evo-contracts.ts'))
  const prodCombined = prodFiles.map((f) => readFileSync(f, 'utf8')).join('\n')
  const zeroDesktop = exported.filter((sym) => !new RegExp(`\\b${sym}\\b`, 'u').test(desktopCombined))
  const zeroProd = exported.filter((sym) => !new RegExp(`\\b${sym}\\b`, 'u').test(prodCombined))
  assertCond(zeroDesktop.length === 0, `evo-contracts zeroDesktopConsumers (${zeroDesktop.length}): ${zeroDesktop.join(', ')}`)
  assertCond(zeroProd.length === 0, `evo-contracts zeroProductionConsumers (${zeroProd.length}): ${zeroProd.join(', ')}`)
  return `exported=${exported.length}/38 zeroDesktopConsumers=0 zeroProductionConsumers=0`
})

runCheck('P1-02', 'session-rail-sections.tsx requestId in data-reason & 0 visible uppercase Credits', () => {
  const rail = readText('apps/sage-shell/src/product/app/desktop/session/session-rail-sections.tsx')
  assertCond(rail.includes('data-reason={') && rail.includes('outcome.requestId'), 'session-rail-sections.tsx must place requestId in data-reason')
  assertCond(!/\bCredits\b/u.test(rail), 'session-rail-sections.tsx must contain 0 uppercase Credits')
  return 'requestIdInDataReason=true uppercaseCredits=0'
})

runCheck('P1-03', 'Zone 0 inline 11 / topline 0 (source + u35-resealed-155-geometry.json)', () => {
  const pageTsx = readText('apps/sage-shell/src/product/app/desktop/page.tsx')
  const pageHeader = readText('apps/sage-shell/src/product/app/desktop/ui/page-header.tsx')
  assertCond(pageTsx.includes('isZone0PrimaryPage') && pageHeader.includes('sg-page-header-zone0'), 'Missing Zone 0 inline wiring in page.tsx / page-header.tsx')
  const toplineCount = geom155.perScreenResults.filter((s) => s.zone0?.hasToplineBar === true).length
  const statusInlineCount = geom155.perScreenResults.filter((s) => s.zone0?.statusInPageHeader === true).length
  const bellInlineCount = geom155.perScreenResults.filter((s) => s.zone0?.bellInPageHeader === true).length
  assertCond(toplineCount === 0, `Expected 0 topline bars in 155-screen geometry, got ${toplineCount}`)
  assertCond(statusInlineCount === 11 && bellInlineCount === 11, `Expected 11 Zone 0 inline screens, got status=${statusInlineCount} bell=${bellInlineCount}`)
  return `zone0Inline=${statusInlineCount} bellInline=${bellInlineCount} topline=${toplineCount}`
})

runCheck('P1-04', 'Detail drawers dialog+aria-modal + oklab scrim (0 srgb) & A10a no dark scrim', () => {
  const drawerFiles = [
    'apps/sage-shell/src/product/app/desktop/extensions/workflow-detail-drawer.tsx',
    'apps/sage-shell/src/product/app/desktop/extensions/market-plugin-drawer.tsx',
    'apps/sage-shell/src/product/app/desktop/extensions/connector-drawer.tsx',
    'apps/sage-shell/src/product/app/desktop/extensions/access-plan-pairing-drawer.tsx',
    'apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-drawer.tsx',
  ]
  for (const rel of drawerFiles) {
    const src = readText(rel)
    assertCond(src.includes('role="dialog"') && src.includes('aria-modal="true"') && src.includes('sage-drawer-scrim'), `${rel} missing dialog/aria-modal/sage-drawer-scrim`)
  }
  const drawerCss = readText('apps/sage-shell/src/product/app/desktop/extensions/styles-plugin-drawer.ts')
  assertCond(drawerCss.includes('.sage-drawer-scrim') && drawerCss.includes('color-mix(in oklab'), 'styles-plugin-drawer.ts missing oklab .sage-drawer-scrim')
  const srgbHits = desktopFiles.filter((f) => readFileSync(f, 'utf8').includes('color-mix(in srgb'))
  assertCond(srgbHits.length === 0, `Found color-mix(in srgb in ${srgbHits.join(', ')}`)
  const sideChat = readText('apps/sage-shell/src/product/app/desktop/session/session-side-chat-drawer.tsx')
  assertCond(!sideChat.includes('sage-drawer-scrim'), 'A10a session-side-chat-drawer.tsx must not render dark .sage-drawer-scrim')
  return `drawers=${drawerFiles.length}/5 oklabScrim=true srgb=0 a10aNoScrim=true`
})

runCheck('P1-05', '32/32b, A18b, 55b frosted modals (oklab + backdrop-filter)', () => {
  const wizard = readText('apps/sage-shell/src/product/app/desktop/experts/new-expert-wizard-page.tsx')
  const mcpForm = readText('apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx')
  const harnessMain = readText('apps/sage-shell/src/web-harness/main.tsx')
  const drawerCss = readText('apps/sage-shell/src/product/app/desktop/extensions/styles-plugin-drawer.ts')
  assertCond(wizard.includes('sage-modal-frosted-backdrop'), '32/32b missing sage-modal-frosted-backdrop')
  assertCond(mcpForm.includes('sage-modal-frosted-backdrop'), 'A18b missing sage-modal-frosted-backdrop')
  assertCond(harnessMain.includes('sage-excel-diff-backdrop'), '55b missing sage-excel-diff-backdrop')
  assertCond(
    /\.sage-modal-frosted-backdrop\s*\{[^}]*backdrop-filter:\s*blur\(/u.test(drawerCss)
    && /\.sage-excel-diff-backdrop\s*\{[^}]*backdrop-filter:\s*blur\(/u.test(drawerCss),
    'Missing frosted backdrop-filter CSS for modals',
  )
  return 'frostedModals=32/32b+A18b+55b'
})

runCheck('P1-06', 'settings-view.tsx 12 flat items (0 返回应用/搜索设置/group headings) + EnterprisePoolSummary', () => {
  const schema = readText('apps/sage-shell/src/product/app/desktop/settings/settings-nav-schema.ts')
  const view = readText('apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx')
  const entViews = readText('apps/sage-shell/src/product/app/desktop/settings/enterprise-governance-views.tsx')
  const entPane = readText('apps/sage-shell/src/product/app/desktop/settings/enterprise-pane.tsx')
  const v2NavBlock = /export const SETTINGS_V2_VISIBLE_NAV[^=]*=\s*\[([\s\S]*?)\]/u.exec(schema)?.[1] ?? ''
  const itemCount = (v2NavBlock.match(/\{\s*id:\s*'/gu) ?? []).length
  assertCond(itemCount === 12, `Expected 12 SETTINGS_V2_VISIBLE_NAV items, got ${itemCount}`)
  const navSection = /<nav className="settings-nav"[\s\S]*?<\/nav>/u.exec(view)?.[0] ?? ''
  assertCond(navSection.includes('SETTINGS_V2_VISIBLE_NAV.map'), 'settings-view.tsx must render flat SETTINGS_V2_VISIBLE_NAV')
  assertCond(!navSection.includes('返回应用') && !navSection.includes('搜索设置') && !navSection.includes('<h2') && !navSection.includes('<h3'), 'settings nav must not render 返回应用/搜索设置/group headings')
  assertCond(entViews.includes('export function EnterprisePoolSummary') && entPane.includes('<EnterprisePoolSummary'), 'EnterprisePoolSummary missing in enterprise views/pane')
  return `settingsFlatItems=${itemCount} navClutter=0 EnterprisePoolSummary=wired`
})

runCheck('P1-07', 'Sidebar <UsageEntry /> removed, AccountEntry role=menu + 李/本 avatar (账=0) + 143+ screens', () => {
  const sidebarShell = readText('apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx')
  const accEntry = readText('apps/sage-shell/src/product/app/desktop/ui/sidebar-account-entry.tsx')
  assertCond(!sidebarShell.includes('<UsageEntry'), 'desktop-sidebar-shell.tsx must not render <UsageEntry />')
  assertCond(accEntry.includes('aria-haspopup="menu"'), 'AccountEntry missing aria-haspopup="menu"')
  assertCond(accEntry.includes('id="sage-account-menu"') && accEntry.includes('role="menu"'), 'AccountEntry missing #sage-account-menu[role="menu"]')
  assertCond(accEntry.includes("'李'") && accEntry.includes("'本'") && !accEntry.includes("'账'"), 'AccountEntry avatar must be 李/本 with 0 账')
  const u3bGeomPath = join(u0Dir, 'u3-b-geometry.json')
  assertCond(existsSync(u3bGeomPath), `Missing ${u3bGeomPath} for sidebar accountEntry proof`)
  const u3bGeom = readJsonAbs(u3bGeomPath)
  const liMenuScreens = (u3bGeom.perScreenResults ?? []).filter((s) => s.accountEntry?.avatarText === '李' && s.accountEntry?.ariaHaspopup === 'menu').length
  const zhangScreens = (u3bGeom.perScreenResults ?? []).filter((s) => s.accountEntry?.avatarText === '账').length
  assertCond(liMenuScreens >= 143 && zhangScreens === 0, `Expected >=143 李+menu screens and 0 账, got liMenu=${liMenuScreens} zhang=${zhangScreens}`)
  const ad25 = audit121.results.find((r) => r.id === '25')
  assertCond(ad25?.passed === true, 'agent-desktop audit state 25 (AccountEntry role="menu") must pass')
  return `usageEntryRemoved=true roleMenu=true avatarLiMenuScreens=${liMenuScreens} zhang=0 ad25=pass`
})

// ============================================================================
// P2-01..04 (4/4)
// ============================================================================

runCheck('P2-01', '3-tier button heights + squashedButtons=0 & single-line wrappedButtons=0', () => {
  const craft = readText('apps/sage-shell/src/product/app/desktop/ui/styles-craft.ts')
  assertCond(craft.includes('min-height: 36px') && craft.includes('min-height: 32px') && craft.includes('min-height: 28px'), 'styles-craft.ts missing 3-tier button heights (36/32/28px)')
  assertCond(report155.geometry?.squashedTotal === 0, `Expected squashedTotal=0, got ${String(report155.geometry?.squashedTotal)}`)
  const multiLineCardSelector = /settings-strategy-card|sg-mcp-preset-card|style-card|suggestion-card|task-template-card/u
  const singleLineWrapped = (report155.geometry?.wrappedScreens ?? [])
    .flatMap((s) => s.items ?? [])
    .filter((item) => !multiLineCardSelector.test(String(item.selector ?? '')))
  assertCond(singleLineWrapped.length === 0, `Found ${singleLineWrapped.length} single-line wrapped buttons: ${JSON.stringify(singleLineWrapped[0])}`)
  return `tiers=36/32/28 squashedButtons=0 singleLineWrappedButtons=0`
})

runCheck('P2-02', 'border-t symmetry >= 99%', () => {
  const sym = Number(report155.geometry?.borderTSymmetric ?? 0)
  const tot = Number(report155.geometry?.borderTTotal ?? 0)
  const pct = Number(report155.geometry?.borderTSymmetryPct ?? 0)
  assertCond(tot > 0 && pct >= 99, `Expected border-t symmetry >= 99%, got ${sym}/${tot} (${pct}%)`)
  return `borderTSymmetry=${sym}/${tot} (${pct}%)`
})

runCheck('P2-03', 'solidBoxInBox=0 & non-keyframe opacity<1=0 (select:disabled opacity: 1)', () => {
  assertCond(report155.geometry?.solidBoxInBoxTotal === 0, `Expected solidBoxInBoxTotal=0, got ${String(report155.geometry?.solidBoxInBoxTotal)}`)
  assertCond(report155.geometry?.opacityLt1Total === 0, `Expected opacityLt1Total=0, got ${String(report155.geometry?.opacityLt1Total)}`)
  const craft = readText('apps/sage-shell/src/product/app/desktop/ui/styles-craft.ts')
  assertCond(/:is\(select:disabled,\s*\.sg-select:disabled\)\s*\{\s*opacity:\s*1/u.test(craft), 'styles-craft.ts missing select:disabled opacity: 1')
  return 'solidBoxInBox=0 opacityLt1=0 selectDisabledOpacity=1'
})

runCheck('P2-04', 'theme-tokens.ts 14px/10px radius & 36x22 switch', () => {
  const tokens = readText('apps/sage-shell/src/product/theme-tokens.ts')
  const styles = readText('apps/sage-shell/src/product/app/desktop/styles.ts')
  assertCond(tokens.includes("radius: '14px'") && tokens.includes("radius: '10px'"), 'theme-tokens.ts missing 14px / 10px radius tokens')
  assertCond(/\.switch-pill\s*\{[^}]*width:\s*36px;\s*height:\s*22px/u.test(styles), 'styles.ts missing 36x22 .switch-pill')
  return 'radius=14px/10px switch=36x22'
})

// ============================================================================
// 7 Commercial Closure Screens + Upstream Wiring + DEAD_NOOP === 0
// ============================================================================

runCheck('U3-CLOSURE-7', '7 commercial closure screens in 155 App screens + prod components + wiring + DEAD_NOOP=0', () => {
  const screenStates = readText('apps/sage-shell/src/web-harness/stitch-v2-screen-states.ts')
  const appScreenEntries = [...screenStates.matchAll(/\{\s*screenId:\s*"node_[0-9a-f-]+",\s*code:\s*"([^"]+)",[^}]*harnessScenario:\s*"([^"]+)"/gu)]
  assertCond(appScreenEntries.length === 155, `Expected 155 STITCH_V2_APP_SCREENS entries, got ${appScreenEntries.length}`)
  const byCode = new Map(appScreenEntries.map((m) => [m[1], m[2]]))
  const required7 = [
    ['A13b', 'a13b-usage-ledger-refunds'],
    ['DS3-A05d', 'ds3-a05d-quote-expired'],
    ['DS3-A05e', 'ds3-a05e-topup-ready-resume'],
    ['DS3-A07f', 'ds3-a07f-interrupted-retry'],
    ['DS3-A08f', 'ds3-a08f-partial-delivery'],
    ['DS2-A10d', 'ds2-a10d-appeal-supplement-modal'],
    ['DS3-A10c', 'ds3-a10c-appeal-verdict-dual'],
  ]
  for (const [code, scenario] of required7) {
    assertCond(byCode.get(code) === scenario, `Expected ${code} -> ${scenario}, got ${String(byCode.get(code))}`)
  }
  const prodComponents = [
    ['apps/sage-shell/src/product/app/desktop/settings/usage-ledger-refunds-page.tsx', 'export function UsageLedgerRefundsPage'],
    ['apps/sage-shell/src/product/app/desktop/session/session-quote-closure-states.tsx', 'export function SessionQuoteExpiredCard'],
    ['apps/sage-shell/src/product/app/desktop/session/session-quote-closure-states.tsx', 'export function SessionTopupResumeCard'],
    ['apps/sage-shell/src/product/app/desktop/extensions/store-run-closure-cards.tsx', 'export function StoreInterruptedRetryCard'],
    ['apps/sage-shell/src/product/app/desktop/extensions/store-run-closure-cards.tsx', 'export function StorePartialDeliveryCard'],
    ['apps/sage-shell/src/product/app/desktop/session/appeal-supplement-modal.tsx', 'export function AppealSupplementModal'],
    ['apps/sage-shell/src/product/app/desktop/extensions/store-run-closure-cards.tsx', 'export function StoreAppealVerdictDualCard'],
  ]
  for (const [rel, marker] of prodComponents) {
    assertCond(readText(rel).includes(marker), `Missing production component ${marker} in ${rel}`)
  }
  const upstreamWirings = [
    ['apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx', '<UsageLedgerRefundsPage'],
    ['apps/sage-shell/src/product/app/desktop/ui/sidebar-account-entry.tsx', 'requestOpenUsageLedger()'],
    ['apps/sage-shell/src/product/app/desktop/session/session-quote-card.tsx', './session-quote-closure-states.js'],
    ['apps/sage-shell/src/product/app/desktop/extensions/store-run-lifecycle-cards.tsx', './store-run-closure-cards.js'],
    ['apps/sage-shell/src/product/app/desktop/extensions/store-run-panel.tsx', '<AppealSupplementModal'],
    ['apps/sage-shell/src/product/app/desktop/session/session-view.tsx', 'onNotifyAdmin'],
    ['apps/sage-shell/src/product/app/desktop/session/session-plan-card.tsx', 'onNotifyAdmin'],
  ]
  for (const [rel, marker] of upstreamWirings) {
    assertCond(readText(rel).includes(marker), `Missing upstream wiring ${marker} in ${rel}`)
  }
  const noopTargets = [
    'apps/sage-shell/src/product/app/desktop/settings/usage-ledger-refunds-page.tsx',
    'apps/sage-shell/src/product/app/desktop/session/session-quote-closure-states.tsx',
    'apps/sage-shell/src/product/app/desktop/session/appeal-supplement-modal.tsx',
    'apps/sage-shell/src/product/app/desktop/extensions/store-run-closure-cards.tsx',
    'apps/sage-shell/src/product/app/desktop/session/session-quote-card.tsx',
    'apps/sage-shell/src/product/app/desktop/settings/settings-models-form-modal.tsx',
  ]
  const deadNoops = noopTargets.filter((rel) => /onClick=\{\(\)\s*=>\s*(?:undefined|\{\})\}/u.test(readText(rel)))
  assertCond(deadNoops.length === 0, `Found literal DEAD_NOOP onClick in ${deadNoops.join(', ')}`)
  return `screens=7/7 appTotal=155 prodComponents=7/7 upstreamWiring=7/7 DEAD_NOOP=0`
})

// ============================================================================
// Stitch Baseline 165/165 & Resealed 155 Report
// ============================================================================

runCheck('STITCH-165-155', 'checkStitchBaselineIntegrity 165/165 & u35-resealed-155-report 155/155 live_mcp', () => {
  const baseline = checkStitchBaselineIntegrity({ repoRoot })
  assertCond(baseline.passed && baseline.violations.length === 0, `Stitch baseline violations: ${baseline.violations.slice(0, 3).join(' | ')}`)
  assertCond(STITCH_PIN.screenCount === 165 && STITCH_PIN.appScreenCount === 155, `Unexpected Stitch PIN: ${STITCH_PIN.screenCount}/${STITCH_PIN.appScreenCount}`)
  assertCond(report155.totalScreens === 155 && report155.readyOkCount === 155, `Expected 155/155 readyOk, got ${report155.readyOkCount}/${report155.totalScreens}`)
  assertCond(report155.channelProvenance?.counts?.live_mcp === 155, `Expected live_mcp=155, got ${String(report155.channelProvenance?.counts?.live_mcp)}`)
  assertCond(report155.sizeMismatchCount === 0, `Expected sizeMismatchCount=0, got ${String(report155.sizeMismatchCount)}`)
  assertCond(report155.consoleErrorsTotal === 0 && report155.pageErrorsTotal === 0, `Expected 0 errors in 155 report`)
  return `baseline=${STITCH_PIN.screenCount}/165 (app=${STITCH_PIN.appScreenCount}) violations=0 readyOk=${report155.readyOkCount}/155 live_mcp=155 sizeMismatch=0`
})

// ============================================================================
// T-09 Evidence Summaries (13/13 & 5/5)
// ============================================================================

runCheck('T09-EVIDENCE', 'T-09 app-pages-13 (13/13 passed) & pilot (5/5 passed)', () => {
  const app13Screens = app13Summary.screens ?? []
  const app13Passed = app13Screens.filter((s) => s.verdict === 'passed').length
  const app13Bad = app13Screens.filter((s) => s.verdict !== 'passed')
  assertCond(app13Screens.length === 13 && app13Passed === 13 && app13Bad.length === 0, `app-pages-13 expected 13/13 passed, got ${app13Passed}/${app13Screens.length}`)

  const pilotScreens = pilotSummary.screens ?? []
  const pilotPassed = pilotScreens.filter((s) => s.verdict === 'passed').length
  const pilotBad = pilotScreens.filter((s) => s.verdict !== 'passed')
  assertCond(pilotScreens.length === 5 && pilotPassed === 5 && pilotBad.length === 0, `pilot expected 5/5 passed, got ${pilotPassed}/${pilotScreens.length}`)
  return `app-pages-13=${app13Passed}/13 passed (0 failed, 0 invalid); pilot=${pilotPassed}/5 passed`
})

// ============================================================================
// Real Electron agent-desktop Audit (121/121) & 0 --app Sage
// ============================================================================

runCheck('AGENT-DESKTOP-121', 'agent-desktop-full-audit-report 121/121 passed & 0 --app Sage', () => {
  const s = audit121.summary ?? {}
  assertCond(s.total === 121 && s.passed === 121 && s.failed === 0 && s.zeroFail === true, `Expected 121/121 zeroFail, got ${JSON.stringify(s)}`)
  assertCond(audit121.orphanProcessClean === true, `Expected orphanProcessClean=true, got ${String(audit121.orphanProcessClean)}`)
  const auditScript = readText('scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs')
  const appSageFlagHits = (auditScript.match(/--app\s+Sage/gu) ?? []).length
  assertCond(appSageFlagHits === 0, `Found ${appSageFlagHits} occurrences of "--app Sage" in agent-desktop-full-ui-ux-audit.mjs`)
  return `passed=${s.passed}/${s.total} failed=${s.failed} zeroFail=true orphanClean=true appSageFlags=0`
})

// ============================================================================
// Final Verdict Report
// ============================================================================

const verifiedCount = checks.filter((c) => c.status === 'VERIFIED').length
const openChecks = checks.filter((c) => c.status !== 'VERIFIED')

for (const item of checks) {
  process.stdout.write(`[${item.status}] ${item.id} ${item.title} — ${item.detail}\n`)
}
process.stdout.write(`\nApp-UI U0–U3.5 closure: ${verifiedCount}/${checks.length} VERIFIED, ${openChecks.length} OPEN (u0Dir=${u0Dir})\n`)
process.exit(openChecks.length === 0 ? 0 : 1)
