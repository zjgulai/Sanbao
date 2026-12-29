/**
 * ADR-0340: the composer model selector. The Qoder observation for this trigger is
 * static-only (`data-chat-model-selector-menu`, menu never opened in any capture), so the
 * anatomy here is built honestly from the live catalog: groups from the session controller,
 * the current default marked, unavailable providers named with their message, and an explicit
 * note about what switching does (and does not) change.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { clearRelayCooldowns, deriveCrossRelayModelPool, isRelayInCooldown, pickSmartTierSelection, type ModelRoutingTier } from '../../../models/relay-hub-engine.js'

import { Icon } from '../ui/icons.js'
import { useDesktopCopy } from '../ui/i18n.js'
import {
  MODEL_DEFAULT_CHANGED_EVENT,
  type ModelCatalogOutcome,
  type ModelRoutesController,
} from '../settings/model-routes.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** The default model's display name, or its id when the catalog does not carry one. Shared with
 *  the page's mount pre-read so the first-screen label and the menu marker agree on one source. */
export function selectionLabel(catalog: Extract<ModelCatalogOutcome, { kind: 'read' }>['catalog']): string {
  const current = catalog.default
  if (current === null) return '未选择'
  for (const group of catalog.groups) {
    for (const model of group.models) {
      if (group.id === current.provider && model.id === current.model) return model.name ?? model.id
    }
  }
  return current.model
}

function defaultRefusalLabel(code: string): string {
  switch (code) {
    case 'bridge-model-selection-unknown': return '该模型不在可用目录中，未切换。'
    case 'bridge-model-effort-unknown': return '该推理档位不在可用目录中，未切换。'
    case 'bridge-model-default-overridden': return '默认模型被实例本地或命令行覆盖层锁定，未切换。'
    case 'bridge-model-catalog-failed': return '模型目录读取失败，未切换。'
    case 'bridge-provider-unavailable': return '本机模型服务不可用，未切换。'
    case 'model-config-identity-unavailable': return '需要先登录；登录后可切换默认模型。'
    case 'bridge-answer-unrecognised':
    case 'unrecognised': return '服务回执无法识别，未切换。'
    case 'unreachable': return '请求未能送达服务，未切换。'
    default: return explainRefusal('切换未完成', code)
  }
}

