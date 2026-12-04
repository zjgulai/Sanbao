import { useEffect, useState, type ReactNode } from 'react'
import { BillingEstimateSection } from './billing-estimate-section.js'
import type { DesktopLocalTokenLimits, DesktopUsage, DesktopUsageTokens } from '../client/client.js'
import type { Page } from '../desktop-home-content.js'
import { ParameterField } from '../composer/parameter-field.js'
import type { SettingsController, SettingsControllerSnapshot } from './settings-controller.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { PageHeader } from '../ui/page-header.js'
import { decideUsageAlert, usageAlertSentence } from './usage-alert.js'
import { UsageCompactStatus } from './usage-compact-status.js'

/** 用量与账单（帧 62/63）。
 *
 *  数据只有一处来源：main 投影的 `usage`（`UsageStatus`）。它有三个诚实答案，本页照实显示：
 *  `read` 给真实数字，`unavailable` 给原因码，`undefined`（尚未读到）给「尚未读取」。
 *  **没有第四个答案「当作 0」**：把缺读数画成 0% 会让人误以为额度充足。
 *
 *  帧 63 的三张汇总卡（本期额度 / 本回合用量 / 账单与发票）共用这一条读数。
 *  本地估算记录走 `/.sage/billing`（Q-L1 本地推算），由 BillingEstimateSection 自取数：
 *  只显示真实生成的 BILL- 估算快照与价目表，不填任何厂商账单金额。
 *  第三方账单、发票与官网加购没有 provider 且按 Q-L2 决策不接入外部支付页——
 *  「账单与发票」卡与「本期消耗明细」只写明缺什么，不显示占位金额或外链。 */

/**
 * ADR-0446: the alert thresholds, edited with the Blender-style field (ADR-0444).
 *
 * Why this section exists at all: before it, the usage page could only *look*. A user reading
 * "remaining 12 / 20" had no way to make Sage speak up before it hit zero — the number was inert.
 *
 * The three states stay apart, exactly like the quota cards above:
 *  - `null` = no alert set. The field shows 未设置, never 0 ("never warn" is a different choice).
 *  - a number = a saved threshold, read back from the route, not from this component's memory.
 *  - `settings === undefined` = the controller is absent for this page, so the section says so
 *    instead of drawing a control that would silently drop every edit.
 *
 * A save publishes only after the authoritative re-read, so a refused POST leaves the stored
 * value on screen rather than the number the user typed.
 */
function UsageThresholds({ settings, usage }: { readonly settings?: SettingsController, readonly usage: DesktopUsage | undefined }): ReactNode {
  const [snapshot, setSnapshot] = useState<SettingsControllerSnapshot | undefined>(() => settings?.snapshot())
  useEffect(() => {
    if (settings === undefined) return undefined
    const unsubscribe = settings.subscribe(setSnapshot)
    void settings.refresh()
    return unsubscribe
  }, [settings])

  if (settings === undefined) {
    return <p className="workspace-note" role="status">告警线暂时不能在这里设置。</p>
  }
  if (snapshot === undefined) return <p className="workspace-note" role="status">还没有读到告警线。</p>
  if (snapshot.read.kind === 'unavailable') {
    return <p className="workspace-note" role="status">
      {'告警线暂时读不出来，这不代表没有告警。'}
    </p>
  }

  const save = settings.saveUsageThresholds
  const stored = snapshot.read.value.usage
  const busy = snapshot.saving
  const note = snapshot.lastSave === 'saved'
    ? '已保存到本机。'
    : snapshot.lastSave === 'refused'
      ? '保存未完成：本机未确认，仍显示上次保存的值。'
      : undefined
  return <>
    <ParameterField label="套餐额度告警阈值" value={stored.planRemainingPercent} min={0} max={100}
      step={1} snap="integer" unit="%" defaultValue={0} disabled={busy || save === undefined}
      onChange={(next) => { void settings.saveUsageThresholds?.({ planRemainingPercent: next }) }}
      {...(note === undefined ? {} : { note })} />
    <ParameterField label="资源包告警阈值" value={stored.resourcesRemainingPercent} min={0} max={100}
      step={1} snap="integer" unit="%" defaultValue={0} disabled={busy || save === undefined}
      onChange={(next) => { void settings.saveUsageThresholds?.({ resourcesRemainingPercent: next }) }} />
    <p className="workspace-note" role="status">
      {save === undefined
        ? '当前页面仅支持查看阈值，修改不会保存。'
        : '清空表示不设告警，不同于设为零。'}
    </p>
    <UsageAlertVerdict usage={usage} thresholds={{
      state: 'read',
      planRemainingPercent: stored.planRemainingPercent,
      resourcesRemainingPercent: stored.resourcesRemainingPercent,
    }} />
  </>
}

