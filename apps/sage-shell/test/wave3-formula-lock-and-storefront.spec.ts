import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  STOREFRONT_SANDBOX_CSP,
  compileStorefrontBundle,
  type StorefrontTrustBrief,
} from '../src/main/commerce/storefront-compiler.js'
import {
  evaluateStorefrontPrePublishGate,
  publishStorefrontDraft,
  type AdHookContract,
  type ShopifyDraftThemePort,
} from '../src/main/commerce/storefront-service-bridge.js'
import {
  applyVerifiedSpreadsheetPatch,
  patchSpreadsheetBytes,
} from '../src/main/files/formula-preserving-patcher.js'
import { readXlsxWorkbook } from '../src/main/files/ooxml.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../src/profile/digest.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

function buildFinancialFixtureXlsx(): Buffer {
  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets><sheet name="UnitEconomics" sheetId="1" r:id="rId1"/></sheets>',
    '</workbook>',
  ].join('')
  const relsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '</Relationships>',
  ].join('')
  const sheet1Xml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetData>',
    '<row r="1">',
    '<c r="B1" t="inlineStr"><is><t>SKU</t></is></c>',
    '<c r="C1" t="inlineStr"><is><t>售价</t></is></c>',
    '<c r="D1" t="inlineStr"><is><t>采购成本</t></is></c>',
    '<c r="E1" t="inlineStr"><is><t>预估净毛利率</t></is></c>',
    '<c r="F1" t="inlineStr"><is><t>保本ROAS</t></is></c>',
    '</row>',
    '<row r="2">',
    '<c r="B2" t="inlineStr"><is><t>PUMP-PRO-01</t></is></c>',
    '<c r="C2" s="2"><v>100</v></c>',
    '<c r="D2" s="2"><v>78.6</v></c>',
    '<c r="E2" s="3"><f>ROUND((C2-D2)/C2, 4)</f><v>0.214</v></c>',
    '<c r="F2" s="4"><f>ROUND(1/E2, 2)</f><v>4.67</v></c>',
    '<c r="G2" s="3"><f t="shared" si="0"/><v>0.214</v></c>',
    '</row>',
    '</sheetData>',
    '</worksheet>',
  ].join('')

  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(relsXml),
    'xl/worksheets/sheet1.xml': strToU8(sheet1Xml),
  }, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

function buildFormulaChainFixture(rowsXml: string): Buffer {
  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets><sheet name="UnitEconomics" sheetId="1" r:id="rId1"/></sheets>',
    '</workbook>',
  ].join('')
  const relsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '</Relationships>',
  ].join('')
  const sheetXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetData>',
    rowsXml,
    '</sheetData>',
    '</worksheet>',
  ].join('')
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(relsXml),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  }, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

function makeCompliantEuBrief(overrides: Partial<StorefrontTrustBrief> = {}): StorefrontTrustBrief {
  return {
    skuCode: 'PUMP-EU-02',
    market: 'EU',
    title: 'Wearable Quiet Comfort Breast Pump',
    heroHeadline: 'Whisper-Quiet Hands-Free Pumping Comfort',
    displayPrice: 129.0,
    currency: 'EUR',
    vatIncluded: true,
    promoCode: 'SPRING15',
    persuasionBlocks: [
      {
        id: 'comfort-fit',
        heading: 'Ergonomic Food-Grade Silicone Flange',
        body: 'Tested to EN 14350 physical contact standards with 48 dB low-noise motor.',
        proofPoints: ['BPA-free food-contact silicone', 'USB-C 150-minute battery runtime'],
      },
    ],
    claimsText: '2-year EU statutory warranty · CE & RoHS compliant.',
    ...overrides,
  }
}

const EU_AD_HOOK: AdHookContract = {
  matterId: 'matter-eu-launch-01',
  skuCode: 'PUMP-EU-02',
  targetMarket: 'EU',
  promisedPrice: 129.0,
  currency: 'EUR',
  promoCode: 'SPRING15',
}

