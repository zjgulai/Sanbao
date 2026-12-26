/**
 * Stitch 2.7 (`app_01b`): Startup security & data-root ownership gate modal.
 *
 * Presents user-language explanations without leaking raw machine reason codes into main copy;
 * technical identifiers stay strictly inside the collapsed `[data-tech-detail="true"]` disclosure
 * and `data-gate-code` attribute.
 */
import type { ReactNode } from 'react'
import { StatusDot } from './atelier-primitives.js'
import { Modal } from './dialog.js'

export type StartupSecurityGateCode =
  | 'root-owner-invalid'
  | 'root-mixed-state'
  | 'owner-seal-unavailable'
  | 'root-recovery-required'
  | 'non-empty-unbound-dir'
  | 'keychain_unseal_failed'

export interface StartupSecurityGateState {
  readonly code: StartupSecurityGateCode
  readonly rootPath?: string | null
  readonly onConfirmBind?: () => void
  readonly onPickEmptyDir?: () => void
  readonly onSwitchDataDir?: () => void
  readonly onRevealDataRoot?: () => void
  readonly onExit?: () => void
}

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
  'non-empty-unbound-dir': {
    title: '检测到未绑定归属的非空目录',
    summary: '该目录已包含历史文件且尚未建立归属封印。为保护既有资料，Sage 不会自动认领或写入；请手动确认归属、另选空目录，或取消退出。',
  },
  keychain_unseal_failed: {
    title: '系统钥匙串解封失败 · 已拒绝挂载',
    summary: '系统钥匙串无法解封此数据目录的保护凭证，已启用只读硬件边界保护且不支持跳过验证。请恢复系统钥匙串或改用新的空数据目录。',
  },
}

export interface StartupSecurityGateModalProps {
  readonly code: StartupSecurityGateCode
  readonly rootPath?: string | null
  readonly busy?: boolean
  readonly onConfirmBind?: () => void
  readonly onPickEmptyDir?: () => void
  readonly onSwitchDataDir?: () => void
  readonly onRevealDataRoot?: () => void
  readonly onExit: () => void
}

export function StartupSecurityGateModal({
  code,
  rootPath = null,
  busy = false,
  onConfirmBind,
  onPickEmptyDir,
  onSwitchDataDir,
  onRevealDataRoot,
  onExit,
}: StartupSecurityGateModalProps): ReactNode {
  const copy = GATE_COPY[code]
  const pickDir = onPickEmptyDir ?? onSwitchDataDir
  const isBindChoice = code === 'non-empty-unbound-dir'
  return (
    <Modal
      labelledBy="startup-gate-title"
      className="knowledge-dialog startup-gate-dialog"
      backdropClassName="settings-modal-backdrop"
      closeOnBackdrop={false}
      closeOnEsc={false}
      onClose={onExit}
    >
      <div className="startup-gate-body" data-gate-code={code} data-startup-gate="01b">
        <header className="knowledge-dialog-header startup-gate-header">
          <span className="startup-gate-badge" data-tone={isBindChoice ? 'warning' : 'danger'}>
            <StatusDot tone={isBindChoice ? 'warning' : 'danger'} label={isBindChoice ? '首次绑定确认 · 三选一' : '硬拒绝 · 已阻止静默接管'} />
          </span>
          <strong id="startup-gate-title">{copy.title}</strong>
        </header>
        <p className="page-note">{copy.summary}</p>
        <div className="startup-gate-path-well"><code>{rootPath ?? '未提供'}</code></div>
        <p className="page-note">完整诊断记录已写入本机日志，Sage 未改动该目录下的任何既有文件。</p>
        <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary>查看诊断细节</summary>
          <dl className="market-card-facts">
            <div><dt>门控代码</dt><dd><code>{code}</code></dd></div>
            <div><dt>数据目录</dt><dd><code>{rootPath ?? '未提供'}</code></dd></div>
          </dl>
        </details>
        {isBindChoice
          ? <footer className="mcp-form-footer startup-gate-footer">
            <button type="button" className={`text-button${busy ? ' ds1-solid-disabled' : ''}`} aria-label="取消并退出" disabled={busy} aria-disabled={busy || undefined} onClick={onExit}>取消并退出</button>
            <button type="button" className={`text-button${busy || pickDir === undefined ? ' ds1-solid-disabled' : ''}`} aria-label="选择空目录" disabled={busy || pickDir === undefined} aria-disabled={busy || pickDir === undefined || undefined} onClick={() => { pickDir?.() }}>选择空目录</button>
            <button type="button" className={`primary-button${busy || onConfirmBind === undefined ? ' ds1-solid-disabled' : ''}`} aria-label="确认认领此目录" disabled={busy || onConfirmBind === undefined} aria-disabled={busy || onConfirmBind === undefined || undefined} onClick={() => { onConfirmBind?.() }}>确认认领此目录</button>
          </footer>
          : <footer className="mcp-form-footer startup-gate-footer">
            <button type="button" className={`text-button${busy ? ' ds1-solid-disabled' : ''}`} aria-label="退出" disabled={busy} aria-disabled={busy || undefined} onClick={onExit}>退出</button>
            <button
              type="button"
              className={`text-button${busy || onRevealDataRoot === undefined ? ' ds1-solid-disabled' : ''}`}
              aria-label="打开数据目录"
              disabled={busy || onRevealDataRoot === undefined}
              aria-disabled={busy || onRevealDataRoot === undefined || undefined}
              onClick={() => { onRevealDataRoot?.() }}
            >
              打开数据目录
            </button>
            <button
              type="button"
              className={`primary-button${busy || pickDir === undefined ? ' ds1-solid-disabled' : ''}`}
              aria-label={code === 'keychain_unseal_failed' ? '切换空目录' : '切换数据目录'}
              disabled={busy || pickDir === undefined}
              aria-disabled={busy || pickDir === undefined || undefined}
              onClick={() => { pickDir?.() }}
            >
              {code === 'keychain_unseal_failed' ? '切换空目录' : '切换数据目录'}
            </button>
          </footer>}
      </div>
    </Modal>
  )
}
