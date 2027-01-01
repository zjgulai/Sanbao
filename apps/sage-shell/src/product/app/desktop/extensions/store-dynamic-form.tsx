/** Wave WF-8B: Compact schema-driven Store workflow form (reuses existing CSS classes only). */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { explainRefusal } from '../ui/reason-copy.js'
import { readStoreWorkflowDetail, uploadStoreWorkflowTableFile, type StoreWorkflowDetailField as F, type StoreWorkflowDetailView } from './store-run-client.js'

export interface StoreDynamicFormState {
  readonly inputs: Readonly<Record<string, unknown>>
  readonly fileIds: readonly string[]
  readonly valid: boolean
}

function collect(fs: readonly F[], vs: Readonly<Record<string, unknown>>): StoreDynamicFormState {
  const inputs: Record<string, unknown> = {}, fileIds: string[] = []
  let valid = true
  for (const f of fs) {
    const { key: k, widget: w, required: r } = f, v = vs[k], s = String(v ?? '').trim()
    if (w === 'wf_table') {
      const id = v && typeof v === 'object' ? String((v as { file_id?: unknown }).file_id ?? '') : s
      if (id) { inputs[k] = v; fileIds.push(id) } else if (r) valid = false
    } else if (w === 'file_array' || w === 'enum_multi' || w === 'scalar_array') {
      const a = Array.isArray(v) ? v.filter(Boolean) : [], n = a.length
      if (n) { inputs[k] = a; if (w === 'file_array') fileIds.push(...a.map(String)) }
      if ((r && !n) || (f.minItems != null && n < f.minItems) || (f.maxItems != null && n > f.maxItems)) valid = false
    } else if (w === 'checkbox') {
      if (typeof v === 'boolean') inputs[k] = v; else if (r) valid = false
    } else if (w === 'number') {
      const n = Number(s)
      if (!s) r && (valid = false)
      else if (Number.isFinite(n) && (f.min == null || n >= f.min) && (f.max == null || n <= f.max)) inputs[k] = n
      else valid = false
    } else if (w === 'json_array') {
      if (!s) r && (valid = false)
      else try { const p: unknown = JSON.parse(s); Array.isArray(p) ? inputs[k] = p : valid = false } catch { valid = false }
    } else if (!s) r && (valid = false)
    else if (f.pattern) {
      try { new RegExp(f.pattern).test(s) ? inputs[k] = s : valid = false } catch { inputs[k] = s }
    } else inputs[k] = s
  }
  return { inputs, fileIds, valid }
}

const msg = (t: string, a?: boolean) => <small className="control-note" role={a ? 'alert' : undefined}>{t}</small>

export function StoreDynamicForm({ slug, busy, onStateChange }: {
  readonly slug: string; readonly busy: boolean; readonly onStateChange: (s: StoreDynamicFormState) => void
}): ReactNode {
  const [d, setD] = useState<StoreWorkflowDetailView | null>(null)
  const [e, setE] = useState<string | null>(null)
  const [vs, setVs] = useState<Record<string, unknown>>({})
  const [ups, setUps] = useState<Record<string, { b?: boolean; t?: string; a?: boolean }>>({})
  const [seq, setSeq] = useState(0)
  const cb = useRef(onStateChange)
  cb.current = onStateChange
  useEffect(() => { cb.current(d ? collect(d.fields, vs) : { inputs: {}, fileIds: [], valid: false }) }, [d, vs])
  useEffect(() => {
    let off = false
    setD(null); setE(null); setVs({}); setUps({})
    void readStoreWorkflowDetail(slug).then((r) => {
      if (off) return
      if (r.state !== 'read' || !r.data.schemaValid) { setE(r.state === 'read' ? 'schema-unavailable' : r.code); return }
      const init: Record<string, unknown> = {}
      for (const f of r.data.fields) init[f.key] = f.defaultValue ?? (f.widget === 'checkbox' ? false : f.widget === 'select' ? f.options?.[0]?.value ?? '' : '')
      setVs(init); setD(r.data)
    })
    return () => { off = true }
  }, [slug, seq])
  const set = (k: string, v: unknown) => setVs((p) => ({ ...p, [k]: v }))
  const up = async (f: F, fl: FileList | null) => {
    if (!fl?.length) return
    const list = Array.from(fl), ids: string[] = [], name = list[0]!.name
    setUps((p) => ({ ...p, [f.key]: { b: true, t: '上传中…' } }))
    for (const file of f.widget === 'file_array' ? list : [list[0]!]) {
      const r = await uploadStoreWorkflowTableFile(file)
      if (r.state !== 'read') return setUps((p) => ({ ...p, [f.key]: { a: true, t: explainRefusal('上传失败', r.code) } }))
      ids.push(r.data.id)
    }
    setUps((p) => ({ ...p, [f.key]: { t: `已上传：${list.map((x) => x.name).join('、')}` } }))
    set(f.key, f.widget === 'file_array' ? ids : f.valueShape === 'slot_object' ? { file_id: ids[0]!, format: /\.xlsx$/i.test(name) ? 'xlsx' : 'csv', filename: name } : ids[0]!)
  }
  if (e) return <li>{msg(explainRefusal('参数加载失败', e), true)}<button type="button" className="text-button" disabled={busy} onClick={() => setSeq((n) => n + 1)}>重试加载参数</button></li>
  if (!d) return <li>{msg('加载参数…')}</li>
  return <>{d.fields.map((f) => {
    const v = vs[f.key], w = f.widget, u = ups[f.key], p = { 'aria-label': f.title, disabled: busy || u?.b }
    const isArr = w === 'scalar_array'
    const c = w === 'wf_table' || w === 'file_array'
      ? <input {...p} type="file" multiple={w === 'file_array'} accept=".csv,.xlsx" onChange={(ev) => { void up(f, ev.target.files) }} />
      : w === 'select' ? <select {...p} value={String(v ?? '')} onChange={(ev) => set(f.key, ev.target.value)}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      : w === 'checkbox' ? <input {...p} type="checkbox" checked={v === true} onChange={(ev) => set(f.key, ev.target.checked)} />
      : w === 'enum_multi' ? <div>{f.options?.map((o) => { const a = Array.isArray(v) ? v.map(String) : [], on = a.includes(o.value); return <button key={o.value} type="button" className={on ? 'wf-chip is-active' : 'wf-chip'} disabled={p.disabled} onClick={() => set(f.key, on ? a.filter((x) => x !== o.value) : [...a, o.value])}>{o.label}</button> })}</div>
      : w === 'textarea' || w === 'json_array' || isArr ? <textarea {...p} rows={2} value={isArr && Array.isArray(v) ? v.join('\n') : String(v ?? '')} onChange={(ev) => set(f.key, isArr ? ev.target.value.split(/[\n,，]+/u).filter(Boolean) : ev.target.value)} />
      : <input {...p} type={w === 'number' ? 'number' : w === 'date' ? 'date' : 'text'} className={w === 'number' ? 'ds1-num' : undefined} min={f.min} max={f.max} step={f.step} value={String(v ?? '')} onChange={(ev) => set(f.key, ev.target.value)} />
    return <li key={f.key} data-step={f.key}><label><span>{f.title}{f.required ? ' *' : ''}</span>{c}</label>{f.description && msg(f.description)}{f.requiredColumns?.length ? msg(`必填列：${f.requiredColumns.join('、')}`) : null}{u?.t && msg(u.t, u.a)}</li>
  })}</>
}
