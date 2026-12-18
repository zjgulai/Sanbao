/**
 * Sandboxed `BusinessCanvasFrame` & Storefront Pre-Publish Verdict Pane (`SAGE-W3-04`, `ADR-0668`).
 *
 * Renders an isolated zero-network `<iframe sandbox="allow-scripts" srcDoc={...} />`,
 * the dual-gate continuity & P0 compliance checklist with highlighted offending segments,
 * and a physically locked solid disabled draft-publish button (`var(--sage-raised)` + `var(--sage-faint)`).
 */
import type { ReactNode } from 'react'

export const BUSINESS_CANVAS_INLINE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:"

export interface BusinessCanvasViolationView {
  readonly gateId: string
  readonly gateGroup: 'ad_hook_continuity' | 'p0_compliance'
  readonly categoryZh: string
  readonly field: string
  readonly offendingSegment: string
  readonly guidanceZh: string
}

export interface BusinessCanvasGateVerdictView {
  readonly status: 'PASS' | 'BLOCKED_VETO'
  readonly publishLocked: boolean
  readonly continuityPassed: boolean
  readonly compliancePassed: boolean
  readonly violations: readonly BusinessCanvasViolationView[]
}

export function enforceBusinessCanvasZeroNetworkSrcDoc(rawHtml: string): string {
  const withoutExternal = rawHtml.replace(/\b(?:https?|wss?|ftp):\/\/\S+/giu, '[blocked-external-url]')
  if (withoutExternal.includes('http-equiv="Content-Security-Policy"')) {
    return withoutExternal
  }
  const metaTag = `<meta http-equiv="Content-Security-Policy" content="${BUSINESS_CANVAS_INLINE_CSP}">`
  if (withoutExternal.includes('<head>')) {
    return withoutExternal.replace('<head>', `<head>${metaTag}`)
  }
  return `<!doctype html><html><head><meta charset="utf-8">${metaTag}</head><body>${withoutExternal}</body></html>`
}

export function BusinessCanvasFrame({
  srcDoc,
  titleLabel = '落地页草稿零网络沙箱预览',
  heightPx = 420,
}: {
  readonly srcDoc: string
  readonly titleLabel?: string
  readonly heightPx?: number
}): ReactNode {
  const hardenedSrcDoc = enforceBusinessCanvasZeroNetworkSrcDoc(srcDoc)
  return (
    <div className="sage-business-canvas-frame-wrap">
      <iframe
        className="sage-business-canvas-iframe"
        title={titleLabel}
        sandbox="allow-scripts"
        srcDoc={hardenedSrcDoc}
        style={{ height: `${String(heightPx)}px` }}
      />
    </div>
  )
}

export function BusinessCanvasStorefrontPane({
  skuLabel,
  marketLabel,
  priceSummary,
  buildSha256,
  srcDoc,
  gateVerdict,
  busy = false,
  previewUrl,
  onPublishDraft,
}: {
  readonly skuLabel: string
  readonly marketLabel: string
  readonly priceSummary: string
  readonly buildSha256: string
  readonly srcDoc: string
  readonly gateVerdict: BusinessCanvasGateVerdictView
  readonly busy?: boolean
  readonly previewUrl?: string | null
  readonly onPublishDraft: () => void
}): ReactNode {
  const publishLocked = gateVerdict.publishLocked || gateVerdict.status !== 'PASS' || busy

  return (
    <section
      className="sage-business-canvas-storefront-pane"
      aria-label="落地页草稿画布与预发布校验"
      data-gate-status={gateVerdict.status}
      data-publish-locked={String(publishLocked)}
    >
      <header className="sage-storefront-head">
        <div className="sage-storefront-title-group">
          <strong className="sage-storefront-title">高转化专题页草稿工作台</strong>
          <span className="sage-storefront-chip">{skuLabel} · {marketLabel} · {priceSummary}</span>
        </div>

        <span className="sage-storefront-verdict" data-verdict-badge={gateVerdict.status}>
          {gateVerdict.status === 'PASS' ? '双门禁校验通过' : `存在 ${String(gateVerdict.violations.length)} 项阻断问题`}
        </span>
      </header>

      <BusinessCanvasFrame srcDoc={srcDoc} />

      <section className="sage-storefront-checklist" aria-label="预发布双门禁核验清单">
        <div className="sage-storefront-checks">
          <span
            className="sage-storefront-check"
            data-check="continuity"
            data-passed={String(gateVerdict.continuityPassed)}
          >
            广告承诺与首屏价格连续性：{gateVerdict.continuityPassed ? '已通过' : '未通过'}
          </span>
          <span
            className="sage-storefront-check"
            data-check="compliance"
            data-passed={String(gateVerdict.compliancePassed)}
          >
            目标站点合规红线核查：{gateVerdict.compliancePassed ? '已通过' : '命中否决项'}
          </span>
        </div>

        {gateVerdict.violations.length > 0 ? (
          <ul className="sage-storefront-violations" aria-label="预发布阻断问题列表">
            {gateVerdict.violations.map((v, idx) => (
              <li key={`${v.gateId}-${String(idx)}`} className="sage-storefront-violation" data-gate-id={v.gateId}>
                <div className="sage-storefront-violation-head">
                  <strong className="sage-storefront-violation-title">{v.categoryZh}</strong>
                  <mark className="sage-storefront-violation-mark">命中片段：{v.offendingSegment}</mark>
                </div>
                <span className="sage-storefront-violation-guidance">{v.guidanceZh}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <footer className="sage-storefront-footer">
        <div className="sage-storefront-actions">
          <button
            type="button"
            className="sage-storefront-publish-btn"
            data-action="publish-storefront-draft"
            aria-label={publishLocked ? '发布按钮已因合规或连续性阻断锁定' : '推送至店铺未发布草稿主题'}
            disabled={publishLocked}
            title={publishLocked ? '存在门禁阻断项或正在推送，已锁定草稿发布' : undefined}
            onClick={() => {
              if (!publishLocked) onPublishDraft()
            }}
          >
            {busy ? '正在推送草稿…' : publishLocked ? '存在阻断项 · 已锁定草稿发布' : '推送至草稿预览主题'}
          </button>

          {previewUrl !== undefined && previewUrl !== null && previewUrl !== '' ? (
            <span className="sage-storefront-preview-note">已生成草稿预览地址</span>
          ) : null}
        </div>

        <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary className="sage-storefront-detail-summary">产物校验指纹</summary>
          <code className="sage-storefront-sha">{buildSha256}</code>
        </details>
      </footer>
    </section>
  )
}
