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
    <div style={{ padding: 14 }}>
      <label style={{ display: 'grid', gap: 6, marginBottom: 12, fontSize: 'var(--sage-fs-sm)', color: 'var(--sage-muted)' }}>
        粘贴数据行（例如：售价：119 采购价：100 站点：DE）
        <textarea
          style={{
            width: '100%', minHeight: 90, padding: 8, borderRadius: 6,
            border: '1px solid var(--sage-border)', background: 'var(--sage-surface)',
            color: 'var(--sage-ink)', font: 'inherit', resize: 'vertical',
          }}
          value={sourceText}
          placeholder="把卖家后台或报表行粘贴在此处，下方即时测算…"
          onChange={(e) => { setSourceText(e.currentTarget.value); if (archiveState !== 'idle') setArchiveState('idle') }}
        />
      </label>
      <label style={{ display: 'grid', gap: 6, marginBottom: 12, fontSize: 'var(--sage-fs-sm)', color: 'var(--sage-muted)' }}>
        快照标题（可选）
        <input
          type="text"
          style={{
            width: '100%', padding: '6px 8px', borderRadius: 6,
            border: '1px solid var(--sage-border)', background: 'var(--sage-surface)',
            color: 'var(--sage-ink)', font: 'inherit',
          }}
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
