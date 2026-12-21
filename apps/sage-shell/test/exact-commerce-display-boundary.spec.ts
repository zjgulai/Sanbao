/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeterministicCalculatorCard } from '../src/product/app/desktop/session/DeterministicCalculatorCard.js'
import { invokeDeterministicCalculatorTool } from '../src/main/commerce/deterministic-calculator-service.js'
import { DesktopPage } from '../src/product/app/desktop/page.js'
import { desktopSessionPayload } from './support/desktop-session-fixture.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { buildCrossBorderGoalConvergence, evaluateCommercePromptTools, generateTieredQuotationCsv } from '../src/product/commerce/overseas-commerce-engine.js'
import { expandCommerceSlash } from '../src/product/app/desktop/composer/desktop-composer.js'
import { buildExpertAssignmentPrompt } from '../src/product/app/desktop/experts/experts.js'
import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'

const charges = '汇率 1 FBA 0 佣金 0% 退货率 0%'
const margin = '毛利 售价 EUR 1.00 采购 0.1 头程 0.2'
const carton = '外箱 40×30×20cm 实重 1.2kg 材积系数 5000'

describe('F7 2A · commerce display boundaries', () => {
  it('does not treat the 53 expert assignment templates as numerical commerce requests', () => {
    for (const expert of EXPERT_REGISTRY.experts) {
      expect(evaluateCommercePromptTools(buildExpertAssignmentPrompt(expert)).declarations, expert.id).toEqual([])
    }
  })

  it('distinguishes positive but below-target profit from an infeasible loss', () => {
    const loss = `售价 EUR 1 采购 2 头程 0 ${charges}`
    const slash = expandCommerceSlash(`/margin ${loss}`)!
    expect(slash).toContain('无可行保本 ROAS')
    expect(slash).not.toContain('999')
    const goal = buildCrossBorderGoalConvergence(`毛利 ${loss}`)
    expect(goal.tableRows[1]?.[2]).toBe('无可行保本 ROAS')
    expect(goal.tableRows[1]?.[3]).toContain('RETRY')
    expect(JSON.stringify(goal.tableRows)).not.toContain('999')
    expect(expandCommerceSlash(`/margin 售价 EUR 10 采购 9 头程 0 ${charges}`)).toContain('10.00x')
  })

  it.each(['CAD', 'AUD'] as const)('accepts %s across labeled, positional and quotation paths', currency => {
    expect(evaluateCommercePromptTools(`毛利 售价 ${currency} 1 采购 0.1 头程 0.2 ${charges}`).promptBlock).toContain(currency)
    expect(expandCommerceSlash(`/margin ${currency} 1 0.1 0.2 ${charges}`)).toContain(currency)
    expect(expandCommerceSlash(`/quote 杯 19.99 ${currency} 汇率 8`)).toContain(`${currency} 4.08`)
    expect(expandCommerceSlash(`/quote 杯 19.99 ${currency}`)).toContain('待补充汇率')
    expect(generateTieredQuotationCsv('杯', '19.99', '8', currency).tableRows[0]?.at(-1)).toBe(`${currency} 4.08`)
  })

  it('does not mistake a product name or a fee label for a currency code', () => {
    expect(expandCommerceSlash('/quote ABC')).toContain('采购成本')
    expect(expandCommerceSlash('/quote ABC 19.99 汇率 8')).toContain('USD 4.08')
    expect(expandCommerceSlash('/margin 售价 10 FBA 0 采购 1 头程 0 汇率 1 佣金 0% 退货率 0%')).toContain('10 USD')
  })

  it('does not silently interpret an explicit unsupported currency as USD', () => {
    for (const price of ['售价 CHF 1', '售价 1 CHF', '1 CHF', '售价=1 CHF', '售价 $1 CHF', '售价 1 chf']) {
      const output = evaluateCommercePromptTools(`毛利 ${price} 采购 0.1 头程 0.2 ${charges}`)
      expect(output.promptBlock).not.toContain('保本 ROAS =')
      expect(output.promptBlock).not.toContain('USD')
    }
    expect(expandCommerceSlash(`/margin CHF 1 0.1 0.2 ${charges}`)).not.toContain('USD')
    expect(expandCommerceSlash('/quote 杯 19.99 CHF 汇率 8')).toContain('不支持该币种')
    expect(expandCommerceSlash('/quote 杯 19.99 汇率 8 CHF')).toContain('不支持该币种')
    expect(() => generateTieredQuotationCsv('杯', '19.99', '8', 'CHF' as never)).toThrow(RangeError)
  })

  it('rejects a non-unit CNY self-exchange rate on both paths', () => {
    expect(expandCommerceSlash('/margin CNY 10 1 1 汇率 2 FBA 0 佣金 0% 退货率 0%')).toContain('参数不符合核算契约')
    expect(() => generateTieredQuotationCsv('杯', '19.99', '2', 'CNY')).toThrow(RangeError)
    expect(expandCommerceSlash('/quote 杯 19.99 CNY 汇率 2')).not.toContain('100 pcs')
  })

  it('renders girth and longest-side compliance independently in A08f', async () => {
    const result = invokeDeterministicCalculatorTool('listing_compliance_threshold', {
      currency: 'USD', unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: { marketplace: 'US', package_length: '40', package_width: '30', package_height: '20', package_weight: '2', max_allowed_longest_side: '45', max_allowed_length_plus_girth: '130', max_allowed_weight: '9', title_char_length: 100, max_allowed_title_chars: 200 },
    })
    if (!result.ok || result.invocation.outputs === null) throw new Error('Listing output missing')
    const container = document.createElement('div')
    const root = createRoot(container)
    try {
      await act(async () => root.render(createElement(DeterministicCalculatorCard, { card: { invocations: [result.invocation] } })))
      expect(container.textContent).toMatch(/最长边核验\s*合规/u)
      expect(container.textContent).toMatch(/围长核验\s*超限/u)
    } finally { await act(async () => root.unmount()) }
  })

  it('keeps three CNY tiers and makes missing FX explicit instead of assuming USD', () => {
    const quote = generateTieredQuotationCsv('茶杯', '19.99')
    expect(quote.tableRows).toHaveLength(3)
    expect(quote.tableRows[0]?.at(-1)).toBe('CNY 32.63')
    expect(quote.csvText).toContain('待补充汇率')
    expect(quote.csvText).not.toMatch(/\$|USD|7\.2/u)
  })

  it('preserves the three-argument USD quotation adapter only with explicit FX', () => {
    expect(generateTieredQuotationCsv('杯', '19.99', '8').tableRows[0]?.at(-1)).toBe('USD 4.08')
    expect(expandCommerceSlash('/quote 杯 19.99 汇率 8')).toContain('USD 4.08')
  })

  it('rounds the final FOB once, at the target minor unit', () => {
    for (const currency of ['EUR', 'USD', 'GBP'] as const) {
      expect(generateTieredQuotationCsv('杯', '19.99', '8', currency).tableRows[0]?.at(-1)).toBe(`${currency} 4.08`)
    }
    expect(generateTieredQuotationCsv('杯', '19.99', '0.05', 'JPY').tableRows[0]?.at(-1)).toBe('JPY 653')
    expect(generateTieredQuotationCsv('杯', '1.005', '1').tableRows[0]?.[1]).toBe('CNY 1.01')
  })

  it.each(['-1', '0', 'NaN', '1e2', '0.1000001'])('rejects invalid cost and FX: %s', (value) => {
    expect(() => generateTieredQuotationCsv('杯', value)).toThrow(RangeError)
    expect(() => generateTieredQuotationCsv('杯', '19.99', value)).toThrow(RangeError)
  })

  it('retains the original inputs and table declarations without imputing missing charges', () => {
    const output = evaluateCommercePromptTools(`毛利 售价 $35 采购 ¥42 头程 ¥22 ${carton} FDA approved 合规风险`)
    expect(output.declarations.map(d => d.type)).toEqual(['table', 'table', 'table'])
    expect(output.promptBlock).toContain('头程 ¥22')
    expect(output.promptBlock).toContain('待补充')
    expect(JSON.stringify(output.declarations[0]?.rows)).toContain('汇率')
    expect(JSON.stringify(output.declarations[1]?.rows)).toContain('费率')
    expect(output.promptBlock).not.toMatch(/7\.2|保本 ROAS =|182\.4/u)
    const noCost = evaluateCommercePromptTools('毛利 售价 $39.99 头程 ¥18')
    expect(noCost.declarations).toHaveLength(0)
    expect(noCost.promptBlock).toContain('缺少必填参数：采购成本(CNY)')
  })

  it('shares exact decimal inputs between prompts and goal convergence', () => {
    const measured = evaluateCommercePromptTools(`${margin} ${charges}`)
    expect(measured.promptBlock).toMatch(/70(?:\.0+)?%/u)
    expect(measured.promptBlock).toContain('EUR')
    expect(measured.promptBlock).not.toContain('00000000000004')
    expect(buildCrossBorderGoalConvergence(`${margin} ${charges}`).convergenceStatus).toBe('CONVERGED')
    const pending = buildCrossBorderGoalConvergence(margin)
    expect(pending.convergenceStatus).toBe('ITERATING')
    expect(pending.tableRows[0]?.[2]).toMatch(/待补充.*汇率/u)
  })

  it.each([
    '外箱 1.2.3×30×20cm 实重 1.2kg 材积系数 5000 费率 38',
    '外箱 40×30×20cm 实重 1.2.3kg 材积系数 5000 费率 38',
    '外箱 40×30×20cm 实重 1.2kg 材积系数 5000abc 费率 38',
    '外箱 40×30×20cm 实重 1.2kg 材积系数 5000 费率 38abc',
  ])('rejects complete malformed freight parameters: %s', (input) => {
    expect(evaluateCommercePromptTools(input).promptBlock).not.toContain('引擎结果')
    expect(expandCommerceSlash(`/shipping ${input}`)).not.toContain('运费 CNY')
  })

  it('does not reinterpret negative inputs as positive and does not invent freight', () => {
    expect(evaluateCommercePromptTools(`${carton} 费率 38`).promptBlock).toContain('CNY 182.40')
    expect(evaluateCommercePromptTools(`${carton} 费率 -38`).promptBlock).toContain('待补充')
    expect(evaluateCommercePromptTools(`${margin} ${charges.replace('汇率 1', '汇率 0')}`).promptBlock).toContain('待补充')
  })


  it.each([
    ['售价 35 USD', 'USD'], ['售价 EUR 1', 'EUR'], ['35 EUR', 'EUR'], ['5000 JPY', 'JPY'],
    ['€35', 'EUR'], ['£35', 'GBP'], ['¥50', 'CNY'],
  ])('recognizes the complete selling price %s as %s', (price, currency) => {
    const output = evaluateCommercePromptTools(`毛利 ${price} 采购 0.1 头程 0.2 ${charges}`)
    expect(output.promptBlock).toContain(` ${currency}`)
    expect(output.promptBlock).toContain('保本 ROAS')
  })

  it('does not mistake a CNY sourcing price for the selling price', () => {
    const output = evaluateCommercePromptTools(`毛利 采购 ¥42 头程 22 ${charges}`)
    expect(output.promptBlock).toContain('缺少必填参数：售价')
    expect(output.promptBlock).not.toContain('保本 ROAS =')
  })

  it('does not silently truncate percentage inputs beyond the exact rate precision', () => {
    const output = evaluateCommercePromptTools('毛利 售价 EUR 1 采购 0.1 头程 0.2 汇率 1 FBA 0 佣金 0.000001% 退货率 0%')
    expect(output.promptBlock).toContain('非法数值')
    expect(output.promptBlock).not.toContain('保本 ROAS =')
  })

  it('accepts both explicit return-rate labels', () => {
    for (const label of ['退货', '退货率']) {
      const output = evaluateCommercePromptTools(`毛利 售价 EUR 1 采购 0.1 头程 0.2 汇率 1 FBA 0 佣金 0% ${label} 5%`)
      expect(output.promptBlock).toContain('65.00%')
    }
  })

  it.each(['1e2', '1.2.3', '1abc', '-38', '0.1000001', 'NaN'])('rejects malformed selling price %s without partial matching', (value) => {
    const output = evaluateCommercePromptTools(`毛利 售价 ${value} EUR 采购 0.1 头程 0.2 ${charges}`)
    expect(output.promptBlock).not.toContain('保本 ROAS =')
    expect(output.promptBlock).toMatch(/缺少|待补充/u)
  })

  it.each(['1e2', '1.2.3', '1abc', '-38', '0.1000001', 'NaN'])('does not partially parse invalid FOB cost %s', (value) => {
    const output = expandCommerceSlash(`/quote 杯 ${value}`)!
    expect(output).not.toContain('100 pcs')
    expect(output).toMatch(/缺少|须为/u)
  })

  it('preserves the existing Goal convergence rule while reporting a failing ROAS', () => {
    const goal = buildCrossBorderGoalConvergence('毛利 售价 EUR 1 采购 0.6 头程 0.1 汇率 1 FBA 0 佣金 0% 退货率 0%')
    expect(goal.convergenceStatus).toBe('CONVERGED')
    expect(goal.tableRows[1]?.[3]).toContain('RETRY')
  })

  it('makes the missing-input table visible through the tool-results projection', () => {
    const output = evaluateCommercePromptTools('毛利 售价 $35 采购 ¥42 头程 ¥22')
    const projection = createToolResults({ declarations: () => output.declarations, artifactRecord: () => undefined }).list()
    expect(projection.state).toBe('read')
    expect(JSON.stringify(projection)).toContain('汇率')
    expect(JSON.stringify(projection)).toContain('待补充')
  })

  it('expands actual composer commands without default FX, cost, freight or rates', () => {
    expect(expandCommerceSlash('/margin 39.99 52 18')).toContain('汇率')
    expect(expandCommerceSlash(`/margin EUR 1.00 0.1 0.2 ${charges}`)).toMatch(/70(?:\.0+)?%/u)
    expect(expandCommerceSlash('/shipping 40×30×20 1.2kg')).toContain('费率')
    expect(expandCommerceSlash('/shipping 40×30×20 1.2kg 材积系数 5000 费率 38')).toContain('CNY 182.40')
    expect(expandCommerceSlash('/quote 茶杯')).toContain('采购成本')
    expect(expandCommerceSlash('/quote 茶杯 19.99')).toContain('CNY 32.63')
    expect(expandCommerceSlash('/quote 茶杯 19.99 JPY 汇率 0.05')).toContain('JPY 653')
  })
})


