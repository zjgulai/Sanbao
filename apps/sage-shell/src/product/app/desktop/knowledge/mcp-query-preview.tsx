/** T-W2-03 (UI-06): explicit, bounded external query preview.
 *
 * Idle until the user presses 查询预览. The six outcomes are kept distinct: hit, empty,
 * partial, denied, timeout, unknown. A failed/absent route reports unknown — never an empty
 * hit, and never a client-side filter over `usageProtocol`.
 */
import { useState, type ReactNode } from 'react'

import {
  previewDesktopExternalKnowledge,
  type ExternalQueryPreviewOutcome,
} from '../client/external-query-preview.js'

function ItemList({ outcome }: { readonly outcome: Extract<ExternalQueryPreviewOutcome, { readonly state: 'hit' | 'partial' }> }): ReactNode {
  return <ul className="settings-list" aria-label="查询预览命中条目">
    {outcome.items.map((item) => <li key={item.docId} className="settings-observed-row" data-doc-id={item.docId}>
      <span className="settings-row-text">
        <strong>{item.title}</strong>
        <small>{item.excerpt}</small>
      </span>
    </li>)}
  </ul>
}

export function ExternalQueryPreview({
  baseId,
  preview,
}: {
  readonly baseId: string
  readonly preview?: (input: { readonly baseId: string; readonly query: string }) => Promise<ExternalQueryPreviewOutcome>
}): ReactNode {
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<'idle' | 'loading' | ExternalQueryPreviewOutcome>('idle')

  const run = (): void => {
    setPhase('loading')
    void (preview ?? previewDesktopExternalKnowledge)({ baseId, query: query.trim() })
      .then((outcome) => setPhase(outcome))
      .catch(() => setPhase({ state: 'unknown', reason: 'mcp-preview-unavailable' }))
  }

  return <section className="usage-card" aria-label="受控查询预览">
    <h3>受控查询预览</h3>
    <p className="page-note">打开页面不会自动扫描外部连接；点「查询预览」才发起一次受控查询。</p>
    <div className="page-tools">
      <input className="sg-field" aria-label="查询关键词" placeholder="输入要预览的查询"
        value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      <button type="button" className="text-button" aria-label="查询预览"
        disabled={phase === 'loading'} onClick={run}>查询预览</button>
    </div>
    {phase === 'idle'
      ? <p className="page-note" role="status">尚未发起查询。</p>
      : phase === 'loading'
        ? <p className="page-note" role="status">正在查询…</p>
        : <div role="status" data-preview-state={phase.state}
          {...(phase.state === 'denied' || phase.state === 'timeout' || phase.state === 'unknown' || phase.state === 'partial'
            ? { 'data-reason': phase.reason }
            : {})}>
          {phase.state === 'hit'
            ? <><p className="page-note"><span className="sage-tone-badge" data-tone="success">有命中</span> · {String(phase.total)} 条</p><ItemList outcome={phase} /></>
            : phase.state === 'empty'
              ? <p className="page-note"><span className="sage-tone-badge" data-tone="neutral">无命中</span>。</p>
              : phase.state === 'partial'
                ? <><p className="page-note"><span className="sage-tone-badge" data-tone="warning">部分结果</span> · {String(phase.total)} 条（服务端标记不完整）</p><ItemList outcome={phase} /></>
                : phase.state === 'denied'
                  ? <p className="page-note"><span className="sage-tone-badge" data-tone="danger">无权限</span>：服务端拒绝了本次查询。</p>
                  : phase.state === 'timeout'
                    ? <p className="page-note"><span className="sage-tone-badge" data-tone="danger">超时</span>：服务端未在预算内返回。</p>
                    : <p className="page-note"><span className="sage-tone-badge" data-tone="neutral">未知</span>：查询接口未接通或返回无法识别。</p>}
        </div>}
  </section>
}
