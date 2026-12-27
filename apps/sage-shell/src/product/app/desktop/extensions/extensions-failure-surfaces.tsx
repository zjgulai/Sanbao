/**
 * Wave M5 (ADR-0696): Four-position Extension failure feedback & market surface helpers.
 * - A14b: Read failure (`StatePanel`: 44px rounded icon -> title -> detail -> [重试] + [查看诊断])
 * - A14c: Refresh failure (single-line inline banner keeping cached plugin cards intact)
 * - A20b / A21b: Market install failure message helpers & shared state type
 * - A01p: Pre-launch silent blank space with NO StatePanel
 */
import { useEffect, useState, type ReactNode } from 'react'

import { nonEmpty } from '../../../../base/non-empty.js'
import { readSessionWindowBag } from '../settings/settings-view.js'
import { describeReasonFamily } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import type { ExtensionsController, ExtensionsControllerSnapshot, ExtensionsRead } from './extensions-controller.js'
import type { ExtensionKind } from './extensions-page.js'

export interface MarketInstallErrorState {
  readonly entryId: string
  readonly code: string
  readonly detail?: string | null
  readonly surface: 'list' | 'drawer'
}

export type LocalExtensionEntry = {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly origin: 'user'
}

export type LocalExtensionsMap = Readonly<Record<ExtensionKind, readonly LocalExtensionEntry[]>>

const MARKET_INSTALL_REASON_COPY: Readonly<Record<string, string>> = {
  'plugin-install-verification-failed': '本地扩展目录校验未通过',
  'plugin-install-network-interrupted': '网络中断，请重试',
  'plugin-install-unavailable': '安装服务暂时不可用，请重试',
}

export function isRetiredMarketPlugin(idOrName: string): boolean {
  return idOrName === 'seller-protocol' || idOrName === 'dsh-plugin-seller-protocol'
}

export function normalizeExtensionDisplayName(id: string, displayName: string): string {
  if (id === 'nexscope' || displayName === '@nexscope/dsh-nexscope' || displayName.trim().toLowerCase() === 'nexscope') {
    return 'Nexscope'
  }
  return displayName
}

export function formatPluginVersion(version: string): string {
  const trimmed = version.trim()
  if (trimmed === '') return ''
  return /^\d/u.test(trimmed) ? `v${trimmed}` : trimmed
}

/** Wave D5 (ADR-0725): map raw browser-skill capability identifiers to plain Chinese seller labels. */
export function sanitizeCapabilityTerm(text: string): string {
  return text.replace(/\b(?:bsk_)?browser_snapshot\b/giu, '页面结构快照')
}

export function describeMarketInstallFailure(code: string, detail?: string | null): string {
  if (nonEmpty(detail) && detail.trim() !== '') {
    const cleaned = detail.trim()
    if (!/\b(?:DSH|Harness|Host)\b/u.test(cleaned)) return cleaned
  }
  if (Object.hasOwn(MARKET_INSTALL_REASON_COPY, code)) return MARKET_INSTALL_REASON_COPY[code]!
  return describeReasonFamily(code)
}

export function readInitialLocalExtensions(): LocalExtensionsMap {
  const bag = readSessionWindowBag() as { sageLocalExtensions?: Record<string, unknown> }
  if (bag.sageLocalExtensions && typeof bag.sageLocalExtensions === 'object') {
    const saved = bag.sageLocalExtensions as Partial<Record<ExtensionKind, readonly LocalExtensionEntry[]>>
    return { 扩展包: [], 技能: saved.技能 ?? [], 连接器: saved.连接器 ?? [] }
  }
  return { 扩展包: [], 技能: [], 连接器: [] }
}

type ExtensionsReadOk = Extract<ExtensionsRead, { readonly kind: 'read' }>

function readOkOf(snap: ExtensionsControllerSnapshot | null): ExtensionsReadOk | null {
  if (snap === null) return null
  if (snap.read.kind === 'read') return snap.read
  return snap.lastRead ?? null
}