export function ModelSelector({ controller, initialDefault, onConfigureModels, binding }: { readonly controller?: ModelRoutesController; readonly initialDefault?: string; readonly onConfigureModels?: () => void; readonly binding?: boolean }): ReactNode {
  const copy = useDesktopCopy()
  // P7-O4: show the default model name on the first screen before the menu is ever opened.
  // Lazy catalog read on open keeps the mount cost zero (ADR-0340 D2); the initialDefault prop
  // lets the parent pass a pre-read name so the button label is populated from the first render.
  const [read, setRead] = useState<ModelCatalogOutcome | { kind: 'loading' } | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const prevInitialDefault = useRef(initialDefault)
  useEffect(() => {
    if (prevInitialDefault.current !== initialDefault) {
      prevInitialDefault.current = initialDefault
      if (!open) setRead(null)
    }
  }, [initialDefault, open])
  useEffect(() => {
    if (controller === undefined || typeof window === 'undefined') return undefined
    let active = true
    const onChanged = (): void => {
      void controller.catalog().then((next) => { if (active) setRead(next) })
    }
    window.addEventListener(MODEL_DEFAULT_CHANGED_EVENT, onChanged)
    return () => {
      active = false
      window.removeEventListener(MODEL_DEFAULT_CHANGED_EVENT, onChanged)
    }
  }, [controller])
  const refresh = async (): Promise<void> => {
    if (controller === undefined) return
    setRead({ kind: 'loading' })
    setRead(await controller.catalog())
  }
  if (controller === undefined) return null
  const catalog = read !== null && read.kind === 'read' ? read.catalog : null
  const choose = async (provider: string, model: string, reasoningEffort?: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    const outcome = await controller.setDefault({ provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) })
    setBusy(false)
    if (outcome.kind === 'set') {
      setOpen(false)
      await refresh()
      setNotice(`默认模型已切换为 ${outcome.selection.model}；对下一次请求生效。`)
      return
    }
    setNotice(defaultRefusalLabel(outcome.kind === 'refused' ? outcome.code : 'unreachable'))
  }
  // Figma binding-row variant: 模型：{route} — the same catalog readout, compact trigger.
  // The label is the resolved route name: `initialDefault` carries the page's signed-in
  // pre-read; an unread catalog is '未知', never a placeholder route name.
  const bindingLabel = read === null
    ? (initialDefault !== undefined ? initialDefault : '未知')
    : read.kind === 'loading' ? '读取中…'
    : catalog === null ? '未知'
    : selectionLabel(catalog)
  return <span className={binding === true ? 'model-selector model-binding' : 'model-selector'} data-model-selector="composer">
    <button type="button" className="text-button"
      aria-label={binding === true ? `模型：${bindingLabel}` : '默认模型'}
      aria-haspopup="menu" aria-expanded={open}
      onClick={() => { setOpen(!open); setNotice(null); if (!open) void refresh() }}>
      {binding === true
        ? <>模型：{bindingLabel} <Icon name="down" size={16} /></>
        : <>{read === null ? (initialDefault !== undefined ? `默认模型 · ${initialDefault}` : '默认模型') : read.kind === 'loading' ? '默认模型读取中…' : catalog === null ? '默认模型未知' : `默认模型 · ${selectionLabel(catalog)}`}
          {' '}<Icon name="down" size={16} /></>}
    </button>
    {open
      ? <>
        <div className="model-selector-backdrop" role="presentation" onClick={() => setOpen(false)} />
        <div className="model-selector-menu" role="menu" aria-label="切换默认模型"
          onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false) } }}>
          {catalog === null
            ? <p className="settings-observed-note" role="status">{read !== null && read.kind === 'unavailable'
              ? explainRefusal('模型目录暂不可用', read.code)
              : '模型目录读取中…'}</p>
            : <>
              {catalog.groups.length === 0
                ? <p className="settings-observed-note" role="status">目录中没有可用模型。</p>
                : <>
                  <div className="composer-chips" aria-label="模型档位与备用线路切换">
                    {([['fast', '快速档'], ['balanced', '均衡档'], ['deep', '深度档']] as const).map(([tier, label]) => (
                      <button key={tier} type="button" className="text-button" aria-label={`切换${label.slice(2)}模型`} disabled={busy}
                        onClick={() => {
                          const picked = pickSmartTierSelection(catalog.groups, tier as ModelRoutingTier, catalog.default?.provider)
                          if (picked !== null) void choose(picked.provider, picked.model, picked.reasoningEffort)
                          else setNotice(`当前目录没有可用于${label}的模型，未切换。`)
                        }}>{label}</button>
                    ))}
                    {(() => {
                      const pool = deriveCrossRelayModelPool(catalog.groups)
                      const fb = pool.pickFallbackFor(catalog.default)
                      const anyCooling = catalog.groups.some((g) => isRelayInCooldown(g.id))
                      return <>
                        {fb !== null && (catalog.default === null || fb.provider !== catalog.default.provider || fb.model !== catalog.default.model)
                          ? <button type="button" className="text-button" aria-label="切到备用服务商" disabled={busy}
                            onClick={() => { void choose(fb.provider, fb.model) }}>备用服务商({fb.provider})</button>
                          : null}
                        {anyCooling
                          ? <button type="button" className="text-button" aria-label="恢复服务商" disabled={busy}
                            onClick={() => { clearRelayCooldowns(); setNotice('已恢复全部服务商可用状态。') }}>恢复服务商</button>
                          : null}
                      </>
                    })()}
                  </div>
                  {(() => {
                    const cur = catalog.default
                    if (cur === null) return null
                    const curGroup = catalog.groups.find((g) => g.id === cur.provider)
                    const curModel = curGroup?.models.find((m) => m.id === cur.model)
                    const efforts = curModel?.reasoningEfforts ?? []
                    if (efforts.length === 0) return null
                    return <div className="composer-chips" aria-label="推理强度切换">
                      {efforts.map((ef) => <button key={ef.id} type="button" className="text-button"
                        aria-label={`切换推理强度 ${ef.id}`} aria-pressed={cur.reasoningEffort === ef.id} disabled={busy}
                        onClick={() => { void choose(cur.provider, cur.model, ef.id) }}>推理:{ef.name ?? ef.id}{cur.reasoningEffort === ef.id ? <Icon name="check" size={16} /> : null}</button>)}
                    </div>
                  })()}
                  {catalog.groups.map(group => <div role="group" aria-label={group.name} key={group.id}
                  className="model-selector-group">
                  <h3>{group.name}</h3>
                  {group.models.map(model => {
                    const selected = catalog.default !== null && catalog.default.provider === group.id && catalog.default.model === model.id
                    // The previous default's reasoning effort is only valid for a model that
                    // declares it; sending it otherwise comes back bridge-model-effort-unknown.
                    const effort = catalog.default?.reasoningEffort
                    const carryEffort = effort !== undefined && model.reasoningEfforts?.some((entry) => entry.id === effort) === true
                      ? effort
                      : undefined
                    return <button type="button" role="menuitemradio" aria-checked={selected}
                      aria-label={`选择模型 ${model.name ?? model.id}`} tabIndex={selected ? 0 : -1}
                      disabled={busy} key={model.id}
                      onClick={() => { void choose(group.id, model.id, carryEffort) }}>
                      <span>{model.name ?? model.id}</span>{selected ? <Icon name="check" size={16} /> : null}
                    </button>
                  })}
                </div>)}</>}
              {catalog.failures.length > 0
                ? <div className="model-selector-failures" role="status" aria-label="不可用供应商">
                  {catalog.failures.map(failure => <p key={failure.id}>{failure.name}：{failure.message}</p>)}
                </div>
                : null}
              <p className="settings-observed-note">{copy.composer.modelDefaultHint}</p>
            </>}
          {notice !== null ? <p className="settings-observed-note" role="status">{notice}</p> : null}
          {onConfigureModels !== undefined
            ? <button type="button" className="text-button" aria-label="前往模型设置"
              onClick={() => { setOpen(false); onConfigureModels() }}>前往模型设置…</button>
            : null}
        </div>
      </>
      : notice !== null ? <span className="settings-observed-note" role="status">{notice}</span> : null}
  </span>
}
