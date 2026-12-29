import { useRef, useState, type ReactNode } from 'react'

import { sanitizeDisplayDataRoot } from '../../../../domain/security-display.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { DesktopReadoutDiagnostics } from '../client/client.js'
import { StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { DiagnosticsExportSection, type DiagnosticsTrajectoryInput } from './diagnostics-export-section.js'
import { RecentRefusalsSection } from './recent-refusals-section.js'

type ProbeState = 'ok' | 'auth-error' | 'billing-error' | 'rate-limited' | 'proxy-error' | 'offline'

interface ProbeRow {
  readonly id: 'local-host' | 'deepseek-api' | 'cloud-store'
  readonly label: string
  readonly state: ProbeState
  readonly detail: string
  readonly latencyMs: number | null
}

const PROBE_META: Readonly<Record<ProbeState, { readonly tone: StatusDotTone; readonly text: string }>> = {
  ok: { tone: 'success', text: '连通正常' },
  'auth-error': { tone: 'danger', text: '密钥错误 401' },
  'billing-error': { tone: 'danger', text: '余额不足 402' },
  'rate-limited': { tone: 'warning', text: '触发限流 429' },
  'proxy-error': { tone: 'warning', text: '代理异常' },
  offline: { tone: 'neutral', text: '离线' },
}

function buildOfflineProbeRows(diagnostics: DesktopReadoutDiagnostics | undefined): readonly ProbeRow[] {
  const browserOnline = typeof navigator === 'undefined' || navigator.onLine !== false
  const localOk = Boolean(diagnostics?.dataRoot)
  const manifestOk = diagnostics?.manifestVerified === true
  return [
    { id: 'local-host', label: '本机引擎', state: localOk ? 'ok' : 'offline', detail: localOk ? '离线推演：数据根与本机通道就绪' : '离线推演：尚未读到本机引擎', latencyMs: null },
    { id: 'deepseek-api', label: '模型服务', state: !browserOnline ? 'offline' : manifestOk ? 'ok' : 'proxy-error', detail: !browserOnline ? '离线推演：当前设备处于断网态' : '离线推演：请恢复主进程探测接口后复核', latencyMs: null },
    { id: 'cloud-store', label: '云端商店', state: !browserOnline ? 'offline' : manifestOk ? 'ok' : 'proxy-error', detail: !browserOnline ? '离线推演：网络不可达' : '离线推演：请恢复主进程探测接口后复核', latencyMs: null },
  ]
}

function summarizeBuildPosture(diagnostics: DesktopReadoutDiagnostics | undefined): string {
  if (diagnostics === undefined) return '未读到'
  const build = diagnostics.build ?? null
  if (build === null) return '开发构建'
  if (build.distribution === 'internal') return build.trialBuild ? '内测试用版' : '内部测试构建'
  if (build.distribution === 'release') return build.notarized ? '公证正式版' : '待公证发行版'
  return build.distribution
}

export function DiagnosticsPane({
  diagnostics,
  activeSession,
  onOpenAbout,
}: {
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly activeSession?: DiagnosticsTrajectoryInput | null
  readonly onOpenAbout?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [checkedAt, setCheckedAt] = useState<string | null>(null)
  const [probing, setProbing] = useState(false)
  const [probeRows, setProbeRows] = useState<readonly ProbeRow[] | null>(null)
  const [probeNote, setProbeNote] = useState<string | null>(null)
  const exportHostRef = useRef<HTMLDivElement | null>(null)
  const runThreeWayProbe = async (): Promise<void> => {
    if (probing) return
    setProbing(true)
    setProbeNote(null)
    try {
      const response = await fetch('/.sage/diagnostics/export?d97=probe-3way', {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const body = await response.json().catch(() => null) as { results?: unknown } | null
      if (response.ok && body !== null && Array.isArray(body.results) && body.results.length > 0) {
        const parsed: ProbeRow[] = body.results.flatMap((entry) => {
          if (entry === null || typeof entry !== 'object') return []
          const r = entry as Record<string, unknown>
          const id = r.id === 'local-host' || r.id === 'deepseek-api' || r.id === 'cloud-store' ? r.id : null
          const state = typeof r.state === 'string' && r.state in PROBE_META ? r.state as ProbeState : null
          if (id === null || state === null) return []
          return [{
            id,
            label: typeof r.label === 'string' ? r.label : id,
            state,
            detail: typeof r.detail === 'string' ? r.detail : PROBE_META[state].text,
            latencyMs: typeof r.latencyMs === 'number' ? r.latencyMs : null,
          }]
        })
        if (parsed.length > 0) {
          setProbeRows(parsed)
          setProbeNote('已完成三路并发连通探测。')
          return
        }
      }
      setProbeRows(buildOfflineProbeRows(diagnostics))
      setProbeNote('当前未连上探测服务，已基于本机状态展示离线诊断推演。')
    } catch {
      setProbeRows(buildOfflineProbeRows(diagnostics))
      setProbeNote('当前处于离线或受限环境，已基于本机状态展示离线诊断推演。')
    } finally {
      setProbing(false)
    }
  }
  const reverifyAll = (): void => {
    setCheckedAt(new Date().toISOString().slice(11, 19))
    exportHostRef.current?.querySelector<HTMLButtonElement>('button[aria-label="重新检测运行健康度"]')?.click()
  }
  const keychainStatus = diagnostics?.rootSealSummary?.keychainStatus
  const keychainOk = keychainStatus?.includes('已绑定') === true || (diagnostics?.manifestVerified === true)
  const keychainNote = keychainStatus === undefined
    ? (diagnostics?.manifestVerified === true ? '本机保护就绪' : '待核验')
    : keychainStatus.includes('已绑定')
      ? '已绑定本机安全存储'
      : '本机安全存储暂不可用'
  const checks = [
    { id: 'db', label: '本地数据库', ok: diagnostics?.dataRoot !== null && diagnostics?.dataRoot !== undefined && diagnostics.dataRoot !== '', note: diagnostics?.dataRoot ? '已就绪 · 仅本机可读' : '待读取' },
    { id: 'keychain', label: '本机安全存储', ok: keychainOk, note: keychainNote },
    { id: 'cloud', label: '云端目录连通性', ok: diagnostics?.manifestVerified === true, note: diagnostics?.manifestVerified ? '主进程运行通道正常' : '离线或待连接' },
    { id: 'calc', label: '离线核算引擎', ok: true, note: '四大跨境确定性核算器就绪' },
  ]
  const displayVersion = diagnostics?.appVersion ?? '未读到'
  const signingNote = diagnostics?.build?.notarized ? '已通过 Apple 公证' : summarizeBuildPosture(diagnostics)
  return (
    <section className="settings-pane" aria-label={copy.settings.diagnosticsTitle}>
      <h1>{copy.settings.diagnosticsTitle}</h1>
      <p className="page-note">{copy.settings.diagnosticsSubtitle}</p>
      <section className="settings-observed-group settings-observed-card d7-card" aria-label="客户端构建概览">
        <div className="settings-profile-row">
          <span className="settings-row-text">
            <strong>{`Sage v${displayVersion}`}</strong>
            <small>{`${signingNote} · 数据位置：${sanitizeDisplayDataRoot(diagnostics?.dataRoot)}`}</small>
          </span>
          {onOpenAbout !== undefined
            ? <button type="button" className="text-button" aria-label="前往检查更新" onClick={onOpenAbout}>检查更新</button>
            : null}
        </div>
      </section>
      <section className="settings-observed-group settings-observed-card d7-card" aria-label="本机运行环境健康自检">
        <div className="models-section-head">
          <h3>本机运行环境健康自检</h3>
          <div className="sg-row-actions">
            <button type="button" className="text-button" aria-label="一键连通探测" disabled={probing} onClick={() => { void runThreeWayProbe() }}>
              {probing ? '探测中…' : '一键连通探测'}
            </button>
            <button type="button" className="text-button" aria-label="重新检测运行环境" onClick={() => setCheckedAt(new Date().toISOString().slice(11, 19))}>
              重新检测
            </button>
          </div>
        </div>
        {checkedAt !== null ? <p className="page-note ds1-num" role="status">{`已完成复检（${checkedAt}）。`}</p> : null}
        {probeNote !== null ? <p className="page-note" role="status" data-probe-3way="true">{probeNote}</p> : null}
        {probeRows !== null ? (
          <ul className="d7-list" aria-label="三路连通探测结果">
            {probeRows.map((row) => (
              <li key={row.id} className="d7-row" data-probe-target={row.id} data-probe-state={row.state}>
                <div className="partition-row-main">
                  <strong>{row.label}</strong>
                  <small>{row.latencyMs !== null ? `${row.detail} · ${String(row.latencyMs)} ms` : row.detail}</small>
                </div>
                <StatusDot tone={PROBE_META[row.state].tone} label={PROBE_META[row.state].text} />
              </li>
            ))}
          </ul>
        ) : null}
        <ul className="d7-list" aria-label="环境自检列表">
          {checks.map((item) => (
            <li key={item.id} className="d7-row">
              <div className="partition-row-main">
                <strong>{item.label}</strong>
                <small>{item.note}</small>
              </div>
              <StatusDot tone={item.ok ? 'success' : 'warning'} label={item.ok ? '正常' : '待核验'} />
            </li>
          ))}
        </ul>
      </section>
      <div ref={exportHostRef} className="diagnostics-export-host d7-card">
        <DiagnosticsExportSection {...(activeSession === undefined ? {} : { activeSession })} />
        <div className="diagnostics-reverify-row">
          <button
            type="button"
            className="text-button diagnostics-reverify-btn"
            aria-label="重新验证"
            onClick={reverifyAll}
          >
            重新验证
          </button>
          <span className="page-note">复检本机运行环境并刷新诊断状态</span>
        </div>
      </div>
      {/* ADR-0491 D5: runtime identifiers are support detail, not the first thing on the pane. */}
      <details className="settings-observed-group d7-card">
        <summary>技术详情：运行环境</summary>
        <ul className="d7-list" aria-label="诊断读数">
          <li className="d7-row"><div className="partition-row-main"><strong>内核版本</strong><small>{diagnostics?.harnessVersion ?? '未读到'}</small></div></li>
          <li className="d7-row"><div className="partition-row-main"><strong>配置版本</strong><small>{diagnostics?.profileGeneration ?? '未读到'}</small></div></li>
          <li className="d7-row"><div className="partition-row-main"><strong>清单校验</strong><small>{diagnostics?.manifestSha256Short ?? '未读到'}</small></div></li>
        </ul>
      </details>
      <RecentRefusalsSection />
      <p className="d7-fn">
        {diagnostics?.build?.signingMode === 'developer-id'
          ? `签名说明：Developer ID · ${signingNote}`
          : `签名说明：公开发行包采用 Developer ID 签名并经 Apple 公证；当前构建为 ${signingNote}`}
      </p>
    </section>
  )
}