export function useCachedExtensionsRead(controller: ExtensionsController | undefined): {
  readonly snapshot: ExtensionsControllerSnapshot | null
  readonly effectiveRead: ExtensionsReadOk | null
  readonly initialReadFailed: boolean
  readonly refreshFailed: boolean
  readonly refreshErrorCode: string | null
  readonly unavailableCode: string | null
} {
  const [snapshot, setSnapshot] = useState<ExtensionsControllerSnapshot | null>(controller?.snapshot() ?? null)
  const [cachedRead, setCachedRead] = useState<ExtensionsReadOk | null>(() => readOkOf(controller?.snapshot() ?? null))

  useEffect(() => {
    if (controller === undefined) return undefined
    const apply = (next: ExtensionsControllerSnapshot): void => {
      setSnapshot(next)
      const ok = readOkOf(next)
      if (ok !== null) setCachedRead(ok)
    }
    const unsubscribe = controller.subscribe(apply)
    void controller.refresh()
    return unsubscribe
  }, [controller])

  const effectiveRead = snapshot?.read.kind === 'read'
    ? snapshot.read
    : (snapshot?.lastRead ?? cachedRead)
  const unavailableCode = snapshot !== null && snapshot.read.kind === 'unavailable'
    ? (snapshot.read.code ?? 'extensions-store-unavailable')
    : (snapshot?.refreshErrorCode ?? null)
  const initialReadFailed = snapshot !== null && snapshot.read.kind === 'unavailable' && effectiveRead === null
  const refreshFailed = snapshot !== null && effectiveRead !== null && (
    snapshot.read.kind === 'unavailable' || snapshot.refreshFailed === true
  )

  return {
    snapshot,
    effectiveRead,
    initialReadFailed,
    refreshFailed,
    refreshErrorCode: refreshFailed ? (snapshot?.refreshErrorCode ?? unavailableCode) : null,
    unavailableCode,
  }
}

export function ExtensionsReadFailedPanel({
  reason,
  onRetry,
  onOpenDiagnostics,
}: {
  readonly reason: string | null
  readonly onRetry: () => void
  readonly onOpenDiagnostics?: (() => void) | undefined
}): ReactNode {
  const [diagOpen, setDiagOpen] = useState(false)
  const code = reason ?? 'extensions-store-unavailable'
  return (
    <div className="ds1-state-wrap" data-m5-screen="a14b">
      <StatePanel
        tone="unavailable"
        icon="refresh"
        title="扩展暂时无法读取"
        detail="本机扩展目录读取失败，已安装的扩展仍在运行。可以重试，或查看诊断信息。"
        reason={code}
        primary={{ label: '重试', onClick: onRetry }}
        secondary={{
          label: '查看诊断',
          onClick: () => {
            setDiagOpen((prev) => !prev)
            onOpenDiagnostics?.()
          },
        }}
      />
      {diagOpen ? (
        <div className="m5-diagnostics-panel" role="region" aria-label="扩展读取诊断信息" data-extensions-diagnostics="open">
          <p><strong>诊断摘要</strong>：本机扩展目录本次读取失败，已运行扩展未受影响。</p>
          <p>原因代码：<code>{code}</code></p>
          <p>建议操作：点击「重试」重新读取；若持续失败，请前往「账号与设置 › 帮助与诊断」导出脱敏诊断包。</p>
        </div>
      ) : null}
    </div>
  )
}

export function ExtensionsRefreshFailedBanner({
  reason,
  onRetry,
}: {
  readonly reason: string | null
  readonly onRetry: () => void
}): ReactNode {
  return (
    <div
      className="ds1-banner m5-refresh-banner"
      data-tone="warning"
      role="status"
      data-m5-screen="a14c"
      {...(reason === null ? {} : { 'data-reason': reason })}
    >
      <span className="ds1-banner-copy">刷新失败：列表显示的是上次读取的结果。</span>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onRetry}>重试</button>
      </div>
    </div>
  )
}

export function MarketPrelaunchBlank({
  headingLabel = '市场 · 扩展包',
}: {
  readonly headingLabel?: string
}): ReactNode {
  return (
    <section className="m5-prelaunch-blank" aria-label="市场筹备占位" data-m5-screen="a01p" data-market-prelaunch="true">
      <p className="page-note">
        <span>{headingLabel}</span>
        <span className="m5-market-count">0</span>
      </p>
      <p className="page-note">
        官方扩展包分批准入上架中 · 已获准方案可通过右上角「导入 Store 接入计划」受控挂载
      </p>
    </section>
  )
}
