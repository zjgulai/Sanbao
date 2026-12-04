/**
 * PM09 (ADR-0533): One-Time `previewId` Installation Confirmation Dialog.
 * Displays Main-verified exact package@version, bundle patch path, 0.2.2-rc.5 compatibility,
 * single-owner exclusivity warning, and permissions before burning the single-use token.
 */
import type { ReactNode } from 'react'

import type { MarketV2Preview } from './market-v2-client.js'
import { SAGE_DSH_PEER_VERSION } from '../../../../base/dsh-peer-version.js'

export function MarketInstallConfirmDialog({
  preview,
  busy,
  onConfirm,
  onCancel,
}: {
  readonly preview: MarketV2Preview
  readonly busy: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}): ReactNode {
  return <section className="usage-card" role="dialog" aria-modal="true" aria-label="确认安装扩展">
    <h2>{`确认安装 ${preview.displayName}`}</h2>
    <dl className="market-card-facts">
      <div><dt>类型</dt><dd>{preview.kind === 'plugin' ? '插件' : '技能'}</dd></div>
      <div><dt>精确目标</dt><dd>{`${preview.packageName}@${preview.resolvedVersion}`}</dd></div>
      {preview.bundlePatchPath !== null ? <div><dt>挂载补丁</dt><dd>{preview.bundlePatchPath}</dd></div> : null}
      <div><dt>基座兼容</dt><dd>{preview.peerStatus === 'ok' ? `兼容 ${SAGE_DSH_PEER_VERSION}` : '未声明引擎范围（待运行核验）'}</dd></div>
      <div><dt>权限说明</dt><dd>{preview.permissions}</dd></div>
      <div><dt>生效方式</dt><dd>{preview.kind === 'plugin' ? '构建新世代并在重启应用后激活' : '写入运行时技能根后即时生效'}</dd></div>
    </dl>
    {preview.exclusiveOwnerWarning !== null
      ? <p className="page-note" role="alert">{preview.exclusiveOwnerWarning}</p>
      : null}
    <div className="page-tools">
      <button type="button" className="primary-button" aria-label="确认安装" disabled={busy} onClick={onConfirm}>
        {busy ? '提交中…' : '确认安装'}
      </button>
      <button type="button" className="text-button" aria-label="取消安装" disabled={busy} onClick={onCancel}>
        取消
      </button>
    </div>
  </section>
}
