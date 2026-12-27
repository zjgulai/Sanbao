import { useState, type ReactNode } from 'react'
import { StatusDot } from '../../ui/atelier-primitives.js'
import { useCopyFeedback } from './multimodal-code-block.js'
import { dispatchMultimodalStage } from './multimodal-table.js'

export interface ClarificationField { readonly key: string; readonly label: string; readonly options: ReadonlyArray<string>; readonly defaultValue?: string | undefined }
export interface ClarificationCardData { readonly title: string; readonly prompt?: string | undefined; readonly fields: ReadonlyArray<ClarificationField>; readonly submitLabel?: string | undefined }

export function ProactiveClarificationCard({ data, onSubmit }: { readonly data: ClarificationCardData; readonly onSubmit?: ((values: Readonly<Record<string, string>>) => void) | undefined }): ReactNode {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(data.fields.map((f) => [f.key, f.defaultValue ?? f.options[0] ?? ''])))
  const [done, setDone] = useState(false)
  return (
    <div className="mm-clarify-card" data-submitted={done ? 'true' : undefined}>
      <div className="artifact-trigger-main"><strong className="artifact-trigger-title">{data.title}</strong>{data.prompt && <span className="artifact-trigger-summary">{data.prompt}</span>}</div>
      {done ? <div className="mm-chart-head"><StatusDot tone="success" label={`已确认：${data.fields.map((f) => vals[f.key] ?? '—').join(' · ')}`} /><button type="button" className="text-button" onClick={() => setDone(false)}>修改</button></div> : <>
        {data.fields.map((f) => <div key={f.key} className="mm-clarify-field">
          <span className="assistant-role-meta">{f.label}</span>
          <div className="mm-clarify-chips" role="radiogroup" aria-label={f.label}>{f.options.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={vals[f.key] === o} className={`artifact-trigger-cta mm-clarify-chip${vals[f.key] === o ? ' is-selected' : ''}`} onClick={() => setVals((p) => ({ ...p, [f.key]: o }))}>{o}</button>
          ))}</div>
        </div>)}
        <div className="mm-chart-head"><button type="button" className="plan-approve-primary" onClick={() => { setDone(true); onSubmit?.(vals) }}>{data.submitLabel ?? '确认并提交'}</button></div>
      </>}
    </div>
  )
}

export interface EditableDraftData { readonly title: string; readonly channelLabel?: string | undefined; readonly initialText: string; readonly rows?: number | undefined }

export function EditableDeliverableDraftCard({ data, inStage = false, controlledText, onTextChange }: { readonly data: EditableDraftData; readonly inStage?: boolean | undefined; readonly controlledText?: string | undefined; readonly onTextChange?: ((text: string) => void) | undefined }): ReactNode {
  const [local, setLocal] = useState(data.initialText)
  const text = controlledText ?? local
  const { state, copy } = useCopyFeedback(1800)
  const onChange = (next: string) => { setLocal(next); onTextChange?.(next) }
  return (
    <div className="mm-draft-card">
      <div className="mm-chart-head">
        <div className="artifact-trigger-main"><strong className="artifact-trigger-title">{data.title}</strong>{data.channelLabel && <span className="artifact-trigger-summary">{data.channelLabel}</span>}</div>
        <span className="assistant-time-meta">{text.length} 字</span>
      </div>
      <textarea className="mm-draft-textarea" rows={data.rows ?? (inStage ? 12 : 6)} value={text} aria-label={data.title} onChange={(e) => onChange(e.target.value)} />
      <div className="mm-chart-head">
        <button type="button" className="artifact-trigger-cta" data-copy-state={state} onClick={() => copy(text)}>{state === 'copied' ? '✓ 已复制' : state === 'failed' ? '复制失败' : '复制全文'}</button>
        {!inStage && <button type="button" className="artifact-trigger-cta" onClick={() => dispatchMultimodalStage(data.title, <EditableDeliverableDraftCard data={data} inStage controlledText={text} onTextChange={onChange} />, data.channelLabel)}><span>在右侧舞台编辑 ▸</span></button>}
      </div>
    </div>
  )
}

export interface ExpertRelayData { readonly fromSeal: string; readonly fromName: string; readonly toSeal: string; readonly toName: string; readonly fromDomain?: 1 | 2 | 3 | 4 | 5 | 6 | undefined; readonly toDomain?: 1 | 2 | 3 | 4 | 5 | 6 | undefined; readonly note?: string | undefined }

export function ExpertRelayHairline({ data }: { readonly data: ExpertRelayData }): ReactNode {
  return (
    <div className="mm-relay-hairline" role="status">
      <span className="mm-relay-dot" data-seal-domain={String(data.fromDomain ?? 3)} aria-hidden="true" />
      <span>{data.fromSeal} · {data.fromName}</span>
      <span className="assistant-role-meta">已交接给</span>
      <span className="mm-relay-dot" data-seal-domain={String(data.toDomain ?? 4)} aria-hidden="true" />
      <span>{data.toSeal} · {data.toName}</span>
      {data.note && <span className="assistant-role-meta">· {data.note}</span>}
    </div>
  )
}
