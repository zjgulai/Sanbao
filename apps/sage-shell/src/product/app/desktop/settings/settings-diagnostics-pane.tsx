import type { ReactNode } from 'react'

import type { DesktopReadoutDiagnostics } from '../client/client.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { DiagnosticsExportSection, type DiagnosticsTrajectoryInput } from './diagnostics-export-section.js'
import { RecentRefusalsSection } from './recent-refusals-section.js'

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
  return (
    <section className="settings-pane" aria-label={copy.settings.diagnosticsTitle}>
      <h1>{copy.settings.diagnosticsTitle}</h1>
      <p className="page-note">{copy.settings.diagnosticsSubtitle}</p>
      <section className="settings-observed-group settings-observed-card" aria-label="客户端构建概览">
        <div className="settings-profile-row">
          <span className="settings-row-text">
            <strong>{`Sage ${diagnostics?.appVersion ?? '未读到'}`}</strong>
            <small>{`构建姿态：${summarizeBuildPosture(diagnostics)} · 数据位置：${diagnostics?.dataRoot || '未读到'}`}</small>
          </span>
          {onOpenAbout !== undefined
            ? <button type="button" className="text-button" aria-label="前往检查更新" onClick={onOpenAbout}>检查更新</button>
            : null}
        </div>
      </section>
      <DiagnosticsExportSection {...(activeSession === undefined ? {} : { activeSession })} />
      {/* ADR-0491 D5: runtime identifiers are support detail, not the first thing on the pane. */}
      <details className="settings-observed-group">
        <summary>技术详情：运行环境</summary>
        <ul className="workspace-list" aria-label="诊断读数">
          <li className="matter-row partition-row"><div className="partition-row-main"><strong>内核版本</strong><small>{diagnostics?.harnessVersion ?? '未读到'}</small></div></li>
          <li className="matter-row partition-row"><div className="partition-row-main"><strong>配置版本</strong><small>{diagnostics?.profileGeneration ?? '未读到'}</small></div></li>
          <li className="matter-row partition-row"><div className="partition-row-main"><strong>清单校验</strong><small>{diagnostics?.manifestSha256Short ?? '未读到'}</small></div></li>
        </ul>
      </details>
      <RecentRefusalsSection />
    </section>
  )
}
