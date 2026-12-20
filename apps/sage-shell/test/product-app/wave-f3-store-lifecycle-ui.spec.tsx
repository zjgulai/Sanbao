/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import {
  STORE_APPEAL_REASON_MAX_LENGTH,
  parseRun,
  validateAppealInput,
} from '../../src/product/app/desktop/extensions/store-run-contract.js'
import { appealStoreRun } from '../../src/product/app/desktop/extensions/store-run-client.js'
import { StoreRunPanel } from '../../src/product/app/desktop/extensions/store-run-panel.js'
import { StoreWorkflowSection } from '../../src/product/app/desktop/extensions/store-workflow-section.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(node)
    await Promise.resolve()
    await Promise.resolve()
  })
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  act(() => {
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

const MULTI_ACCOUNT_PROJECTION: BillingAccountProjection = {
  accounts: [
    {
      accountId: 'acc-ent-01',
      kind: 'enterprise',
      displayName: '星海跨境企业',
      planLabel: 'Teams 共享池',
      role: 'member',
      availableCredits: 40,
      status: 'active',
    },
    {
      accountId: 'acc-personal-01',
      kind: 'personal',
      displayName: '个人工作台',
      planLabel: 'Pro+ 个人版',
      role: 'owner',
      availableCredits: 600,
      status: 'active',
    },
  ],
  activeBillingAccountId: 'acc-ent-01',
  initialAccountConfirmed: true,
  accountState: 'ready',
  needsInitialSelection: false,
  fallbackNotice: {
    previousAccountName: '旧企业主体',
    fallbackAccountName: '个人工作台（Pro+）',
    reason: '授权已到期',
  },
}

describe('Wave F3 Store UI: dynamic catalog, demand signups, generalized quotes, cancel/accept & 1000-char appeals', () => {
  it('renders live/stale/empty-unreachable dynamic catalog states, dismisses DS1-A5a fallback, and submits synced + queued_local signups on card & A03 drawer', async () => {
    const calls: Array<{ readonly url: string; readonly method: string; readonly body?: unknown }> = []
    let workflowsMode: 'empty-unreachable' | 'stale' | 'live' = 'empty-unreachable'

    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ url, method, body })

      if (url.includes('resource=store-workflows')) {
        if (workflowsMode === 'empty-unreachable') {
          return Response.json({ state: 'refused', code: 'cloud-unreachable', cacheState: 'empty-unreachable' }, { status: 503 })
        }
        return Response.json({
          state: 'read',
          data: {
            cacheState: workflowsMode,
            authenticated: true,
            accountId: 'acc-personal-01',
            productUpdates: true,
            lastSyncedAt: '2026-12-21T02:00:00Z',
            items: [
              {
                slug: 'content-review',
                uiSlug: 'industrial-content-audit',
                status: 'listed',
                name_zh: '工业级内容审核',
                name_en: 'Content review',
                runnable: true,
                unit_price: 20,
                trial_available: true,
                signup: null,
              },
              {
                slug: 'storyboard',
                uiSlug: 'product-storyboard',
                status: 'preparing',
                name_zh: '商品分镜',
                name_en: 'Product storyboard',
                runnable: false,
                unit_price: null,
                signup: null,
              },
              {
                slug: 'data-collect',
                uiSlug: 'external-data-collection',
                status: 'preparing',
                name_zh: '外部数据采集',
                name_en: 'External data collection',
                runnable: false,
                unit_price: null,
                signup: null,
              },
            ],
          },
        })
      }

      if (method === 'POST' && isAction(body, 'billing-account-dismiss-fallback')) {
        return Response.json({
          state: 'read',
          data: { ...MULTI_ACCOUNT_PROJECTION, fallbackNotice: null },
        })
      }

      if (method === 'POST' && isAction(body, 'store-signup')) {
        const wf = String((body as { workflow: string }).workflow)
        const isOnline = wf === 'storyboard'
        return Response.json({
          state: 'read',
          data: {
            workflow: wf,
            uiSlug: wf === 'storyboard' ? 'product-storyboard' : 'external-data-collection',
            registered: true,
            notify: true,
            created: true,
            created_at: '2026-12-21T02:10:00Z',
            syncState: isOnline ? 'synced' : 'queued_local',
            receiptText: isOnline ? '已登记需求 · 上架时通知你' : '已记录需求（登录云端账号后自动同步）',
          },
        })
      }

      if (url.includes('resource=store-runs')) {
        return Response.json({ state: 'read', data: [] })
      }
      return Response.json({ state: 'read', data: MULTI_ACCOUNT_PROJECTION })
    }))

    const host = await mount(createElement(WorkflowsPane, {
      onRefresh: vi.fn(),
      billingAccounts: MULTI_ACCOUNT_PROJECTION,
    }))
    await flush()

    // 1. DS1-B2b full-board StatePanel when first load fails without cache
    expect(host.querySelector('[data-ds1-screen="ds1-b2b"]')).not.toBeNull()
    expect(host.textContent).toContain('工作流目录暂时无法读取')

    // 2. DS1-A5a fallback banner [知道了] dispatches billing-account-dismiss-fallback
    const dismissBtn = [...host.querySelectorAll('[data-ds1-screen="ds1-a5a"] button')].find((b) => b.textContent === '知道了')!
    await click(dismissBtn)
    expect(calls.some((c) => c.method === 'POST' && isAction(c.body, 'billing-account-dismiss-fallback'))).toBe(true)
    expect(host.querySelector('[data-ds1-screen="ds1-a5a"]')).toBeNull()

    // 3. Retry transitions to DS1-B2a stale cached catalog warning strip while keeping cards usable
    workflowsMode = 'stale'
    const retryBtn = [...host.querySelectorAll('[data-ds1-screen="ds1-b2b"] button')].find((b) => b.textContent === '重试读取')!
    await click(retryBtn)
    expect(host.querySelector('[data-ds1-screen="ds1-b2a"]')).not.toBeNull()

    const contentReviewCard = host.querySelector('[data-workflow-slug="industrial-content-audit"]')!
    expect(contentReviewCard.textContent).toContain('20 credits / 图')
    expect(contentReviewCard.textContent).toContain('首次免费试用')
    expect(contentReviewCard.textContent).toContain('使用')

    // 4. Card [登记需求] online synced feedback -> solid registered state
    const storyboardCard = host.querySelector('[data-workflow-slug="product-storyboard"]')!
    const cardSignupBtn = storyboardCard.querySelector<HTMLButtonElement>('.wf-signup-cta')!
    expect(cardSignupBtn.disabled).toBe(false)
    await click(cardSignupBtn)
    expect(calls.some((c) => isAction(c.body, 'store-signup') && (c.body as { workflow?: string }).workflow === 'storyboard')).toBe(true)
    expect(storyboardCard.textContent).toContain('已登记需求 · 上架时通知你')
    const registeredCardBtn = storyboardCard.querySelector<HTMLButtonElement>('.wf-disabled-cta')!
    expect(registeredCardBtn.disabled).toBe(true)
    expect(registeredCardBtn.textContent).toBe('已登记需求')

    // 5. A03 Drawer [登记需求] offline/trial queued_local feedback -> solid registered state
    await click(host.querySelector('button[aria-label="查看「多站点商品证据采集」工作流详情"]'))
    const drawer = host.querySelector('.wf-detail-drawer')!
    const drawerSignupBtn = drawer.querySelector<HTMLButtonElement>('.wf-signup-cta')!
    expect(drawerSignupBtn.textContent).toBe('登记需求')
    await click(drawerSignupBtn)
    expect(calls.some((c) => isAction(c.body, 'store-signup') && (c.body as { workflow?: string }).workflow === 'data-collect')).toBe(true)
    expect(drawer.textContent).toContain('已记录需求（登录云端账号后自动同步）')
    expect(drawer.querySelector<HTMLButtonElement>('.wf-disabled-cta')?.textContent).toBe('已登记需求')
    expect(drawer.querySelector<HTMLButtonElement>('.wf-disabled-cta')?.disabled).toBe(true)
  })

  it('keeps canonical workflow cards & [登记需求] usable in Trial / local-byok (cloud-signed-out / cloud-not-configured) and Web Harness (data: null)', async () => {
    for (const reply of [
      { state: 'read', data: null },
      { state: 'refused', code: 'cloud-signed-out', cacheState: 'empty-unreachable' },
      { state: 'refused', code: 'cloud-not-configured', cacheState: 'empty-unreachable' },
    ]) {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(reply)))
      const host = await mount(createElement(WorkflowsPane, {}))
      await flush()
      expect(host.querySelector('[data-ds1-screen="ds1-b2b"]')).toBeNull()
      expect(host.querySelectorAll('.wf-card').length).toBe(8)
      expect(host.querySelectorAll('.wf-card .wf-signup-cta').length).toBe(7)
    }
  })

  it('supports generalized content-review quoting, trial deduction, DS1-A6a block reason, account switch + re-quote, running cancel (A07b), accept (A08), and 1000-char appeal timeline (A09/A10b)', async () => {
    expect(STORE_APPEAL_REASON_MAX_LENGTH).toBe(1000)
    expect(validateAppealInput({ reason: 'a'.repeat(1001), item: '判定偏差' }).ok).toBe(false)
    expect(validateAppealInput({ reason: 'a'.repeat(1000), item: '判定偏差' }).ok).toBe(true)
    expect(validateAppealInput({ reason: '   ', item: '其他' })).toEqual({
      ok: false,
      message: '选择「其他」时必须填写申诉理由。',
    })

    // Client-level >1000-char block without touching network
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const clientBlocked = await appealStoreRun('R123456789', 'x'.repeat(1001), { item: '其他' })
    expect(clientBlocked).toEqual({ state: 'refused', code: 'INPUT_INVALID' })
    expect(fetchSpy).not.toHaveBeenCalled()

    const postedActions: Array<Record<string, unknown>> = []
    let activeAccount = 'acc-ent-01'

    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if ((init?.method ?? 'GET') === 'GET') {
        if (url.includes('resource=store-runs') || url.includes('resource=store-drafts')) {
          return Response.json(
            url.includes('store-drafts')
              ? { state: 'read', data: { drafts: [], handoffs: [] } }
              : { state: 'read', data: [] },
          )
        }
        return Response.json({ state: 'read', data: { ...MULTI_ACCOUNT_PROJECTION, activeBillingAccountId: activeAccount } })
      }

      const payload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      postedActions.push(payload)

      if (payload.action === 'store-quote') {
        const blocked = activeAccount === 'acc-ent-01'
        return Response.json({
          state: 'read',
          data: {
            quote_id: blocked ? 'QBLOCK1' : 'QREADY2',
            workflow: 'content-review',
            category: payload.category ?? '护肤',
            units: 6,
            unit_price: 20,
            trial_units: 5,
            paid_units: 1,
            list_max: 20,
            max_credits: 20,
            beta: false,
            expires_at: '2026-12-21T03:30:00Z',
            expired: false,
            funding: {
              scope: blocked ? 'business_member' : 'account',
              available: blocked ? '0' : '600',
              cap: blocked ? { used: '100', limit: '100', reached: true } : null,
            },
            summary: '首次免费试用 5 张 + 1 张按价：最多 20 credits（20 credits / 图）',
            blocked,
            block_reason: blocked ? 'MEMBER_SHARED_CAP_REACHED' : undefined,
          },
        })
      }

      if (payload.action === 'billing-account-select') {
        activeAccount = String(payload.accountId)
        return Response.json({
          state: 'read',
          data: { ...MULTI_ACCOUNT_PROJECTION, activeBillingAccountId: activeAccount, fallbackNotice: null },
        })
      }

      if (payload.action === 'store-start') {
        return Response.json({
          state: 'read',
          data: {
            run_id: 'R123456789',
            workflow: 'content-review',
            workflow_name_zh: '商品内容合规预审',
            state: 'running',
            sample_size: null,
            sample_tier: null,
            failure_code: '',
            charged: 0,
            reserved: 20,
            max_credits: 20,
            progress: { done: 3, total: 6 },
            beta: false,
            can_cancel: true,
            appeal_deadline: null,
            deliverables: [],
          },
        })
      }

      if (payload.action === 'store-cancel') {
        return Response.json({
          state: 'read',
          data: {
            run_id: 'R123456789',
            workflow: 'content-review',
            workflow_name_zh: '商品内容合规预审',
            state: 'cancelled',
            sample_size: null,
            sample_tier: null,
            failure_code: '',
            charged: 0,
            reserved: 0,
            max_credits: 20,
            released_credits: 20,
            delivered_units: 3,
            beta: false,
            can_cancel: false,
            appeal_deadline: null,
            deliverables: [],
          },
        })
      }

      if (payload.action === 'store-accept') {
        return Response.json({
          state: 'read',
          data: {
            run_id: 'R987654321',
            workflow: 'user-sentiment-analysis',
            workflow_name_zh: '用户情绪分析',
            state: 'delivered',
            sample_size: 58,
            sample_tier: 'ok',
            failure_code: '',
            charged: 200,
            beta: false,
            accepted_at: '2026-12-21T03:10:00Z',
            can_accept: false,
            can_appeal: false,
            appeal_deadline: new Date(Date.now() + 86_400_000).toISOString(),
            deliverables: [{ kind: 'report', filename: 'report.md', size: 128, url: 'https://example.invalid/report.md' }],
          },
        })
      }

      if (payload.action === 'store-appeal') {
        return Response.json({
          state: 'read',
          data: {
            run_id: 'R555555555',
            workflow: 'user-sentiment-analysis',
            workflow_name_zh: '用户情绪分析',
            state: 'delivered',
            sample_size: 52,
            sample_tier: 'ok',
            failure_code: '',
            charged: 200,
            beta: false,
            can_accept: false,
            can_appeal: false,
            appeal_deadline: new Date(Date.now() + 86_400_000).toISOString(),
            deliverables: [{ kind: 'report', filename: 'report.md', size: 128, url: 'https://example.invalid/report.md' }],
            appeal_status: 'appealing',
            appeal: {
              number: 'A900000001',
              state: 'open',
              units: ['1'],
              item: payload.item ?? '其他',
              reason: payload.reason ?? '',
              created_at: '2026-12-21T03:12:00Z',
              decisions: null,
              decision_reason: '',
              decided_at: null,
              refund_credits: 0,
            },
          },
        })
      }

      return Response.json({ state: 'opened' })
    }))

    const host = await mount(createElement(StoreWorkflowSection, {
      activeWorkflowSlug: 'industrial-content-audit',
      billingAccounts: MULTI_ACCOUNT_PROJECTION,
    }))

    // Select category & image inputs for content-review
    const categorySelect = host.querySelector<HTMLSelectElement>('select[aria-label="商品审核品类"]')!
    setValue(categorySelect, '护肤')
    const countInput = host.querySelector<HTMLInputElement>('input[aria-label="待审图片张数"]')!
    setValue(countInput, '6')
    const filesInput = host.querySelector<HTMLInputElement>('input[aria-label="待审图片文件编号"]')!
    setValue(filesInput, 'file-1, file-2, file-3, file-4, file-5, file-6')

    const quoteBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === '生成报价')!
    await click(quoteBtn)

    expect(postedActions[0]).toMatchObject({
      action: 'store-quote',
      workflow: 'content-review',
      category: '护肤',
      imageCount: 6,
      fileIds: ['file-1', 'file-2', 'file-3', 'file-4', 'file-5', 'file-6'],
    })
    expect(host.querySelector('[data-testid="store-quote-trial-deduction"]')?.textContent).toContain('免费抵扣 5 张 · 计费 1 张')
    expect(host.querySelector('[data-testid="store-quote-expiry"]')?.textContent).toContain('2026-12-21T03:30:00Z')
    expect(host.querySelector('[data-quote-block-reason="member_shared_cap_reached"]')).not.toBeNull()

    // Switch to personal billing account directly from A05 blocked quote card -> auto re-quotes
    const switchPersonalBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === '切换为个人计费账户')!
    await click(switchPersonalBtn)
    expect(postedActions.some((a) => a.action === 'billing-account-select' && a.accountId === 'acc-personal-01')).toBe(true)
    expect(postedActions.filter((a) => a.action === 'store-quote')).toHaveLength(2)

    // Start run -> running state with [取消运行] -> cancelled A07b partial settlement
    const startBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === '确认并开始')!
    await click(startBtn)
    const cancelBtn = host.querySelector<HTMLButtonElement>('[data-testid="store-cancel-run-btn"]')!
    expect(cancelBtn.textContent).toBe('取消运行')
    await click(cancelBtn)
    expect(postedActions.some((a) => a.action === 'store-cancel' && a.runId === 'R123456789')).toBe(true)
    expect(host.querySelector('[data-testid="store-cancel-settlement-headline"]')?.textContent)
      .toBe('已取消 · 交付 3 张 · 未审预留已退回')
    expect(host.textContent).toContain('20 credits')
  })

  it('handles delivery [确认验收], enforces A09 1000-char counter + 其他 required reason, and renders A10b tri-state appeal timeline', async () => {
    const deadline = new Date(Date.now() + 72 * 3600 * 1000).toISOString()
    const onAcceptRun = vi.fn()
    const onSubmitAppeal = vi.fn()

    const deliveredRun = parseRun({
      run_id: 'R555555555',
      workflow: 'user-sentiment-analysis',
      workflow_name_zh: '用户情绪分析',
      state: 'delivered',
      sample_size: 64,
      sample_tier: 'ok',
      failure_code: '',
      charged: 200,
      beta: false,
      can_accept: true,
      can_appeal: true,
      appeal_deadline: deadline,
      deliverables: [{ kind: 'report', filename: 'sentiment.md', size: 256, url: 'https://example.invalid/sentiment.md' }],
    })!

    const panelHost = await mount(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: deliveredRun,
      busy: false,
      message: null,
      onEstimate: vi.fn(),
      onQuote: vi.fn(),
      onStart: vi.fn(),
      onAcceptRun,
      onWidenTo90Days: vi.fn(),
      onAppeal: vi.fn(),
      onSubmitAppeal,
    }))

    // [确认验收] triggers accept callback
    const acceptBtn = panelHost.querySelector<HTMLButtonElement>('[data-testid="store-accept-run-btn"]')!
    await click(acceptBtn)
    expect(onAcceptRun).toHaveBeenCalledWith('R555555555')

    // Open A09 appeal dialog -> select '其他' -> empty reason blocked -> >1000 chars blocked -> 1000 chars accepted
    const openAppealBtn = [...panelHost.querySelectorAll('button')].find((b) => b.textContent === '去申诉')!
    await click(openAppealBtn)
    const dialog = panelHost.querySelector('[data-testid="store-appeal-dialog"]')!
    expect(dialog.querySelector('[data-testid="store-appeal-char-count"]')?.textContent).toBe('0 / 1000')

    const otherRadio = [...dialog.querySelectorAll('[role="radio"]')].find((b) => b.textContent === '其他')!
    await click(otherRadio)
    const submitAppealBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent === '提交申诉') as HTMLButtonElement
    await click(submitAppealBtn)
    expect(onSubmitAppeal).not.toHaveBeenCalled()
    expect(dialog.textContent).toContain('选择「其他」时必须填写申诉理由。')

    const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea[aria-label="申诉理由"]')!
    setValue(textarea, '中'.repeat(1001))
    expect(dialog.querySelector('[data-testid="store-appeal-char-count"]')?.textContent).toBe('1001 / 1000')
    expect(submitAppealBtn.disabled).toBe(true)

    const exact1000 = `SYN0000101-${'核'.repeat(989)}`
    expect(exact1000.length).toBe(1000)
    setValue(textarea, exact1000)
    expect(dialog.querySelector('[data-testid="store-appeal-char-count"]')?.textContent).toBe('1000 / 1000')
    expect(submitAppealBtn.disabled).toBe(false)
    await click(submitAppealBtn)
    expect(onSubmitAppeal).toHaveBeenCalledWith('R555555555', { reason: exact1000, item: '其他' })

    // Accepted run hides [去申诉] and shows 已验收
    const acceptedHost = await mount(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: { ...deliveredRun, acceptedAt: '2026-12-21T03:15:00Z', canAccept: false, canAppeal: false },
      busy: false,
      message: null,
      onEstimate: vi.fn(),
      onQuote: vi.fn(),
      onStart: vi.fn(),
      onWidenTo90Days: vi.fn(),
      onAppeal: vi.fn(),
    }))
    expect(acceptedHost.querySelector('[data-testid="store-run-accepted-badge"]')?.textContent).toContain('已验收')
    expect([...acceptedHost.querySelectorAll('button')].some((b) => b.textContent === '去申诉')).toBe(false)

    // A10b tri-state appeal timeline: appealing / appeal_approved / appeal_rejected
    const approvedRun = parseRun({
      run_id: 'R555555556',
      state: 'delivered',
      sample_size: 50,
      sample_tier: 'ok',
      failure_code: '',
      charged: 200,
      refunded: 200,
      beta: false,
      can_appeal: false,
      appeal_deadline: deadline,
      deliverables: [],
      appeal_status: 'appeal_approved',
      appeal: {
        number: 'A900000002',
        state: 'decided',
        units: ['1'],
        item: '判定偏差',
        reason: '样本误判',
        created_at: '2026-12-21T01:00:00Z',
        decisions: { '1': 'upheld' },
        decision_reason: '经人工核实判定偏差成立',
        decided_at: '2026-12-21T03:20:00Z',
        refund_credits: 200,
      },
    })!
    const approvedHost = await mount(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: approvedRun,
      busy: false,
      message: null,
      onEstimate: vi.fn(),
      onQuote: vi.fn(),
      onStart: vi.fn(),
      onWidenTo90Days: vi.fn(),
      onAppeal: vi.fn(),
    }))
    expect(approvedHost.querySelector('[data-appeal-status="appeal_approved"]')).not.toBeNull()
    expect(approvedHost.textContent).toContain('申诉成立 · 已退回额度')
    expect(approvedHost.textContent).toContain('已退回 200 credits')
    expect([...approvedHost.querySelectorAll('button')].some((b) => b.textContent === '去申诉')).toBe(false)

    const rejectedRun = parseRun({
      run_id: 'R555555557',
      state: 'delivered',
      sample_size: 50,
      sample_tier: 'ok',
      failure_code: '',
      charged: 200,
      beta: false,
      can_appeal: false,
      appeal_deadline: deadline,
      deliverables: [],
      appeal_status: 'appeal_rejected',
      appeal: {
        number: 'A900000003',
        state: 'decided',
        units: ['1'],
        item: '依据引用错误',
        reason: '对第 2 条有异议',
        created_at: '2026-12-21T01:00:00Z',
        decisions: { '1': 'rejected' },
        decision_reason: '引用欧盟现行化妆品条例第 19 条准确无误',
        decided_at: '2026-12-21T03:25:00Z',
        refund_credits: 0,
      },
    })!
    const rejectedHost = await mount(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: rejectedRun,
      busy: false,
      message: null,
      onEstimate: vi.fn(),
      onQuote: vi.fn(),
      onStart: vi.fn(),
      onWidenTo90Days: vi.fn(),
      onAppeal: vi.fn(),
    }))
    expect(rejectedHost.querySelector('[data-appeal-status="appeal_rejected"]')).not.toBeNull()
    expect(rejectedHost.textContent).toContain('维持原判：引用欧盟现行化妆品条例第 19 条准确无误')
    expect(rejectedHost.textContent).not.toContain('台账')
  })
})

function isAction(body: unknown, action: string): boolean {
  return typeof body === 'object' && body !== null && (body as { action?: unknown }).action === action
}
