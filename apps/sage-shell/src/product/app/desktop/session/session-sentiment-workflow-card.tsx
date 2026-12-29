import { useState, type ReactNode } from 'react'
import { encodeCsvUtf8BomBytes, ensureCsvUtf8Bom } from '../../../../base/csv-bom.js'
import type { StoreSentimentSessionCardDTO } from '../../../../domain/evo-contracts.js'
import { parseAppealVerdict } from '../client/commerce-closure-parsers.js'
import { StoreAppealVerdictDualCard } from '../extensions/store-run-closure-cards.js'
import { requestOpenUsageLedger } from '../settings/usage-ledger-refunds-page.js'
import {
  DELIVERABLE_LABELS,
  EXPERT_HANDOFFS,
  appealOpen,
  chargeText,
  copyUnlocked,
  estimateReminder,
  sampleNotice,
  type StoreDraftView,
  type StoreEstimate,
  type StoreRunView,
} from '../extensions/store-run-contract.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { SegmentedControl, type SegmentedOption } from '../ui/segmented-control.js'

const PHASE_OPTIONS: ReadonlyArray<SegmentedOption<'quote' | 'result'>> = [
  { value: 'quote', label: '三步确认与报价' },
  { value: 'result', label: '三件交付与律衡复核' },
]

const SAMPLE_TIER_OPTIONS: ReadonlyArray<SegmentedOption<'ok' | 'low' | 'insufficient'>> = [
  { value: 'ok', label: '≥50 条 · 正常计费' },
  { value: 'low', label: '30–49 条 · 黄标低置信' },
  { value: 'insufficient', label: '≤29 条 · 100% 解冻免计费' },
]

const DELIVERABLE_FILES: ReadonlyArray<{ readonly kind: 'report' | 'reviews' | 'topics'; readonly filename: string; readonly summary: string }> = [
  { kind: 'report', filename: 'SYN0000204-sentiment-report.md', summary: '结构化洞察报告 .md · 含正负向归因与行动建议' },
  { kind: 'reviews', filename: 'SYN0000204-clean-reviews.csv', summary: '清洗后有效评论明细 .csv（已去重与变体归一）' },
  { kind: 'topics', filename: 'SYN0000204-topic-coding.csv', summary: '主题编码明细表 .csv（带引用行号与原句锚点）' },
]

function handoffExpertLabel(item: (typeof EXPERT_HANDOFFS)[number]): string {
  return item.expertId === 'AGT-038' ? '回声→质守' : item.expertName
}

function csvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