describe('F7 2A · actual composer submission', () => {
  afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren() })

  it('expands all three slash commands in the real textarea before sending', async () => {
    const base = desktopSessionPayload()
    const payload = { ...base, sessionChannel: { ...base.sessionChannel, state: 'no-session', sessionId: null,
      transcript: [], reply: { text: null, endKind: null, failed: false, actions: [] }, lastTurnEnd: null } }
    const fetcher = vi.fn(async (url: string) => url === '/.sage/state'
      ? new Response(JSON.stringify(payload), { status: 200 })
      : Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' }))
    vi.stubGlobal('fetch', fetcher)
    const unavailable = async () => ({ kind: 'unavailable' as const, code: null })
    const preferencesController = {
      snapshot: () => ({ read: { kind: 'unavailable' as const, code: null }, saving: false, lastSave: 'idle' as const }),
      subscribe: () => () => undefined, refresh: unavailable,
      save: async () => ({ outcome: 'refused' as const, read: { kind: 'unavailable' as const, code: null } }),
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => { root.render(createElement(DesktopPage, { readBootstrap: unavailable, preferencesController })) })
      const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
      const button = container.querySelector<HTMLButtonElement>('button[aria-label="发送任务"]')!
      expect(input).not.toBeNull()
      expect(button).not.toBeNull()
      for (const [command, expected] of [['/margin 39.99 52 18', '汇率'], ['/shipping 40×30×20 1.2kg', '费率'], ['/quote 杯', '采购成本']] as const) {
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, command)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await act(async () => { button.click() })
        expect(input.value).toContain(expected)
        expect(input.value).not.toMatch(/7\.2|182\.40/u)
      }
      expect(fetcher.mock.calls.filter(([url]) => url !== '/.sage/state')).toHaveLength(0)
    } finally {
      await act(async () => { root.unmount() })
      container.remove()
    }
  })
})