/**
 * ADR-0447: the verdict, computed from the reading and the threshold the route just returned.
 *
 * Four answers, each with its own sentence so none can be mistaken for another:
 *  - `alerting` names the quota, the reading and the line;
 *  - `clear`    says the check ran and nothing crossed — only when both sides were read;
 *  - `unknown`  names what could not be read (a missing reading is never "you are fine");
 *  - no line    says no threshold is set, which is not "no alert".
 * Nothing is stored: this is a decision over facts the page already holds, so re-reading cannot
 * accumulate duplicate alerts the way a notification record would.
 */
function UsageAlertVerdict({ usage, thresholds }: {
  readonly usage: DesktopUsage | undefined
  readonly thresholds: { readonly state: 'read', readonly planRemainingPercent: number | null, readonly resourcesRemainingPercent: number | null }
}): ReactNode {
  if (thresholds.planRemainingPercent === null && thresholds.resourcesRemainingPercent === null) {
    return <p className="workspace-note" role="status">还没有设置告警线，因此不会提示。</p>
  }
  if (usage === undefined) return <p className="workspace-note" role="status">还没有读到用量，读到后才会判断是否告警。</p>

  const decision = decideUsageAlert({ usage, thresholds })
  if (decision.state === 'alerting') {
    return <div className="usage-alert" role="alert" aria-label="额度告警">
      {decision.alerts.map((alert) => <p key={alert.quota} className="usage-alert-line">{usageAlertSentence(alert)}</p>)}
    </div>
  }
  if (decision.state === 'unknown') {
    return <p className="workspace-note" role="status">
      {'告警线已设置，但用量暂时读不出来，这不代表额度充足。'}
    </p>
  }
  return <p className="workspace-note" role="status">当前剩余比例高于告警线，没有告警。</p>
}

function percentOf(quota: { readonly remaining: number, readonly total: number }): number | null {
  if (quota.total <= 0) return null
  return Math.round((quota.remaining / quota.total) * 100)
}

function QuotaCard({ title, quota }: { readonly title: string, readonly quota: { readonly remaining: number, readonly total: number } }): ReactNode {
  const percent = percentOf(quota)
  return <section className="usage-card" aria-label={title}>
    <h2>{title}</h2>
    <p className="usage-figure">
      <strong>{String(quota.remaining)}</strong>
      <span>{` / ${String(quota.total)}`}</span>
    </p>
    <small className="page-note">当前周期剩余额度</small>
    {percent === null ? null : <div className="usage-bar" role="img" aria-label={`剩余 ${String(percent)}%`}>
      <span style={{ width: `${String(percent)}%` }} />
    </div>}
  </section>
}

function parsePositiveLimitInput(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (!/^[1-9]\d*$/u.test(trimmed)) return 'invalid'
  const num = Number(trimmed)
  return Number.isSafeInteger(num) && num >= 1 ? num : 'invalid'
}

