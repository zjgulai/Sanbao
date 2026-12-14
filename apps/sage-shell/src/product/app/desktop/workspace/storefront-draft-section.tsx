/** T6-5: real workspace storefront draft pane loaded from `/.sage/workspace/storefront`. */
import { useEffect, useState, type ReactNode } from 'react'

import type { StorefrontDraftGateView } from '../../../../appservice/contracts.js'
import {
  BusinessCanvasStorefrontPane,
  type BusinessCanvasGateVerdictView,
} from './business-canvas-storefront-pane.js'
import {
  previewWorkspaceStorefrontDraft,
  publishWorkspaceStorefrontDraft,
} from './storefront-draft-client.js'

interface DraftPreview {
  readonly skuLabel: string
  readonly marketLabel: string
  readonly priceSummary: string
  readonly buildSha256: string
  readonly srcDoc: string
  readonly gate: StorefrontDraftGateView
  readonly publishable: boolean
}

function asPaneGate(gate: StorefrontDraftGateView): BusinessCanvasGateVerdictView {
  return {
    status: gate.status,
    publishLocked: gate.publishLocked,
    continuityPassed: gate.continuityPassed,
    compliancePassed: gate.compliancePassed,
    violations: gate.violations.map((violation) => ({
      gateId: violation.gateId,
      gateGroup: violation.gateGroup,
      categoryZh: violation.categoryZh,
      field: violation.field,
      offendingSegment: violation.offendingSegment,
      guidanceZh: violation.guidanceZh,
    })),
  }
}

export function StorefrontDraftSection({ workspaceId }: { readonly workspaceId: string }): ReactNode {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [preview, setPreview] = useState<DraftPreview | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setPhase('loading')
    setPreview(null)
    setErrorCode(null)
    setNote(null)
    setPreviewUrl(null)
    void previewWorkspaceStorefrontDraft(workspaceId).then((outcome) => {
      if (cancelled) return
      if (outcome.state === 'preview') {
        setPreview({
          skuLabel: outcome.skuLabel,
          marketLabel: outcome.marketLabel,
          priceSummary: outcome.priceSummary,
          buildSha256: outcome.buildSha256,
          srcDoc: outcome.srcDoc,
          gate: outcome.gate,
          publishable: outcome.publishable,
        })
        setPhase('ready')
        return
      }
      setPhase('unavailable')
      setErrorCode(outcome.state === 'refused' || outcome.state === 'unavailable' ? outcome.code : 'storefront-draft-reading-failed')
    })
    return () => { cancelled = true }
  }, [workspaceId])

  const publish = (): void => {
    if (busy || preview === null) return
    setBusy(true)
    setNote(null)
    void publishWorkspaceStorefrontDraft(workspaceId).then((outcome) => {
      setBusy(false)
      if (outcome.state === 'published') {
        setPreviewUrl(outcome.previewUrl)
        setNote(outcome.channel === 'shopify-draft-theme'
          ? '已推送至店铺未发布草稿主题，并写入账本回执。'
          : '已推送至静态草稿预览网关，并写入账本回执。')
        return
      }
      if (outcome.state === 'refused') {
        if (outcome.gate !== undefined) {
          setPreview((prev) => (prev === null ? prev : { ...prev, gate: outcome.gate!, publishable: outcome.gate!.status === 'PASS' }))
        }
        setNote(outcome.messageZh ?? `草稿发布未生效：${outcome.code}`)
        return
      }
      setNote(`草稿发布暂不可用：${outcome.state === 'unavailable' ? outcome.code : 'storefront-publish-unexpected'}`)
    })
  }

  return (
    <section className="workspace-block" aria-label="工作区店铺草稿" data-storefront-draft-workspace={workspaceId}>
      {phase === 'loading' ? <p className="workspace-note" role="status">正在读取工作区店铺草稿…</p> : null}
      {phase === 'unavailable' ? (
        <p className="workspace-note" role="status" data-storefront-draft-state="unavailable" data-reason={errorCode ?? 'storefront-draft-unavailable'}>
          {errorCode === 'storefront-draft-missing'
            ? '当前工作区没有 storefront-draft.json 草稿文件。'
            : `店铺草稿暂不可用：${errorCode ?? 'storefront-draft-unavailable'}`}
        </p>
      ) : null}
      {phase === 'ready' && preview !== null ? (
        <BusinessCanvasStorefrontPane
          skuLabel={preview.skuLabel}
          marketLabel={preview.marketLabel}
          priceSummary={preview.priceSummary}
          buildSha256={preview.buildSha256}
          srcDoc={preview.srcDoc}
          gateVerdict={asPaneGate(preview.gate)}
          busy={busy}
          previewUrl={previewUrl}
          onPublishDraft={publish}
        />
      ) : null}
      {note !== null ? <p className="workspace-note" role="status" data-storefront-draft-note="true">{note}</p> : null}
    </section>
  )
}