describe('SAGE-W3-01: Formula-Preserving Spreadsheet Patcher & Atomic Writeback', () => {
  it('100% rejects direct patches on normal or shared formula cells with ERR_FORMULA_CELL_PROTECTED and modifies zero bytes', () => {
    const sageRoot = makeTempDir('sage-w3-root-')
    const workspaceRoot = makeTempDir('sage-w3-ws-')
    const xlsxPath = join(workspaceRoot, 'q4-margin-model.xlsx')
    const fixture = buildFinancialFixtureXlsx()
    writeFileSync(xlsxPath, fixture)
    const beforeSha = sha256Hex(fixture)

    const directE2 = applyVerifiedSpreadsheetPatch({
      sageRoot,
      workspaceRoot,
      matterId: 'matter-fin-01',
      targetPath: xlsxPath,
      ops: [{ sheet: 'UnitEconomics', cellRef: 'E2', nextValue: 0.35, reason: 'try overwriting margin formula' }],
    })
    expect(directE2.ok).toBe(false)
    if (!directE2.ok) {
      expect(directE2.code).toBe('ERR_FORMULA_CELL_PROTECTED')
      expect(directE2.protectedCells).toEqual([
        { sheet: 'UnitEconomics', cellRef: 'E2', formula: '=ROUND((C2-D2)/C2, 4)' },
      ])
    }

    const sharedG2 = patchSpreadsheetBytes(fixture, [
      { sheet: 'UnitEconomics', cellRef: 'G2', nextValue: 0.3, reason: 'try overwriting shared formula follower' },
    ])
    expect(sharedG2.ok).toBe(false)
    if (!sharedG2.ok) expect(sharedG2.code).toBe('ERR_FORMULA_CELL_PROTECTED')

    expect(sha256Hex(readFileSync(xlsxPath))).toBe(beforeSha)
  })

  it('patches upstream D2 purchase cost, recalculates derived KPI deltas, creates 0700/0600 backup, and preserves formulas intact', () => {
    const sageRoot = makeTempDir('sage-w3-root-')
    const workspaceRoot = makeTempDir('sage-w3-ws-')
    const xlsxPath = join(workspaceRoot, 'q4-margin-model.xlsx')
    const fixture = buildFinancialFixtureXlsx()
    writeFileSync(xlsxPath, fixture)

    const outcome = applyVerifiedSpreadsheetPatch({
      sageRoot,
      workspaceRoot,
      matterId: 'matter-fin-01',
      targetPath: 'q4-margin-model.xlsx',
      ops: [{ sheet: 'UnitEconomics', cellRef: 'D2', nextValue: 75.2, reason: '1688 supplier tier-2 quote' }],
      now: () => new Date('2026-12-14T08:30:00.000Z'),
    })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return

    expect(outcome.kpiDelta.grossMarginBefore).toBeCloseTo(0.214, 4)
    expect(outcome.kpiDelta.grossMarginAfter).toBeCloseTo(0.248, 4)
    expect(outcome.kpiDelta.grossMarginDelta).toBeCloseTo(0.034, 4)
    expect(outcome.kpiDelta.summaryZh).toContain('预估净毛利率 21.4% → 24.8% (+3.4pp)')
    expect(outcome.kpiDelta.summaryZh).toContain('保本 ROAS 4.67 → 4.03 (-0.64)')

    const backupStat = lstatSync(outcome.backupPath)
    expect(backupStat.mode & 0o777).toBe(0o600)
    expect(sha256Hex(readFileSync(outcome.backupPath))).toBe(outcome.originalSha256)

    const diskBytes = readFileSync(xlsxPath)
    expect(sha256Hex(diskBytes)).toBe(outcome.patchedSha256)
    const reread = readXlsxWorkbook(diskBytes)
    expect(reread.state).toBe('read')
    if (reread.state === 'read') {
      const sheet = reread.sheets[0]!
      expect(sheet.cells.get('D2')).toEqual({ value: '75.2', formula: null })
      expect(sheet.cells.get('E2')).toEqual({ value: '0.248', formula: 'ROUND((C2-D2)/C2, 4)' })
      expect(sheet.cells.get('F2')).toEqual({ value: '4.03', formula: 'ROUND(1/E2, 2)' })
    }
    const archive = unzipSync(diskBytes)
    expect(strFromU8(archive['xl/workbook.xml']!)).toContain('fullCalcOnLoad="1"')
    expect(strFromU8(archive['xl/worksheets/sheet1.xml']!)).toContain('<c r="D2" s="2"><v>75.2</v></c>')
  })

  it('recalculates multi-hop chains to convergence and bounds cyclic formulas at 16 passes', () => {
    // Formula order is reverse dependency order: A2 reads B2 before B2 is recomputed in pass 0.
    const chain = buildFormulaChainFixture([
      '<row r="2">',
      '<c r="A2"><f>B2+1</f><v>0</v></c>',
      '<c r="B2"><f>C2*2</f><v>0</v></c>',
      '<c r="C2"><v>5</v></c>',
      '</row>',
    ].join(''))
    const chainOutcome = patchSpreadsheetBytes(chain, [
      { sheet: 'UnitEconomics', cellRef: 'C2', nextValue: 10, reason: 'update unit cost input' },
    ])
    expect(chainOutcome.ok).toBe(true)
    if (!chainOutcome.ok) return
    const chainRead = readXlsxWorkbook(chainOutcome.bytes)
    expect(chainRead.state).toBe('read')
    if (chainRead.state === 'read') {
      const cells = chainRead.sheets[0]!.cells
      expect(cells.get('C2')?.value).toBe('10')
      expect(cells.get('B2')?.value).toBe('20')
      expect(cells.get('A2')?.value).toBe('21')
    }
    expect(chainOutcome.recalculatedFormulas.map((cell) => [cell.cellRef, cell.nextValue])).toEqual([
      ['A2', '21'],
      ['B2', '20'],
    ])

    // A two-cell circular reference never converges; the loop must stop at the 16-pass cap.
    const cyclic = buildFormulaChainFixture([
      '<row r="2">',
      '<c r="A2"><f>B2+1</f><v>0</v></c>',
      '<c r="B2"><f>A2+1</f><v>0</v></c>',
      '<c r="C2"><v>5</v></c>',
      '</row>',
    ].join(''))
    const cyclicOutcome = patchSpreadsheetBytes(cyclic, [
      { sheet: 'UnitEconomics', cellRef: 'C2', nextValue: 6, reason: 'touch input to run recalculation' },
    ])
    expect(cyclicOutcome.ok).toBe(true)
    if (!cyclicOutcome.ok) return
    const cyclicRead = readXlsxWorkbook(cyclicOutcome.bytes)
    expect(cyclicRead.state).toBe('read')
    if (cyclicRead.state === 'read') {
      const cells = cyclicRead.sheets[0]!.cells
      expect(cells.get('A2')?.value).toBe('31')
      expect(cells.get('B2')?.value).toBe('32')
    }
  })
})

