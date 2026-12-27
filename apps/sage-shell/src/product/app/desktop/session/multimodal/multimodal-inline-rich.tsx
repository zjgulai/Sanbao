import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { StatusDot, ThinkingDot } from '../../ui/atelier-primitives.js'
import { Icon } from '../../ui/icons.js'
import { PortalFloatingLayer } from '../../ui/portal-layer.js'
import { dispatchMultimodalStage } from './multimodal-table.js'

export interface InlineCitationMeta { readonly index: number; readonly title: string; readonly excerpt: string; readonly verified?: boolean | undefined; readonly url?: string | undefined }

export function InlineCitationFootnote({ citation, onOpenExternal }: { readonly citation: InlineCitationMeta; readonly onOpenExternal?: ((url: string) => void) | undefined }): ReactNode {
  const [hov, setHov] = useState(false), [pin, setPin] = useState(false), [foc, setFoc] = useState(false)
  const open = hov || pin || foc, id = useId(), ref = useRef<HTMLSpanElement>(null), triggerRef = useRef<HTMLButtonElement>(null), popRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return undefined
    const close = () => { setHov(false); setPin(false); setFoc(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close() } }
    const onOut = (e: Event) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target) && !popRef.current?.contains(e.target)) close()
    }
    document.addEventListener('keydown', onKey); document.addEventListener('pointerdown', onOut)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onOut) }
  }, [open])
  return (
    <span ref={ref} className="mm-footnote-wrap" onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}>
      <button ref={triggerRef} type="button" className="mm-footnote-sup" aria-label={`引用来源 ${citation.index}：${citation.title}`} title={`查看引用来源 ${citation.index}：${citation.title}`} aria-expanded={open} aria-describedby={open ? id : undefined} onFocus={() => setFoc(true)} onBlur={() => setFoc(false)} onClick={() => setPin((v) => !v)}>{citation.index}</button>
      <PortalFloatingLayer anchorRef={triggerRef} floatingRef={popRef} open={open} id={id} role="tooltip" className="mm-footnote-popover" preferredVertical="above" preferredHorizontal="start" onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}>
        <StatusDot tone={citation.verified === false ? 'warning' : 'success'} label={citation.verified === false ? '待核验' : '已核验'} />
        <strong>{citation.title}</strong><span>{citation.excerpt}</span>
        {citation.url && onOpenExternal && <button type="button" className="md-link md-link-button" onClick={() => onOpenExternal(citation.url!)}>查看原文</button>}
      </PortalFloatingLayer>
    </span>
  )
}

export interface ToolCallPillProps { readonly label: string; readonly status?: 'running' | 'done' | 'error' | undefined; readonly durationLabel?: string | undefined; readonly detail?: string | undefined }

export function ToolCallPill({ label, status = 'done', durationLabel, detail }: ToolCallPillProps): ReactNode {
  const [exp, setExp] = useState(false), has = !!detail
  return (
    <span className="mm-tool-wrap" data-tool-status={status}>
      <button type="button" className="mm-tool-pill" aria-expanded={has ? exp : undefined} onClick={has ? () => setExp((v) => !v) : undefined}>
        {status === 'running' ? <ThinkingDot /> : status === 'error' ? <StatusDot tone="danger" /> : <span className="mm-tool-check" aria-hidden="true">✓</span>}
        <span className="mm-tool-label">{label}</span>
        {durationLabel && <span className="assistant-time-meta">{durationLabel}{has ? (exp ? ' ▾' : ' ▸') : ''}</span>}
        {!durationLabel && has && <span aria-hidden="true">{exp ? '▾' : '▸'}</span>}
      </button>
      {has && exp && <div className="mm-tool-detail">{detail}</div>}
    </span>
  )
}

export interface DeliverableFileCapsuleProps { readonly name: string; readonly sizeLabel: string; readonly kindLabel?: string | undefined; readonly previewSummary?: string | undefined; readonly previewBody?: ReactNode; readonly onPreview?: (() => void) | undefined }

export function DeliverableFileCapsule({ name, sizeLabel, kindLabel, previewSummary, previewBody, onPreview }: DeliverableFileCapsuleProps): ReactNode {
  const preview = () => onPreview ? onPreview() : dispatchMultimodalStage(name, previewBody ?? <div className="mm-code-s3"><div className="mm-code-body"><pre><code>{previewSummary ?? `${name}（${sizeLabel}）已就绪，可在本地预览与核对内容。`}</code></pre></div></div>, kindLabel ? `${kindLabel} · ${sizeLabel}` : sizeLabel)
  return (
    <div className="mm-file-capsule">
      <Icon name="file" size={14} /><span className="artifact-trigger-title">{name}</span>
      {kindLabel && <span className="assistant-role-meta">{kindLabel}</span>}
      <span className="assistant-time-meta">{sizeLabel}</span>
      <button type="button" className="artifact-trigger-cta" onClick={preview}>预览</button>
    </div>
  )
}
