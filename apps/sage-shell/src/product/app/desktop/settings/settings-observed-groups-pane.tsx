import { useEffect, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { DesktopMatterList, DesktopReadoutDiagnostics, DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import type { SettingsController } from './settings-controller.js'
import type { SettingsObservedGroup } from './settings-observed.js'
import { SettingsSandboxCompanionsSection } from './settings-sandbox-companions-pane.js'

interface StorageBucket {
  readonly id: 'conversations-and-index' | 'writeback-snapshots' | 'temp-cache'
  readonly label: string
  readonly bytes: number
  readonly fileCount: number
}

const EMPTY_BUCKETS: readonly StorageBucket[] = [
  { id: 'conversations-and-index', label: '对话与索引', bytes: 0, fileCount: 0 },
  { id: 'writeback-snapshots', label: '写回快照', bytes: 0, fileCount: 0 },
  { id: 'temp-cache', label: '临时缓存', bytes: 0, fileCount: 0 },
]

function formatStorageBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${String(Math.max(0, Math.round(bytes)))} B`
}

function parseStorageBuckets(raw: unknown): readonly StorageBucket[] | null {
  if (raw === null || typeof raw !== 'object') return null
  const cats = (raw as { categories?: unknown }).categories
  if (!Array.isArray(cats) || cats.length === 0) return null
  const out: StorageBucket[] = []
  for (const entry of cats) {
    if (entry === null || typeof entry !== 'object') continue
    const r = entry as Record<string, unknown>
    if (r.id !== 'conversations-and-index' && r.id !== 'writeback-snapshots' && r.id !== 'temp-cache') continue
    out.push({
      id: r.id,
      label: typeof r.label === 'string' ? r.label : r.id,
      bytes: typeof r.bytes === 'number' && Number.isFinite(r.bytes) ? Math.max(0, r.bytes) : 0,
      fileCount: typeof r.fileCount === 'number' && Number.isFinite(r.fileCount) ? Math.max(0, r.fileCount) : 0,
    })
  }
  return out.length > 0 ? out : null
}

/** R17-A (wave 1): one observed page reproduced as structure. Every row carries its observed
 *  label and description verbatim; a row with no wired control answers the honest featureUnavailable state.
 *  ADR-0474 removed the 常规 toggles, so no row in this pane exposes a switch anymore; the only
 *  surviving action is the 扩展管理 → 前往扩展页 cross-page jump. */
export function ObservedGroupsPane({ heading, note, groups, settings, onNavigatePage, runtimeCapabilities, diagnostics, activeApprovalGrants, onRevokeApprovalGrant, onLockWorkspace }: {
  readonly heading: string
  readonly note: string
  readonly groups: readonly SettingsObservedGroup[]
  readonly settings?: SettingsController
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
  readonly runtimeCapabilities?: import('../client/client.js').DesktopRuntimeCapabilities
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly activeApprovalGrants?: readonly import('../session/session.js').DesktopApprovalGrant[]
  readonly onRevokeApprovalGrant?: (grantId: string) => Promise<import('../session/session-controls.js').SessionControlResult>
  readonly onLockWorkspace?: () => void
  readonly automation?: DesktopAutomation
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly matterList?: DesktopMatterList
}): ReactNode {
  const i18n = useDesktopCopy()
  const [readKind, setReadKind] = useState<'pending' | 'read' | 'unavailable'>(settings === undefined ? 'unavailable' : 'pending')
  const [storageBuckets, setStorageBuckets] = useState<readonly StorageBucket[]>(EMPTY_BUCKETS)
  const [storageBusy, setStorageBusy] = useState(false)
  const [storageNote, setStorageNote] = useState<string | null>(null)
  const refreshStorage = async (): Promise<void> => {
    if (storageBusy) return
    setStorageBusy(true)
    try {
      const res = await fetch('/.sage/diagnostics/export?d97=storage-lifecycle', {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const body = await res.json().catch(() => null)
      const parsed = res.ok ? parseStorageBuckets(body) : null
      if (parsed !== null) {
        setStorageBuckets(parsed)
        setStorageNote('已刷新本机三类存储占用。')
      } else {
        setStorageNote('当前未连上存储统计接口，暂显示占位值。')
      }
    } catch {
      setStorageNote('当前处于离线或受限环境，未能刷新存储统计。')
    } finally {
      setStorageBusy(false)
    }
  }
  const clearTempCache = async (): Promise<void> => {
    if (storageBusy) return
    setStorageBusy(true)
    try {
      const res = await fetch('/.sage/diagnostics/open-crash-dumps?d97=clear-temp-cache', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const body = await res.json().catch(() => null) as { breakdown?: unknown; reclaimedBytes?: unknown } | null
      if (res.ok && body !== null) {
        const nextBuckets = parseStorageBuckets(body.breakdown)
        if (nextBuckets !== null) setStorageBuckets(nextBuckets)
        const freed = typeof body.reclaimedBytes === 'number' ? formatStorageBytes(body.reclaimedBytes) : '0 B'
        setStorageNote(`已清理临时缓存（释放 ${freed}），对话、知识库、写回快照与设置均未受影响。`)
      } else {
        setStorageNote('临时缓存清理未完成，请稍后重试。')
      }
    } catch {
      setStorageNote('当前处于离线或受限环境，未能执行临时缓存清理。')
    } finally {
      setStorageBusy(false)
    }
  }
  const totalStorageBytes = storageBuckets.reduce((sum, item) => sum + item.bytes, 0)
  const bucketPct = (bytes: number): string => totalStorageBytes <= 0 ? '33.3%' : `${((bytes / totalStorageBytes) * 100).toFixed(1)}%`
  const segClassOf = (id: StorageBucket['id']): string =>
    id === 'conversations-and-index' ? 'd7-stseg-conv' : id === 'writeback-snapshots' ? 'd7-stseg-snap' : 'd7-stseg-cache'
  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((snapshot) => {
      setReadKind(snapshot.read.kind === 'read' ? 'read' : 'unavailable')
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])
  const copy = settings === undefined
    ? note
    : readKind === 'pending'
      ? `${note}（正在加载…）`
      : readKind === 'read'
        ? note
        : `${note}（暂时没加载出来）`
  return <section className="settings-observed" aria-label={heading}>
    <header>
      <h2>{heading}</h2>
      <p>{copy}</p>
    </header>
    {groups.map((group) => <section className="settings-observed-group settings-observed-card d7-card" key={group.group} aria-label={group.group}>
      <h3>{group.group}</h3>
      <ul>
        {group.rows.map((row) => {
          const isJumpExtension = heading === '扩展管理' && row.label === '已安装扩展'
          return <li className="settings-observed-row" key={row.label}>
            <span className="settings-row-tile" aria-hidden="true"><Icon name={group.icon} size={16} /></span>
            <span className="settings-row-text">
              <strong>{row.label}</strong>
              <small>{row.note}</small>
            </span>
            {isJumpExtension && onNavigatePage !== undefined
              ? <button type="button" className="text-button" aria-label="打开扩展页"
                onClick={() => onNavigatePage('扩展')}>去管理扩展</button>
              : null}
            <span className="settings-observed-state">
              {row.stateLabel !== undefined
                ? row.stateLabel
                : settings === undefined
                  ? i18n.common.featureUnavailable
                  : isJumpExtension && onNavigatePage !== undefined
                    ? '可用'
                    : i18n.common.featureUnavailable}
            </span>
          </li>
        })}
      </ul>
    </section>)}
    {heading === '安全' ? <section className="settings-observed-group settings-observed-card d7-card" aria-label="存储与缓存管理" data-storage-lifecycle="true">
      <div className="d7-sthead">
        <h3>存储占用与安全瘦身</h3>
        <div className="sg-row-actions">
          <button type="button" className="text-button" aria-label="刷新存储统计" disabled={storageBusy} onClick={() => { void refreshStorage() }}>刷新统计</button>
          <button type="button" className="text-button" aria-label="清理临时缓存" disabled={storageBusy} onClick={() => { void clearTempCache() }}>清理临时缓存</button>
        </div>
      </div>
      <div className="d7-stbar" role="img" aria-label="本机存储分段分布条">
        {storageBuckets.map((bucket) => (
          <span key={bucket.id} className={segClassOf(bucket.id)} style={{ width: bucketPct(bucket.bytes) }} />
        ))}
      </div>
      <ul className="d7-list" aria-label="存储分类明细">
        {storageBuckets.map((bucket) => (
          <li key={bucket.id} className="d7-row">
            <div className="partition-row-main">
              <strong><span className={`d7-stdot ${segClassOf(bucket.id)}`} aria-hidden="true" /> {bucket.label}</strong>
              <small>{bucket.id === 'temp-cache' ? '仅清理临时缓存文件，可安全回收' : '受保护数据，清理时绝不触碰'}</small>
            </div>
            <span className="ds1-num">{formatStorageBytes(bucket.bytes)}</span>
          </li>
        ))}
      </ul>
      {storageNote !== null ? <p className="page-note" role="status">{storageNote}</p> : null}
    </section> : null}
    {heading === '安全' ? <SettingsSandboxCompanionsSection
      {...(runtimeCapabilities?.state === 'read' ? { initialState: runtimeCapabilities } : {})}
      {...(settings === undefined ? {} : { settings })}
      {...(diagnostics === undefined ? {} : { diagnostics })}
      {...(activeApprovalGrants === undefined ? {} : { activeApprovalGrants })}
      {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
      {...(onLockWorkspace === undefined ? {} : { onLockWorkspace })}
    /> : null}
  </section>
}