describe('SAGE-W3-04: Storefront Compiler, Dual Veto Gates & Draft-Only Shopify/Webhook Publishing', () => {
  it('compiles zero-network CSP static HTML and valid Shopify OS 2.0 section + template package', () => {
    const brief = makeCompliantEuBrief({
      claimsText: 'Certified testing at https://tracker.evil.example/pixel.png stripped to local-only',
    })
    const compiled = compileStorefrontBundle(brief)

    expect(compiled.staticHtml).toContain(STOREFRONT_SANDBOX_CSP)
    expect(compiled.staticHtml).not.toMatch(/https?:\/\//iu)
    expect(compiled.staticHtml).toContain('€129.00 VAT included')
    expect(compiled.buildSha256).toMatch(/^[a-f0-9]{64}$/u)

    expect(compiled.shopifyOs2.sectionKey).toBe('sections/sage-campaign-lp.liquid')
    expect(compiled.shopifyOs2.templateKey).toBe('templates/page.sage-campaign.json')
    const schemaBlock = /\{%\s*schema\s*%\}([\s\S]*?)\{%\s*endschema\s*%\}/u.exec(compiled.shopifyOs2.sectionLiquid)
    expect(schemaBlock).not.toBeNull()
    const parsedSchema = JSON.parse(schemaBlock![1]!) as { name: string }
    expect(parsedSchema.name).toBe('Sage Campaign Landing')
    const parsedTpl = JSON.parse(compiled.shopifyOs2.templateJson) as { sections: { main: { type: string } } }
    expect(parsedTpl.sections.main.type).toBe('sage-campaign-lp')
  })

  it('locks BLOCKED_VETO on EU "$0 US Insurance", "cures mastitis", or missing VAT, preventing any publish call', async () => {
    const sageRoot = makeTempDir('sage-w3-ledger-')
    const ledgerStore = openLedgerSqliteStore({ sageRoot })
    try {
      const violatingBrief = makeCompliantEuBrief({
        vatIncluded: false,
        reimbursementBanner: 'Claim Today with $0 US Insurance Coverage',
        claimsText: 'Clinically proven: cures mastitis in 48 hours and 100% biodegradable!',
      })
      const verdict = evaluateStorefrontPrePublishGate(violatingBrief, EU_AD_HOOK)
      expect(verdict.status).toBe('BLOCKED_VETO')
      expect(verdict.publishLocked).toBe(true)
      const segments = verdict.violations.map((v) => v.offendingSegment)
      expect(segments).toContain('$0 US Insurance')
      expect(segments).toContain('cures mastitis')
      expect(segments).toContain('100% biodegradable')
      expect(verdict.violations.some((v) => v.gateId === 'AD_HOOK_EU_VAT_REQUIRED')).toBe(true)

      const getTheme = vi.fn()
      const uploadAsset = vi.fn()
      const blockedPublish = await publishStorefrontDraft({
        channel: 'shopify-draft-theme',
        brief: violatingBrief,
        adHook: EU_AD_HOOK,
        humanApproved: true,
        vault: { getSecret: () => 'shpat_secret_12345' },
        secretRef: 'shopify_eu_token',
        shopDomain: 'eu-momcare.myshopify.com',
        targetThemeId: 901,
        shopifyPort: { getTheme, uploadAsset },
        ledgerStore,
      })
      expect(blockedPublish.ok).toBe(false)
      if (!blockedPublish.ok) expect(blockedPublish.code).toBe('ERR_PUBLISH_VETO_LOCKED')
      expect(getTheme).not.toHaveBeenCalled()
      expect(uploadAsset).not.toHaveBeenCalled()
    } finally {
      ledgerStore.close()
    }
  })

  it('hard-refuses Shopify live role=main theme, allows ONLY unpublished draft theme, blocks SSRF webhooks, and logs buildSha256 to ledger-v1.sqlite3', async () => {
    const sageRoot = makeTempDir('sage-w3-ledger-')
    const secretToken = 'shpat_live_super_secret_token_999'
    const ledgerStore = openLedgerSqliteStore({ sageRoot, knownSecrets: [secretToken] })
    try {
      const compliant = makeCompliantEuBrief()
      const uploaded: Array<{ key: string; themeId: number | string }> = []
      const makePort = (role: string): ShopifyDraftThemePort => ({
        async getTheme({ themeId }) {
          return { id: themeId, name: `Theme-${role}`, role }
        },
        async uploadAsset({ themeId, key }) {
          uploaded.push({ key, themeId })
        },
      })

      const mainThemeAttempt = await publishStorefrontDraft({
        channel: 'shopify-draft-theme',
        brief: compliant,
        adHook: EU_AD_HOOK,
        humanApproved: true,
        vault: { getSecret: () => secretToken },
        secretRef: 'shopify_eu_token',
        shopDomain: 'eu-momcare.myshopify.com',
        targetThemeId: 100,
        shopifyPort: makePort('main'),
        ledgerStore,
      })
      expect(mainThemeAttempt.ok).toBe(false)
      if (!mainThemeAttempt.ok) {
        expect(mainThemeAttempt.code).toBe('ERR_SHOPIFY_MAIN_THEME_PROTECTED')
        expect(mainThemeAttempt.observedRole).toBe('main')
      }
      expect(uploaded).toEqual([])

      const draftAttempt = await publishStorefrontDraft({
        channel: 'shopify-draft-theme',
        brief: compliant,
        adHook: EU_AD_HOOK,
        humanApproved: true,
        vault: { getSecret: () => secretToken },
        secretRef: 'shopify_eu_token',
        shopDomain: 'eu-momcare.myshopify.com',
        targetThemeId: 778899,
        shopifyPort: makePort('unpublished'),
        ledgerStore,
      })
      expect(draftAttempt.ok).toBe(true)
      if (!draftAttempt.ok) return
      expect(draftAttempt.previewUrl).toBe('https://eu-momcare.myshopify.com/pages/sage-pump-eu-02?preview_theme_id=778899')
      expect(uploaded.map((u) => u.key)).toEqual([
        'sections/sage-campaign-lp.liquid',
        'templates/page.sage-campaign.json',
      ])

      const ssrfBlocked = await publishStorefrontDraft({
        channel: 'static-preview-webhook',
        brief: compliant,
        adHook: EU_AD_HOOK,
        humanApproved: true,
        gatewayUrl: 'https://169.254.169.254/latest/meta-data',
        webhookPort: { pushStaticPreview: vi.fn() },
        ledgerStore,
      })
      expect(ssrfBlocked.ok).toBe(false)
      if (!ssrfBlocked.ok) expect(ssrfBlocked.code).toBe('ERR_PREVIEW_GATEWAY_SSRF_BLOCKED')

      const events = ledgerStore.listAuditEvents(EU_AD_HOOK.matterId)
      expect(events).toHaveLength(1)
      expect(events[0]!.artifactSha256).toBe(draftAttempt.buildSha256)
      expect(events[0]!.payloadJson).toContain('preview_theme_id=778899')
      expect(events[0]!.payloadJson).not.toContain(secretToken)
    } finally {
      ledgerStore.close()
    }
  })
})
