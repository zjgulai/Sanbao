/** Wave U3 (ADR-0715): Harness portals & specimen boards mounting real production U3 components. */
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import {
  StoreAppealVerdictDualCard,
  StoreInterruptedRetryCard,
  StorePartialDeliveryCard,
} from '../product/app/desktop/extensions/store-run-closure-cards.js'
import { AppealSupplementModal } from '../product/app/desktop/session/appeal-supplement-modal.js'
import {
  SessionQuoteExpiredCard,
  SessionTopupResumeCard,
} from '../product/app/desktop/session/session-quote-closure-states.js'
import { requestOpenUsageLedger } from '../product/app/desktop/settings/usage-ledger-refunds-page.js'
import { Button } from '../product/app/desktop/ui/button.js'
import {
  U3_A07F_CACHED_UNITS,
  U3_A08F_UNITS,
  U3_A10C_VERDICTS,
  U3_A10D_ATTACHMENTS,
  U3_CACHED_IMAGES,
} from './harness-scenario-presets-u3.js'
import type { HarnessScenarioId } from './url-state.js'

function U3SessionPortal({ screenKey, children }: { readonly screenKey: string; readonly children: ReactNode }): ReactNode {
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null)
  useEffect(() => {
    let attempts = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const findHost = (): void => {
      attempts += 1
      const host = document.querySelector<HTMLElement>('.sage-desktop .conversation, .sage-desktop .session-main')
      if (host !== null) {
        setMountNode(host)
        return
      }
      if (attempts < 30) timer = setTimeout(findHost, 40)
    }
    findHost()
    return () => { if (timer !== null) clearTimeout(timer) }
  }, [screenKey])
  if (mountNode === null) return null
  return createPortal(
    <div className="sage-wh-intake-portal" data-u3-portal={screenKey}>{children}</div>,
    mountNode,
  )
}

function S224SpecimenBoard(): ReactNode {
  const [busyDemo, setBusyDemo] = useState(true)
  const [balanceSynced, setBalanceSynced] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  return (
    <section className="sage-chat-card-l2 u3-closure-card" data-u3-specimen="s2-24" aria-label="S2-24 按钮、列表与同步加载态规范标本">
      <div className="sage-chat-card-head">
        <strong>S2-24 · 按钮、列表与同步加载态规范标本</strong>
        <span className="u3-status-pill" data-tone="neutral">0 opacity 降灰 · 实心禁用态</span>
      </div>
      <div className="u3-specimen-grid">
        <div className="u3-kpi-tile">
          <span>异步提交按钮防重入锁</span>
          <div className="sg-row-actions">
            <Button variant="primary" busy={busyDemo} busyLabel="提交中…" onClick={() => setNote('主操作已提交。')}>
              确认并开始运行
            </Button>
            <Button variant="secondary" onClick={() => { setBusyDemo((v) => !v); setNote('已切换提交中锁定状态。') }}>
              {busyDemo ? '解除提交中态' : '演示提交中态'}
            </Button>
          </div>
        </div>
        <div className="u3-kpi-tile">
          <span>余额未读诚实占位（绝不闪烁 0）</span>
          {balanceSynced ? (
            <strong className="ds1-num">6,820 credits</strong>
          ) : (
            <div className="sg-row-actions">
              <strong className="ds1-num">—</strong>
              <span className="u3-ledger-sub">同步完成前显示骨架或「—」</span>
            </div>
          )}
          <div className="sg-row-actions">
            <Button variant="ghost" onClick={() => { setBalanceSynced((v) => !v); setNote('已切换余额同步展示态。') }}>
              {balanceSynced ? '还原未同步态（—）' : '模拟同步完成'}
            </Button>
          </div>
        </div>
      </div>
      <div className="ds1-skeleton-card" aria-label="列表骨架加载标本">
        <div className="ds1-skeleton-line" />
        <div className="ds1-skeleton-line is-short" />
      </div>
      {note !== null ? <p className="control-note" role="status">{note}</p> : null}
    </section>
  )
}

