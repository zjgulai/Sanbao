/**
 * PM07 (ADR-0533): Multi-Source Management Panel (`来源` view, aligned with `dsh-community-market`).
 * Allows selecting the active catalog source, reordering, adding custom HTTPS sources, and
 * removing custom sources while protecting built-in sources.
 */
import { useState, type ReactNode } from 'react'

import { explainRefusal } from '../ui/reason-copy.js'
import {
  postMarketV2Action,
  type MarketV2AssetKind,
  type MarketV2SourcesConfig,
} from './market-v2-client.js'

export function MarketSourcesPanel({
  kind,
  config,
  onChanged,
}: {
  readonly kind: MarketV2AssetKind
  readonly config: MarketV2SourcesConfig | null
  readonly onChanged: (next: MarketV2SourcesConfig) => void
}): ReactNode {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  if (config === null) {
    return <p className="page-note" role="status">目录源列表加载中或暂不可读。</p>
  }

  const activeId = kind === 'plugin' ? config.activePluginSourceId : config.activeSkillSourceId
  const rows = config.sources.filter((s) => s.kind === kind)

  const runAction = async (payload: Record<string, unknown>, okMsg: string) => {
    setBusy(true)
    setNote('')
    const res = await postMarketV2Action<{ ok?: boolean; config?: MarketV2SourcesConfig; message?: string; code?: string }>(payload)
    setBusy(false)
    if (res?.ok && res.config !== undefined) {
      onChanged(res.config)
      setNote(okMsg)
      return true
    }
    setNote(res?.message ?? explainRefusal('目录源操作未生效', res?.code ?? 'market-sources-unavailable'))
    return false
  }

  return <section className="usage-card preset-skills" aria-label="目录来源管理">
    <p className="page-note">同一时间激活一个目录源浏览；自定义来源仅允许 HTTPS 且阻断私网地址。</p>
    {note !== '' ? <p className="page-note" role="status">{note}</p> : null}
    <ul className="settings-list" aria-label="目录源列表">
      {rows.map((src, idx) => {
        const isActive = src.id === activeId
        return <li key={src.id} className="settings-observed-row" data-source-id={src.id}>
          <span className="settings-row-text">
            <strong>{src.name}</strong>
            {isActive ? <span className="sage-tone-badge" data-tone="success">当前激活</span> : null}
            <small>{src.description}{src.url !== null ? ` · ${src.url}` : ''}</small>
          </span>
          <span className="page-tools">
            <button type="button" className="text-button" aria-label={`切换目录源 ${src.name}`}
              disabled={busy || isActive}
              onClick={() => { void runAction({ action: 'sources-select', kind, sourceId: src.id }, `已切换至「${src.name}」。`) }}>
              {isActive ? '当前源' : '设为当前'}
            </button>
            <button type="button" className="text-button" aria-label={`上移 ${src.name}`}
              disabled={busy || idx === 0}
              onClick={() => { void runAction({ action: 'sources-reorder', kind, sourceId: src.id, direction: 'up' }, `已调整「${src.name}」顺序。`) }}>
              上移
            </button>
            <button type="button" className="text-button" aria-label={`下移 ${src.name}`}
              disabled={busy || idx === rows.length - 1}
              onClick={() => { void runAction({ action: 'sources-reorder', kind, sourceId: src.id, direction: 'down' }, `已调整「${src.name}」顺序。`) }}>
              下移
            </button>
            {!src.builtin ? <button type="button" className="text-button" aria-label={`移除目录源 ${src.name}`}
              disabled={busy}
              onClick={() => { void runAction({ action: 'sources-remove', kind, sourceId: src.id }, `已移除「${src.name}」。`) }}>
              移除
            </button> : null}
          </span>
        </li>
      })}
    </ul>

    <div className="usage-card" aria-label="添加自定义目录源">
      <h3>添加自定义 HTTPS 目录源</h3>
      <div className="page-tools">
        <input aria-label="自定义目录源名称" placeholder="来源名称（如：团队内部源）" value={name}
          onChange={(e) => setName(e.currentTarget.value)} />
        <input aria-label="自定义目录源地址" placeholder="https://example.com/catalog.json" value={url}
          onChange={(e) => setUrl(e.currentTarget.value)} />
        <button type="button" className="primary-button" aria-label="保存自定义目录源"
          disabled={busy || name.trim() === '' || url.trim() === ''}
          onClick={() => {
            void runAction({ action: 'sources-add', kind, name: name.trim(), url: url.trim() }, `已添加目录源「${name.trim()}」。`).then((ok) => {
              if (ok) { setName(''); setUrl('') }
            })
          }}>
          添加来源
        </button>
      </div>
    </div>
  </section>
}
