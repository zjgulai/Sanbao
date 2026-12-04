import { useSyncExternalStore, type ReactNode } from 'react'
import { recentRefusals, subscribeRefusals } from '../ui/reason-copy.js'

/** B3: reason codes no longer appear in page copy; this is where they are read. The list is the
 *  in-memory log `explainRefusal` writes — this session only, newest first, never persisted. */
export function RecentRefusalsSection(): ReactNode {
  const count = useSyncExternalStore(subscribeRefusals, () => recentRefusals().length)
  return <details className="settings-observed-group recent-refusals" data-count={count}>
    <summary>技术详情：最近未完成的操作（{count}）</summary>
    {count === 0
      ? <p className="settings-observed-note">本次运行还没有被拒绝或失败的操作。</p>
      : <ul>
        {recentRefusals().map((item) => <li key={`${item.at}-${item.code}`} className="settings-observed-row">
          <span className="settings-row-text"><strong>{item.what}</strong><small><code>{item.code}</code> · <time dateTime={item.at}>{item.at.slice(11, 19)}</time></small></span>
        </li>)}
      </ul>}
  </details>
}
