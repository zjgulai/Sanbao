/**
 * Stitch 2.7 (`app_01b`): Startup security & data-root ownership gate modal.
 *
 * Presents user-language explanations without leaking raw machine reason codes into main copy;
 * technical identifiers stay strictly inside the collapsed `[data-tech-detail="true"]` disclosure
 * and `data-gate-code` attribute. Offers three explicit recovery paths: switch data directory,
 * reveal data directory, or exit.
 */
import type { ReactNode } from 'react'
import { Modal } from './dialog.js'

export type StartupSecurityGateCode =
  | 'root-owner-invalid'
  | 'root-mixed-state'
  | 'owner-seal-unavailable'
  | 'root-recovery-required'

const GATE_COPY: Readonly<Record<StartupSecurityGateCode, { readonly title: string; readonly summary: string }>> = {
  'root-owner-invalid': {
    title: '无法验证此数据目录归属',
    summary: '系统钥匙串未能解封该目录的本地归属凭证。为避免未授权访问历史会话与本地知识库，Sage 已中止自动加载并保持原目录只读封存。',
  },
  'root-mixed-state': {
    title: '数据目录存在正式模式与试用模式混合状态',
    summary: '当前目录同时包含正式模式与试用模式标记。为保护数据边界，Sage 拒绝在此目录启动且未改动任何既有文件。',
  },
  'owner-seal-unavailable': {
    title: '系统安全存储不可用',
    summary: '当前无法使用系统钥匙串密封或校验数据目录归属。请确认本机登录钥匙串已解锁后重试，或切换至独立空数据目录。',
  },
  'root-recovery-required': {
    title: '数据目录需要受控恢复',
    summary: '当前数据目录处于待受控恢复状态，Sage 未自动改写或认领既有文件。可切换独立空目录继续，或打开数据目录核对。',
  },
}

export interface StartupSecurityGateModalProps {
  readonly code: StartupSecurityGateCode
  readonly rootPath?: string | null
  readonly busy?: boolean
  readonly onSwitchDataDir?: () => void
  readonly onRevealDataRoot?: () => void
  readonly onExit: () => void
}

export function StartupSecurityGateModal({
  code,
  rootPath = null,
  busy = false,
  onSwitchDataDir,
  onRevealDataRoot,
  onExit,
}: StartupSecurityGateModalProps): ReactNode {
  const copy = GATE_COPY[code]
  return (
    <Modal
      labelledBy="startup-gate-title"
      className="knowledge-dialog"
      backdropClassName="settings-modal-backdrop"
      closeOnBackdrop={false}
      closeOnEsc={false}
      onClose={onExit}
    >
      <div data-gate-code={code}>
        <header className="knowledge-dialog-header">
          <strong id="startup-gate-title">{copy.title}</strong>
        </header>
        <p className="page-note">{copy.summary}</p>
        <p className="page-note">完整诊断记录已写入本机日志，Sage 未改动该目录下的任何既有文件。</p>
        <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary>查看诊断细节</summary>
          <dl className="market-card-facts">
            <div><dt>门控代码</dt><dd><code>{code}</code></dd></div>
            <div><dt>数据目录</dt><dd><code>{rootPath ?? '未提供'}</code></dd></div>
          </dl>
        </details>
        <footer className="mcp-form-footer">
          <button type="button" className="text-button" aria-label="退出" disabled={busy} onClick={onExit}>退出</button>
          <button
            type="button"
            className="text-button"
            aria-label="打开数据目录"
            disabled={busy || onRevealDataRoot === undefined}
            onClick={() => { onRevealDataRoot?.() }}
          >
            打开数据目录
          </button>
          <button
            type="button"
            className="primary-button"
            aria-label="切换数据目录"
            disabled={busy || onSwitchDataDir === undefined}
            onClick={() => { onSwitchDataDir?.() }}
          >
            切换数据目录
          </button>
        </footer>
      </div>
    </Modal>
  )
}
