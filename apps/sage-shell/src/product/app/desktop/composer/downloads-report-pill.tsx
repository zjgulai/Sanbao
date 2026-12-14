/**
 * SAGE-W4-04: the one-line pill for a report main just saw land in the Downloads folder.
 *
 * This is presentation only. It cannot reach the filesystem, cannot name a machine path, and does
 * not decide whether an import happens — `onImport` asks, and the main side re-checks the file,
 * the matter, and the buyer-privacy scrub before a byte moves. The pill stays silent while there
 * is nothing to offer, and a dismissal is the caller's fact to remember, not this component's.
 *
 * Copy is deliberately one line: the kind of report, how fresh it is, and one action. The file's
 * own name is only a hover affordance, because a seller recognises 「广告投放数据」 long before
 * they recognise a downloaded filename.
 */
import type { ReactElement } from 'react'

import { Icon } from '../ui/icons.js'

export interface DownloadsReportSnifferPillProps {
  readonly candidates: readonly { readonly fileName: string; readonly kind: string; readonly ageMs: number }[]
  readonly visible: boolean
  readonly importingName: string | null
  readonly lastImportMessage: string | null
  readonly onImport: (fileName: string, kind: string) => void
  readonly onDismiss: () => void
}

const KIND_LABEL: Readonly<Record<string, string>> = {
  meta_ads_csv: '广告投放数据',
  amazon_search_term: '搜索词报告',
  shopify_orders_csv: '店铺订单表',
  amazon_business_report: '店铺业务报告',
}

function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? '下载到的报表'
}

function ageLabel(ageMs: number): string {
  if (!Number.isFinite(ageMs) || ageMs < 60_000) return '刚刚'
  const minutes = Math.max(1, Math.floor(ageMs / 60_000))
  return `${String(minutes)} 分钟前`
}

export function DownloadsReportSnifferPill(props: DownloadsReportSnifferPillProps): ReactElement | null {
  const newest = props.candidates[0]
  if (!props.visible || props.candidates.length === 0 || newest === undefined) return null
  const busy = props.importingName !== null
  const more = props.candidates.length > 1 ? ` 等 ${String(props.candidates.length)} 份` : ''
  return <div className="downloads-report-pill" role="status" data-busy={busy ? 'true' : 'false'}>
    <Icon name="download" size={14} />
    <span className="downloads-report-pill-label">{`刚下载了${kindLabel(newest.kind)}${more}`}</span>
    <span className="downloads-report-pill-age" title={newest.fileName}>{ageLabel(newest.ageMs)}</span>
    <button type="button" className="downloads-report-pill-import" disabled={busy}
      aria-label={`导入${kindLabel(newest.kind)}`}
      onClick={() => { props.onImport(newest.fileName, newest.kind) }}>{busy ? '导入中…' : '导入'}</button>
    {props.lastImportMessage === null
      ? null
      : <span className="downloads-report-pill-note">{props.lastImportMessage}</span>}
    <button type="button" className="downloads-report-pill-dismiss" aria-label="不再提示这一份" disabled={busy}
      onClick={() => { props.onDismiss() }}><Icon name="close" size={12} /></button>
  </div>
}