function DS2CardsSpecimenBoard(): ReactNode {
  const [selectedState, setSelectedState] = useState<string>('all')
  const cards = [
    { id: 'pending', label: '1. 待确认报价', tone: 'neutral', summary: '律 · 律衡 · 预计 50 credits（10 credits / 张 × 5 张）· 30 分钟有效' },
    { id: 'expired', label: '2. 报价已过期', tone: 'warning', summary: '超过 30 分钟未确认，原预留已释放 · 5 张原图已保留' },
    { id: 'low', label: '3. 余额不足拦截', tone: 'danger', summary: '可用额度不足 · 引导前往官网加购或切换计费账户' },
    { id: 'resume', label: '4. 加购到账续跑', tone: 'success', summary: '余额已更新：可用 1,020 credits（满足 50 credits 预留）' },
    { id: 'running', label: '5. 运行中进度', tone: 'neutral', summary: '逐张审核中（2 / 5 张）· 支持取消并按已完成结算' },
    { id: 'interrupted', label: '6. 中断可续跑', tone: 'danger', summary: '第 3 张连接超时 · 实扣 0 credits · 免重传从第 3 张续跑' },
    { id: 'partial', label: '7. 部分交付结算', tone: 'warning', summary: '4 张合格实扣 40 credits · 1 张未合格退回 10 credits' },
    { id: 'verdict', label: '8. 申诉双态终局', tone: 'success', summary: '成立退费（+10 credits）或维持原判（附详细规则依据）' },
  ] as const

  const visible = selectedState === 'all' ? cards : cards.filter((c) => c.id === selectedState)

  return (
    <section className="sage-chat-card-l2 u3-closure-card" data-u3-specimen="ds2-cards" aria-label="DS2-Cards 会话内工作流卡片全状态规范板">
      <div className="sage-chat-card-head">
        <strong>DS2-Cards · 会话内工作流卡片全状态规范板（主责：律衡）</strong>
        <span className="u3-status-pill ds1-num" data-tone="neutral">{`共 ${String(visible.length)} / 8 态`}</span>
      </div>
      <div className="u3-chip-row" role="group" aria-label="卡片状态筛选">
        <button type="button" className="sg-choice-chip" aria-pressed={selectedState === 'all'} onClick={() => setSelectedState('all')}>全部 8 态</button>
        {cards.map((c) => (
          <button key={c.id} type="button" className="sg-choice-chip" aria-pressed={selectedState === c.id} onClick={() => setSelectedState(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="u3-specimen-grid">
        {visible.map((c) => (
          <div key={c.id} className="u3-kpi-tile">
            <div className="u3-kv-row">
              <strong>{c.label}</strong>
              <span className="u3-status-pill" data-tone={c.tone}>{c.label.split(' ')[1]}</span>
            </div>
            <span className="u3-ledger-sub ds1-num">{c.summary}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

function U3AppealSupplementHost(): ReactNode {
  const [open, setOpen] = useState(true)
  const [note, setNote] = useState<string | null>(null)
  if (!open) {
    return (
      <U3SessionPortal screenKey="ds2-a10d-closed">
        <div className="u3-tone-strip" data-tone="success" role="status">
          <span>{note ?? '已关闭补充申诉材料弹窗。'}</span>
          <Button variant="secondary" onClick={() => setOpen(true)}>重新打开补充材料弹窗</Button>
        </div>
      </U3SessionPortal>
    )
  }
  return (
    <div className="sage-desktop sage-wh-overlay-host">
      <AppealSupplementModal
        appealNumber="#AP-20261202-03"
        deadlineLabel="运营复核中（距补充截止还剩 36 小时）"
        originalClaim="场景-03.jpg · 第 3 条「结论判错」：图中有婴儿床作参照物，安全距离可测算"
        initialAttachments={U3_A10D_ATTACHMENTS}
        initialNote="附上美国站同款婴儿床护栏标准尺寸（66cm）与等比例标尺图，可直观换算出灯具距婴儿头部大于 45cm，满足安全间距要求。"
        onSubmit={({ appealNumber, attachments }) => {
          setNote(`已提交申诉单 ${appealNumber} 的 ${String(attachments.length)} 份补充举证材料。`)
        }}
        onCancel={() => {
          setNote('已取消补充材料编辑。')
          setOpen(false)
        }}
      />
    </div>
  )
}

export function renderU3HarnessSurface(
  scenario: HarnessScenarioId,
  desktopElement: ReactNode,
  onNavigatePage?: (page: Page) => void,
): ReactNode {
  if (scenario === 'a13b-usage-ledger-refunds') {
    requestOpenUsageLedger()
    return desktopElement
  }

  if (scenario === 'ds3-a05d-quote-expired') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <SessionQuoteExpiredCard
            workflowTitle="用工作流「工业级内容审核」审核这 5 张图"
            leadExpert="律 · 律衡"
            generatedAtLabel="10:31"
            expiredAtLabel="11:01"
            accountLabel="众妙之门 · 企业 · Teams（可用 6,820 / 8,000 credits）"
            previousEstimateLabel="50 credits（10 credits / 张 × 5 张 · 已失效）"
            latestRulesLabel="内容审核规则库 v0.3.1（含 11:00 北美站医疗器械热词更新）"
            cachedFiles={U3_CACHED_IMAGES}
            onDefer={() => undefined}
          />
        </U3SessionPortal>
      </>
    )
  }

  if (scenario === 'ds3-a05e-topup-ready-resume') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <SessionTopupResumeCard
            workflowTitle="用工作流「工业级内容审核」审核这 5 张图"
            leadExpert="律 · 律衡"
            topupDeltaCredits={1000}
            availableCredits={1020}
            requiredCredits={50}
            remainingMinutes={24}
            accountLabel="李琳 · 个人（Pro+ · 可用 1,020 credits）"
            estimateDetailLabel="50 credits（10 credits / 张 × 5 张 · 仅合格交付项扣费）"
            cachedFiles={U3_CACHED_IMAGES}
            protectionNote="不合格项不计费并自动退回预留；交付后 72 小时内可申诉"
            onSwitchAccount={() => undefined}
            onReject={() => undefined}
          />
        </U3SessionPortal>
      </>
    )
  }

  if (scenario === 'ds3-a07f-interrupted-retry') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <StoreInterruptedRetryCard
            runId="run-u3-a07f"
            interruptedTime="10:39:14"
            interruptedUnitPosition={3}
            totalUnits={5}
            interruptedFilename="场景-03.jpg"
            reservedCredits={50}
            accountName="众妙之门 · 企业"
            cachedUnits={U3_A07F_CACHED_UNITS}
            cachedInputCount={5}
          />
        </U3SessionPortal>
      </>
    )
  }

  if (scenario === 'ds3-a08f-partial-delivery') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <StorePartialDeliveryCard
            runId="run-u3-a08f"
            workflowTitle="工业级内容审核"
            appealDeadlineLabel="交付后 72 小时内（12月5日 10:42 前）可申诉"
            reservedCredits={50}
            chargedCredits={40}
            refundedCredits={10}
            units={U3_A08F_UNITS}
          />
        </U3SessionPortal>
      </>
    )
  }

  if (scenario === 'ds2-a10d-appeal-supplement-modal') {
    return (
      <>
        {desktopElement}
        <U3AppealSupplementHost />
      </>
    )
  }

  if (scenario === 'ds3-a10c-appeal-verdict-dual') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <StoreAppealVerdictDualCard
            appealNumber="#AP-20261202-03"
            approved={U3_A10C_VERDICTS.approved}
            rejected={U3_A10C_VERDICTS.rejected}
            onOpenRefundLedger={() => {
              requestOpenUsageLedger()
              onNavigatePage?.('用量与账单')
            }}
          />
        </U3SessionPortal>
      </>
    )
  }

  if (scenario === 's2-24-loading-button-specimen') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <S224SpecimenBoard />
        </U3SessionPortal>
      </>
    )
  }

  if (scenario === 'ds2-cards-lifecycle-specimen') {
    return (
      <>
        {desktopElement}
        <U3SessionPortal screenKey={scenario}>
          <DS2CardsSpecimenBoard />
        </U3SessionPortal>
      </>
    )
  }

  return null
}
