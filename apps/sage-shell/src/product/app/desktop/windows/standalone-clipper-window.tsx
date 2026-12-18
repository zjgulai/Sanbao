/** SAGE-W4-03 standalone capsule mount for isolated window: editable pasteboard,
 *  real archive write to /.sage/matter/intake/write, and main recomputation. */
import { useState, type ReactNode } from 'react'
import { MatterClipperCapsule } from './matter-clipper-capsule.js'
import type { MatterClipperSnapshot } from '../../../../appservice/contracts.js'

export function StandaloneMatterClipperWindow(): ReactNode {
  const [sourceText, setSourceText] = useState('')
  const [title, setTitle] = useState('')
  const [archiveState, setArchiveState] = useState<'idle' | 'archiving' | 'archived' | 'failed'>('idle')

  const handleArchive = async (payload: MatterClipperSnapshot) => {
    setArchiveState('archiving')
    try {
      const res = await fetch('/.sage/matter/intake/write', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'clip-archive',
          sourceText: payload.sourceText,
          ...(payload.title === undefined ? {} : { title: payload.title }),
        }),
      })
      const body: unknown = await res.json()
      if (res.ok && typeof body === 'object' && body !== null && (body as { state?: string }).state === 'archived') {
        setArchiveState('archived')
      } else {
        setArchiveState('failed')
      }
    } catch {
      setArchiveState('failed')
    }
  }

  return (
    <div className="sage-clipper-standalone">
      <label className="sage-clipper-field">
        粘贴数据行（例如：售价：119 采购价：100 站点：DE）
        <textarea
          className="sage-clipper-textarea"
          value={sourceText}
          placeholder="把卖家后台或报表行粘贴在此处，下方即时测算…"
          onChange={(e) => { setSourceText(e.currentTarget.value); if (archiveState !== 'idle') setArchiveState('idle') }}
        />
      </label>
      <label className="sage-clipper-field">
        快照标题（可选）
        <input
          type="text"
          className="sage-clipper-input"
          value={title}
          placeholder="输入商品或测算批次名称"
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
      </label>
      <MatterClipperCapsule
        sourceText={sourceText}
        title={title}
        archiveState={archiveState}
        onArchive={(p: MatterClipperSnapshot) => { void handleArchive(p) }}
      />
    </div>
  )
}
