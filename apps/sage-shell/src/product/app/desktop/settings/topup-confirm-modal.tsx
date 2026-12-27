/**
 * Stitch 2.7 (`app_65`): Quota top-up confirmation modal before launching the Sage billing portal.
 *
 * Reuses the real main-owned `POST /.sage/cloud-commerce { action: 'open-website' }` seam rather
 * than assembling external URLs inside the renderer.
 */
import { useState, type ReactNode } from 'react'
import type { BillingAccountEntry } from '../../../../domain/billing-account-state.js'
import {
  formatDesktopCreditDisplay,
  openDesktopCloudWebsite,
  type DesktopCloudBillingSnapshot,
  type DesktopUsage,
} from '../client/client.js'
import { Modal } from '../ui/dialog.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'

export function TopupConfirmModal({
  usage,
  cloudBilling,
  activeAccount,
  onClose,
}: {
  readonly usage?: DesktopUsage | undefined
  readonly cloudBilling?: DesktopCloudBillingSnapshot | null
  readonly activeAccount?: BillingAccountEntry | null
  readonly onClose: () => void
}): ReactNode {
  const [opening, setOpening] = useState(false)
  const [notice, setNotice] = useState<{ readonly text: string; readonly reason?: string } | null>(null)

  const openWebsite = async (): Promise<void> => {
    if (opening) return
    setOpening(true)
    setNotice(null)
    try {
      const outcome = await openDesktopCloudWebsite('billing-credits')
      if (outcome.ok) {
        setNotice({ text: '已请求打开官网加购页面，请在浏览器完成操作。' })
        return
      }
      setNotice({ text: explainRefusal('官网加购页未能打开', outcome.code), reason: outcome.code })
    } finally {
      setOpening(false)
    }
  }

  return (
    <Modal
      label="加购与充值确认"
      onClose={onClose}
      className="knowledge-dialog topup-confirm-modal"
      backdropClassName="settings-modal-backdrop"
      closeOnEsc={!opening}
    >
      <header className="knowledge-dialog-header">
        <strong>加购与充值确认</strong>
        <button type="button" className="icon-button" aria-label="关闭加购确认" title="关闭加购确认" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="topup-summary-well">
        {cloudBilling !== undefined && cloudBilling !== null
          ? <dl className="market-card-facts ds1-num">
            <div><dt>当前计费主体</dt><dd>{activeAccount?.displayName ?? (cloudBilling.displayName || '当前云端账户')}</dd></div>
            <div><dt>可用 credits</dt><dd>{formatDesktopCreditDisplay(cloudBilling.credits.available)}</dd></div>
            <div><dt>本期已消耗 / 预留</dt><dd>{`${formatDesktopCreditDisplay(cloudBilling.credits.consumed)} / ${formatDesktopCreditDisplay(cloudBilling.credits.reserved)}`}</dd></div>
          </dl>
          : usage !== undefined && usage.state === 'read'
            ? <dl className="market-card-facts ds1-num">
              <div><dt>当前套餐剩余</dt><dd>{`${String(usage.plan.remaining)} / ${String(usage.plan.total)}`}</dd></div>
              <div><dt>资源包剩余</dt><dd>{`${String(usage.resources.remaining)} / ${String(usage.resources.total)}`}</dd></div>
            </dl>
            : activeAccount !== undefined && activeAccount !== null
              ? <dl className="market-card-facts ds1-num">
                <div><dt>当前计费主体</dt><dd>{`${activeAccount.displayName} · ${activeAccount.planLabel}`}</dd></div>
                <div><dt>当前可用 credits</dt><dd>{formatDesktopCreditDisplay(activeAccount.availableCredits)}</dd></div>
              </dl>
              : <p className="page-note">当前未读到云端套餐余额，充值与扣费以 Sage 官网账户为准。</p>}
        <p className="page-note">将打开本机默认浏览器前往 Sage 官网账户完成额度加购；实际扣费与结算以云端账户为准。</p>
      </div>
      {notice !== null
        ? <p className="page-note" role="status" {...(notice.reason === undefined ? {} : { 'data-reason': notice.reason })}>{notice.text}</p>
        : null}
      <footer className="mcp-form-footer">
        <button type="button" className="text-button" aria-label="取消加购" onClick={onClose}>取消</button>
        <button
          type="button"
          className="primary-button"
          aria-label="前往官网加购"
          disabled={opening}
          onClick={() => { void openWebsite() }}
        >
          {opening ? '正在打开…' : '前往官网加购 ↗'}
        </button>
      </footer>
    </Modal>
  )
}
