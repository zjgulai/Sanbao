/**
 * Sandboxed `BusinessCanvasFrame` & Storefront Pre-Publish Verdict Pane (`SAGE-W3-04`, `ADR-0668`).
 *
 * Renders an isolated zero-network `<iframe sandbox="allow-scripts" srcDoc={...} />`,
 * the dual-gate continuity & P0 compliance checklist with highlighted offending segments,
 * and a physically locked solid disabled draft-publish button (`var(--sage-raised)` + `var(--sage-faint)`).
 */
import type { CSSProperties, ReactNode } from 'react'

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

const TABULAR: CSSProperties = { fontVariantNumeric: 'tabular-nums' }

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
    <div
      className="sage-business-canvas-frame-wrap"
      style={{
        border: '1px solid var(--sage-border)',
        borderRadius: '14px',
        overflow: 'hidden',
        background: 'var(--sage-surface)',
      }}
    >
      <iframe
        className="sage-business-canvas-iframe"
        title={titleLabel}
        sandbox="allow-scripts"
        srcDoc={hardenedSrcDoc}
        style={{
          width: '100%',
          height: `${String(heightPx)}px`,
          border: 'none',
          display: 'block',
          background: 'var(--sage-canvas)',
        }}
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

  const publishBtnStyle: CSSProperties = publishLocked
    ? {
      background: 'var(--sage-raised)',
      color: 'var(--sage-faint)',
      border: '1px solid var(--sage-border)',
      borderRadius: '10px',
      padding: '8px 16px',
      fontSize: 'var(--sage-fs-body-sm)',
      cursor: 'not-allowed',
    }
    : {
      background: 'var(--sage-action)',
      color: 'var(--sage-action-text)',
      border: '1px solid var(--sage-action)',
      borderRadius: '10px',
      padding: '8px 16px',
      fontSize: 'var(--sage-fs-body-sm)',
      cursor: 'pointer',
    }

  return (
    <section
      className="sage-business-canvas-storefront-pane"
      aria-label="落地页草稿画布与预发布校验"
      data-gate-status={gateVerdict.status}
      data-publish-locked={String(publishLocked)}
      style={{
        background: 'var(--sage-surface)',
        border: '1px solid var(--sage-border)',
        borderRadius: '14px',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 'var(--sage-fs-section)', color: 'var(--sage-ink)' }}>
            高转化专题页草稿工作台
          </strong>
          <span
            style={{
              background: 'var(--sage-raised)',
              color: 'var(--sage-ink)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: 'var(--sage-fs-sm)',
              ...TABULAR,
            }}
          >
            {skuLabel} · {marketLabel} · {priceSummary}
          </span>
        </div>

        <span
          data-verdict-badge={gateVerdict.status}
          style={{
            borderRadius: '999px',
            padding: '4px 10px',
            fontSize: 'var(--sage-fs-sm)',
            background: gateVerdict.status === 'PASS' ? 'var(--sage-success-soft)' : 'var(--sage-danger-soft)',
            color: gateVerdict.status === 'PASS' ? 'var(--sage-success)' : 'var(--sage-danger)',
            ...TABULAR,
          }}
        >
          {gateVerdict.status === 'PASS' ? '双门禁校验通过' : `存在 ${String(gateVerdict.violations.length)} 项阻断问题`}
        </span>
      </header>

      <BusinessCanvasFrame srcDoc={srcDoc} />

      <section
        aria-label="预发布双门禁核验清单"
        style={{
          background: 'var(--sage-raised)',
          borderRadius: '10px',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: 'var(--sage-fs-body-sm)' }}>
          <span data-check="continuity" style={{ color: gateVerdict.continuityPassed ? 'var(--sage-success)' : 'var(--sage-danger)' }}>
            广告承诺与首屏价格连续性：{gateVerdict.continuityPassed ? '已通过' : '未通过'}
          </span>
          <span data-check="compliance" style={{ color: gateVerdict.compliancePassed ? 'var(--sage-success)' : 'var(--sage-danger)' }}>
            目标站点合规红线核查：{gateVerdict.compliancePassed ? '已通过' : '命中否决项'}
          </span>
        </div>

        {gateVerdict.violations.length > 0 ? (
          <ul
            aria-label="预发布阻断问题列表"
            style={{ listStyle: 'none', margin: '4px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}
          >
            {gateVerdict.violations.map((v, idx) => (
              <li
                key={`${v.gateId}-${String(idx)}`}
                data-gate-id={v.gateId}
                style={{
                  background: 'var(--sage-surface)',
                  borderRadius: '10px',
                  padding: '8px 10px',
                  fontSize: 'var(--sage-fs-body-sm)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ color: 'var(--sage-danger)' }}>{v.categoryZh}</strong>
                  <mark
                    style={{
                      background: 'var(--sage-danger-soft)',
                      color: 'var(--sage-danger)',
                      borderRadius: '6px',
                      padding: '2px 6px',
                      fontSize: 'var(--sage-fs-sm)',
                    }}
                  >
                    命中片段：{v.offendingSegment}
                  </mark>
                </div>
                <span style={{ color: 'var(--sage-muted)', fontSize: 'var(--sage-fs-sm)' }}>{v.guidanceZh}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <footer style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            data-action="publish-storefront-draft"
            aria-label={publishLocked ? '发布按钮已因合规或连续性阻断锁定' : '推送至店铺未发布草稿主题'}
            disabled={publishLocked}
            onClick={() => {
              if (!publishLocked) onPublishDraft()
            }}
            style={publishBtnStyle}
          >
            {busy ? '正在推送草稿…' : publishLocked ? '存在阻断项 · 已锁定草稿发布' : '推送至草稿预览主题'}
          </button>

          {previewUrl !== undefined && previewUrl !== null && previewUrl !== '' ? (
            <span style={{ fontSize: 'var(--sage-fs-sm)', color: 'var(--sage-success)' }}>
              已生成草稿预览地址
            </span>
          ) : null}
        </div>

        <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary style={{ fontSize: 'var(--sage-fs-sm)', color: 'var(--sage-muted)', cursor: 'pointer' }}>产物校验指纹</summary>
          <code style={{ fontSize: 'var(--sage-fs-sm)', ...TABULAR }}>{buildSha256}</code>
        </details>
      </footer>
    </section>
  )
}