function LocalTokenLimitsCard({ localTokenLimits, settings, onRefreshState }: {
  readonly localTokenLimits?: DesktopLocalTokenLimits
  readonly settings?: SettingsController
  readonly onRefreshState?: () => void
}): ReactNode {
  const copy = DESKTOP_COPY.localTokenLimits
  const [dailyInput, setDailyInput] = useState(() => localTokenLimits?.dailyTokenLimit == null ? '' : String(localTokenLimits.dailyTokenLimit))
  const [sessionInput, setSessionInput] = useState(() => localTokenLimits?.sessionTokenLimit == null ? '' : String(localTokenLimits.sessionTokenLimit))
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setDailyInput(localTokenLimits?.dailyTokenLimit == null ? '' : String(localTokenLimits.dailyTokenLimit))
    setSessionInput(localTokenLimits?.sessionTokenLimit == null ? '' : String(localTokenLimits.sessionTokenLimit))
  }, [localTokenLimits?.dailyTokenLimit, localTokenLimits?.sessionTokenLimit])

  const saveLimits = async (): Promise<void> => {
    if (settings?.saveLocalTokenLimits === undefined) { setNote('当前页面仅支持查看上限，修改不会保存。'); return }
    const daily = parsePositiveLimitInput(dailyInput)
    const session = parsePositiveLimitInput(sessionInput)
    if (daily === 'invalid' || session === 'invalid') { setNote('请输入大于 0 的整数，或留空。'); return }
    setSaving(true)
    setNote(null)
    try {
      const res = await settings.saveLocalTokenLimits({ dailyTokenLimit: daily, sessionTokenLimit: session })
      setNote(res.outcome === 'saved' ? '已保存到本机。' : '保存未完成：本机未确认，仍显示上次保存的值。')
      if (res.outcome === 'saved') onRefreshState?.()
    } finally {
      setSaving(false)
    }
  }

  return <section className="usage-card" aria-label={copy.cardTitle} data-local-token-limits="true">
    <h2>{copy.cardTitle}</h2>
    <label className="sg-field"><span>{copy.dailyLabel}</span>
      <input type="text" inputMode="numeric" aria-label={copy.dailyLabel} placeholder="未设置" value={dailyInput} disabled={saving} onChange={(e) => setDailyInput(e.target.value)} /></label>
    <label className="sg-field"><span>{copy.sessionLabel}</span>
      <input type="text" inputMode="numeric" aria-label={copy.sessionLabel} placeholder="未设置" value={sessionInput} disabled={saving} onChange={(e) => setSessionInput(e.target.value)} /></label>
    <div><button type="button" className="text-button" disabled={saving || settings?.saveLocalTokenLimits === undefined} onClick={() => { void saveLimits() }}>保存上限</button></div>
    {localTokenLimits === undefined
      ? <p className="workspace-note" role="status">{copy.unsetNote}</p>
      : localTokenLimits.state === 'unavailable'
        ? <p className="workspace-note" role="status" data-reason={localTokenLimits.reason}>{copy.unavailableNote}</p>
        : <p className="workspace-note" role="status" data-limit-status={localTokenLimits.status}>
            {`今日已用 ${String(localTokenLimits.dailyTokens)} token${localTokenLimits.sessionTokens === null ? '' : ` · 当前任务已用 ${String(localTokenLimits.sessionTokens)} token`}。${localTokenLimits.status === 'unset' ? copy.unsetNote : localTokenLimits.status === 'exceeded' ? copy.bannerDailyExceeded : '当前未超出上限。'}`}
          </p>}
    {note === null ? null : <p className="workspace-note" role="status">{note}</p>}
  </section>
}

export function UsageBillingPage({ usage, tokens, localTokenLimits, onRefreshState, settings }: { readonly usage: DesktopUsage | undefined, readonly tokens?: DesktopUsageTokens, readonly localTokenLimits?: DesktopLocalTokenLimits, readonly onRefreshState?: () => void, readonly navigate?: (page: Page) => void, readonly settings?: SettingsController }): ReactNode {
  return <section className="welcome-content partition-page" aria-label={DESKTOP_COPY.settings.usageTitle}>
    <PageHeader title={DESKTOP_COPY.settings.usageTitle} subtitle={DESKTOP_COPY.settings.usageSubtitle} />
    <div className="usage-cards">
      {usage !== undefined && usage.state === 'read'
        ? <section className="usage-card" aria-label="本期额度">
          <h2>本期额度</h2>
          <QuotaCard title="套餐额度" quota={usage.plan} />
          <QuotaCard title="资源包" quota={usage.resources} />
          <p className="workspace-note" role="status">{`更新时间：${usage.readAt}`}</p>
        </section>
        : null}
      <section className="usage-card" aria-label="本轮对话用量">
        <h2>本轮对话用量</h2>
        {tokens === undefined
          ? <p className="workspace-note" role="status">还没加载到本轮用量。</p>
          : tokens.state === 'unavailable'
            ? <p className="workspace-note" role="status" data-reason={tokens.reason}>{'本轮用量没加载出来，请重试。'}</p>
            : <>
              <p className="usage-figure">
                <strong>{tokens.pressureTokens === null ? '—' : String(tokens.pressureTokens)}</strong>
                {tokens.contextWindow === null ? null : <span>{` / ${String(tokens.contextWindow)}（上下文窗口）`}</span>}
              </p>
              <p className="workspace-note" role="status">
                当前对话窗口的实时占用量，不计入套餐扣费。
              </p>
            </>}
      </section>
      <section className="usage-card" aria-label="额度告警阈值">
        <h2>额度告警阈值</h2>
        <UsageThresholds {...(settings === undefined ? {} : { settings })} usage={usage} />
      </section>
      <LocalTokenLimitsCard {...(localTokenLimits === undefined ? {} : { localTokenLimits })} {...(settings === undefined ? {} : { settings })} {...(onRefreshState === undefined ? {} : { onRefreshState })} />
    </div>
    <BillingEstimateSection />
    <UsageCompactStatus usage={usage} />
  </section>
}