function downloadUtf8BomCsv(filename: string, csvText: string): Uint8Array {
  const bytes = new Uint8Array(encodeCsvUtf8BomBytes(csvText))
  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const href = URL.createObjectURL(new Blob([bytes], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = href
      link.download = filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch {
      // Non-browser test DOM environments omit Blob URL downloads.
    }
  }
  return bytes
}

export function SessionSentimentWorkflowCard({
  card,
  appeal,
  inStage,
  onSuggest,
}: {
  readonly card: StoreSentimentSessionCardDTO
  readonly appeal?: unknown
  readonly inStage?: boolean | undefined
  readonly onSuggest?: ((text: string) => void) | undefined
}): ReactNode {
  const [productRef, setProductRef] = useState(card.productRef || 'SYN0000204')
  const [days, setDays] = useState<30 | 90>(card.days)
  const [betaEligible, setBetaEligible] = useState(card.betaEligible)
  const [phase, setPhase] = useState<'quote' | 'result'>(card.mode)
  const [sampleTierMode, setSampleTierMode] = useState<'ok' | 'low' | 'insufficient'>(
    card.sampleTier ?? (card.estimatedReviews !== null && card.estimatedReviews < 30 ? 'insufficient' : 'ok'),
  )
  const [safeReplaced, setSafeReplaced] = useState(card.initialSafeReplaced === true)
  const [note, setNote] = useState<string | null>(null)

  const currentEstimated = days === 90 && card.estimatedReviews !== null && card.estimatedReviews < 30
    ? 68
    : card.estimatedReviews
  const estimate: StoreEstimate = currentEstimated === null
    ? { state: 'unavailable' }
    : {
        state: 'ok',
        estimatedReviews: currentEstimated,
        tier: currentEstimated <= 29 ? 'insufficient' : currentEstimated <= 49 ? 'low' : 'ok',
        suggest90Days: currentEstimated < 30 && days === 30,
      }
  const reminder = estimateReminder(estimate)

  const effectiveSampleSize = sampleTierMode === 'insufficient' ? 24 : sampleTierMode === 'low' ? 38 : (card.sampleSize ?? 68)
  const effectiveRun: StoreRunView = {
    runId: card.runId ?? 'RUN-SYN-0204',
    state: sampleTierMode === 'insufficient' ? 'failed' : (card.runState ?? 'delivered'),
    sampleSize: effectiveSampleSize,
    sampleTier: sampleTierMode,
    failureCode: sampleTierMode === 'insufficient' ? 'SAMPLE_INSUFFICIENT' : '',
    charged: sampleTierMode === 'insufficient' || betaEligible ? 0 : (card.charged ?? card.maxCredits),
    beta: betaEligible,
    appealDeadline: card.appealDeadline ?? new Date(Date.now() + 3 * 86_400_000).toISOString(),
    deliverables: sampleTierMode === 'insufficient'
      ? []
      : DELIVERABLE_FILES.map((item, idx) => ({
          kind: item.kind,
          filename: item.filename,
          size: 4096 * (idx + 1),
          url: `data:text/plain;charset=utf-8,${encodeURIComponent(item.filename)}`,
        })),
  }
  const notice = sampleNotice(effectiveRun)
  const canAppeal = appealOpen(effectiveRun, new Date())
  const gatedDraft: StoreDraftView = {
    draftId: 'draft-lvh-01',
    insightKey: 'listing',
    expertId: 'AGT-005',
    state: safeReplaced ? 'reviewed_ready' : 'lvh_reviewing',
    title: '五点卖点安全改写稿',
    canCopy: safeReplaced,
  }
  const unlocked = copyUnlocked(gatedDraft)
  const decidedVerdict = parseAppealVerdict(appeal ?? card.appeal)

  const handleExportDeliverableCsv = (kind: 'reviews' | 'topics', filename: string): void => {
    const csvBody = kind === 'reviews'
      ? [
          ['review_id', 'rating', 'date', 'product_ref', 'sample_size'].map(csvCell).join(','),
          ['rev-1', '5', '2026-12-29', productRef, String(effectiveSampleSize)].map(csvCell).join(','),
        ].join('\r\n')
      : [
          ['topic', 'sentiment', 'count', 'product_ref'].map(csvCell).join(','),
          ['清洁拆洗便利度', 'positive', String(Math.max(1, Math.floor(effectiveSampleSize / 2))), productRef].map(csvCell).join(','),
        ].join('\r\n')
    const csv = ensureCsvUtf8Bom(csvBody)
    downloadUtf8BomCsv(filename, csv)
    setNote(`已导出 ${filename}（UTF-8 BOM）。`)
  }

  return (
    <section
      className="sage-chat-card-l2 sage-sentiment-session-card"
      data-node-kind="store-sentiment"
      data-phase={phase}
      data-in-stage={inStage ? 'true' : undefined}
      aria-label={`${card.title} 工作流协同卡`}
    >
      <header className="sage-chat-card-head">
        <div className="sage-sentiment-title-group">
          <strong><Icon name="chart" size={14} /> {card.title}</strong>
          <span className="sage-tone-badge" data-tone="brand">{`主责：${card.ownerAlias}`}</span>
        </div>
        <SegmentedControl
          options={PHASE_OPTIONS}
          value={phase}
          onChange={setPhase}
          label="情绪分析阶段切换"
          roleMode="tablist"
        />
      </header>

      {phase === 'quote' ? (
        <div className="sage-sentiment-quote-body" data-testid="session-sentiment-quote">
          <ol className="sage-store-quote__steps">
            <li data-step="product">
              <div className="sage-sentiment-step-head">
                <strong>第 1 步 · 商品标识与变体清洗</strong>
                <span className="sage-tone-badge" data-tone="success">已自动合并同父体变体</span>
              </div>
              <input
                aria-label="会话内商品标识"
                value={productRef}
                onChange={(e) => setProductRef(e.currentTarget.value)}
                placeholder="输入商品编码（如 SYN0000204）或商品链接"
              />
              <p className="control-note">仅计入目标站点已清洗的有效评论；多颜色/尺码变体已自动归并去重。</p>
            </li>

            <li data-step="window">
              <strong>第 2 步 · 评论时间窗与样本预估</strong>
              <div className="sage-sentiment-controls-row" role="radiogroup" aria-label="会话评论时间窗">
                {([30, 90] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={days === val}
                    className={days === val ? 'sage-store-quote__choice is-active' : 'sage-store-quote__choice'}
                    onClick={() => setDays(val)}
                  >
                    {`近 ${String(val)} 天`}
                  </button>
                ))}
                <span className="sage-sentiment-metric-num">
                  {currentEstimated === null ? '样本量待估算' : `预估有效评论 ${String(currentEstimated)} 条`}
                </span>
              </div>
              {reminder !== null ? (
                <div className="sage-store-quote__reminder" data-tone="warning" role="status">
                  <span>{reminder}</span>
                  {days === 30 ? (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setDays(90)
                        setSampleTierMode('ok')
                        setNote('已切换至近 90 天窗口，样本量提升至 68 条。')
                      }}
                    >
                      一键切到近 90 天
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>

            <li data-step="confirm">
              <div className="sage-sentiment-step-head">
                <strong>第 3 步 · 报价确认与启动</strong>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setBetaEligible((v) => !v)}
                >
                  {betaEligible ? '切换非内测视图' : '切回内测白名单视图'}
                </button>
              </div>
              <div className="sage-sentiment-quote-summary">
                <span className="sage-sentiment-metric-num">
                  {`${String(card.unitPrice)} credits 占位报价 · ${betaEligible ? '内测白名单：本次免扣额度' : '正式计费：准备中'}`}
                </span>
                {betaEligible ? (
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setPhase('result')
                      setNote('已按内测白名单免扣启动并生成标准三件产物。')
                    }}
                  >
                    确认并开始分析
                  </button>
                ) : (
                  <button
                    type="button"
                    className="plugin-uninstall-locked"
                    disabled
                    title="非内测白名单账号暂不可启动云端付费任务，计费通道准备中"
                  >
                    准备中
                  </button>
                )}
              </div>
            </li>
          </ol>
        </div>
      ) : (
        <div className="sage-sentiment-result-body" data-testid="session-sentiment-result">
          <div className="sage-sentiment-controls-row" role="group" aria-label="样本三档结算模拟">
            <span className="control-note">样本结算档位：</span>
            <SegmentedControl
              options={SAMPLE_TIER_OPTIONS}
              value={sampleTierMode}
              onChange={setSampleTierMode}
              label="样本结算档位"
            />
            <span className="sage-tone-badge" data-tone={sampleTierMode === 'ok' ? 'success' : 'warning'}>
              {`结算：${chargeText(effectiveRun)}`}
            </span>
          </div>

          {notice !== null ? (
            <div className="sage-store-result__sample" data-tone={notice.tone} role="status">
              <strong>{notice.title}</strong>
              <p>{notice.detail}</p>
            </div>
          ) : null}

          {sampleTierMode === 'insufficient' ? (
            <div className="control-actions">
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setDays(90)
                  setSampleTierMode('ok')
                  setNote('已放宽至近 90 天重新拉取，获得 68 条有效评论。')
                }}
              >
                一键切到近 90 天重试
              </button>
            </div>
          ) : (
            <>
              <ul className="sage-store-result__deliverables" aria-label="三件标准交付产物">
                {DELIVERABLE_FILES.map((item) => (
                  <li key={item.kind} data-kind={item.kind}>
                    <div className="sage-sentiment-deliverable-copy">
                      <strong>{DELIVERABLE_LABELS[item.kind]}</strong>
                      <small>{`${item.filename} · ${item.summary}`}</small>
                    </div>
                    {item.kind === 'reviews' || item.kind === 'topics' ? (
                      <button
                        type="button"
                        className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                        data-export-csv={item.kind}
                        disabled={!unlocked}
                        aria-disabled={!unlocked || undefined}
                        onClick={() => handleExportDeliverableCsv(item.kind as 'reviews' | 'topics', item.filename)}
                      >
                        导出 CSV
                      </button>
                    ) : null}
                    <span className="sage-tone-badge" data-tone={unlocked ? 'success' : 'warning'}>
                      {unlocked ? '可导出' : '待律衡复核'}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="sage-sentiment-compliance-bar" role="region" aria-label="律衡合规导出门禁">
                <div className="sage-sentiment-title-group">
                  <StatusDot
                    tone={unlocked ? 'success' : 'warning'}
                    label={unlocked ? '律衡复核通过' : '律衡复核中'}
                  />
                  <span className="control-note">
                    {unlocked
                      ? '已替换为食品接触级合规表达，已解锁复制与导出。'
                      : '存在「零细菌」绝对化表达，需替换为安全表达后解锁。'}
                  </span>
                </div>
                <div className="control-actions">
                  <button
                    type="button"
                    className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                    disabled={!unlocked}
                    aria-disabled={!unlocked || undefined}
                    title={unlocked ? '复制草稿' : '律衡复核通过前锁定复制草稿'}
                    onClick={() => setNote('已复制安全修订稿到剪贴板。')}
                  >
                    复制稿件
                  </button>
                  <button
                    type="button"
                    className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                    disabled={!unlocked}
                    aria-disabled={!unlocked || undefined}
                    title={unlocked ? '导出文件' : '律衡复核通过前锁定导出文件'}
                    onClick={() => setNote('已导出三件标准产物。')}
                  >
                    导出交付物
                  </button>
                  {!unlocked && (
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => { setSafeReplaced(true); setNote('已替换为「316L 食品接触级内胆」，律衡复核解锁。') }}
                    >
                      一键替换为安全表达
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          <div className="sage-store-result__handoffs" aria-label="五位专家后续接力">
            <p className="control-note">5 位标准专家接力卡（仅出草稿，不改线上店铺）：</p>
            <ul className="sentiment-relay-seals">
              {EXPERT_HANDOFFS.map((item) => {
                const label = handoffExpertLabel(item)
                return (
                  <li key={item.expertId} className="sage-store-handoff">
                    <span className="sage-sentiment-title-group">
                      <ExpertPortrait expertId={item.expertId} alias={item.expertName} size={20} />
                      <span>{`${item.insight} · ${label}`}</span>
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        const prompt = `请「${label}」基于 ${productRef} 的「${item.insight}」结论起草下一步方案草稿。`
                        onSuggest?.(prompt)
                        setNote(`已填入「${label}」接力指令草稿。`)
                      }}
                    >
                      {`交给 ${label}`}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          {canAppeal ? (
            <p className="control-note">交付后 3 天内支持结果异议申诉，2 个工作日内人工复核答复。</p>
          ) : null}
          {decidedVerdict !== null ? (
            <StoreAppealVerdictDualCard
              appealNumber={decidedVerdict.referenceNo}
              verdict={decidedVerdict}
              onOpenRefundLedger={() => requestOpenUsageLedger()}
            />
          ) : null}
        </div>
      )}

      {note !== null ? <p className="control-note" role="status">{note}</p> : null}
    </section>
  )
}
