import { useEffect, useRef, useState } from 'react'

import { adoptDesktopAttachmentBlob, cancelDesktopAttachment, pickDesktopAttachments, uploadDesktopAttachment, type DesktopAttachmentItem, type DesktopAttachmentStatus } from './attachments.js'
import type { DesktopInputPlugin, DesktopInputSelections, DesktopInputSkill, DesktopSessionPlanMode } from '../client/client.js'
import { switchDesktopPlanMode } from '../session/plan-mode.js'
import { explainRefusal } from '../ui/reason-copy.js'

export function receiptCode(value: unknown): string | null {
  return value !== null && typeof value === 'object' && typeof (value as { readonly code?: unknown }).code === 'string'
    ? (value as { readonly code: string }).code
    : null
}

export function useComposerModeAndSelections({
  inputSelections,
  sessionPlanMode,
  hasSession,
  focusInput,
  setNotice,
  onRefreshState,
}: {
  readonly inputSelections: DesktopInputSelections | undefined
  readonly sessionPlanMode: DesktopSessionPlanMode | undefined
  readonly hasSession: boolean
  readonly focusInput: () => void
  readonly setNotice: (text: string) => void
  readonly onRefreshState: (() => void) | undefined
}) {
  const [mode, setMode] = useState<'goal' | 'plan' | null>(null)
  const [skill, setSkill] = useState<DesktopInputSkill | null>(null)
  const [plugin, setPlugin] = useState<DesktopInputPlugin | null>(null)
  const prevSelectedCount = useRef<number>(inputSelections?.state === 'read' ? inputSelections.selected.length : 0)

  useEffect(() => {
    if (inputSelections?.state !== 'read') return
    const selSkill = inputSelections.selected.find((s) => s.kind === 'skill')
    const selPlugin = inputSelections.selected.find((s) => s.kind === 'plugin')
    if (selSkill !== undefined && skill === null) {
      const matched = inputSelections.skills.find((k) => k.name === selSkill.ref)
      setSkill(matched ?? { name: selSkill.ref, description: null, source: 'user', provider: 'local', userInvocable: true, modelInvocable: true })
    } else if (selSkill === undefined && prevSelectedCount.current > 0 && inputSelections.selected.length === 0) {
      setSkill(null)
    }
    if (selPlugin !== undefined && plugin === null) {
      const matched = inputSelections.plugins.find((p) => p.identity === selPlugin.ref)
      setPlugin(matched ?? { identity: selPlugin.ref, version: null, digestShort: null })
    } else if (selPlugin === undefined && prevSelectedCount.current > 0 && inputSelections.selected.length === 0) {
      setPlugin(null)
    }
    prevSelectedCount.current = inputSelections.selected.length
  }, [inputSelections])

  useEffect(() => {
    if (sessionPlanMode?.state === 'read' && sessionPlanMode.active && mode === null) {
      setMode('plan')
    }
  }, [sessionPlanMode])

  const pickMode = (picked: 'goal' | 'plan') => {
    const previous = mode
    setMode(picked)
    focusInput()
    const planTarget = picked === 'plan' ? true : (picked === 'goal' && previous === 'plan' ? false : null)
    if (planTarget !== null && hasSession) {
      void switchDesktopPlanMode(planTarget).then((outcome) => {
        if (outcome.kind === 'settled') { onRefreshState?.(); return }
        if (outcome.kind === 'refused' && outcome.code !== 'plan-mode-result-unrecognised') {
          setMode(previous)
          setNotice(explainRefusal('切换计划模式未生效', outcome.code))
        }
      })
    }
  }

  const closeMode = () => {
    const previous = mode
    setMode(null)
    focusInput()
    if (previous === 'plan' && hasSession) {
      void switchDesktopPlanMode(false).then((outcome) => {
        if (outcome.kind === 'settled') { onRefreshState?.(); return }
        if (outcome.kind === 'refused' && outcome.code !== 'plan-mode-result-unrecognised') {
          setMode(previous)
          setNotice(explainRefusal('退出计划模式未生效', outcome.code))
        }
      })
    }
  }

  return { mode, pickMode, closeMode, skill, setSkill, plugin, setPlugin }
}

export function useComposerAttachments({
  attachments,
  matterRef,
  workspaceRoot,
  setNotice,
  onRefreshState,
}: {
  readonly attachments: DesktopAttachmentStatus | undefined
  readonly matterRef: string | undefined
  readonly workspaceRoot: string | undefined
  readonly setNotice: (text: string) => void
  readonly onRefreshState: (() => void) | undefined
}) {
  const [pickBusy, setPickBusy] = useState(false)
  const [pickNote, setPickNote] = useState('')
  const [localAttachments, setLocalAttachments] = useState<readonly DesktopAttachmentItem[]>([])
  const [attBusyId, setAttBusyId] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)

  useEffect(() => {
    setLocalAttachments([])
    setPickNote('')
  }, [matterRef])

  useEffect(() => {
    if (!dragActive) return undefined
    const clear = () => setDragActive(false)
    window.addEventListener('dragend', clear)
    window.addEventListener('blur', clear)
    return () => { window.removeEventListener('dragend', clear); window.removeEventListener('blur', clear) }
  }, [dragActive])

  const visibleAttachments: readonly DesktopAttachmentItem[] = (() => {
    const byId = new Map<string, DesktopAttachmentItem>()
    for (const item of localAttachments) byId.set(item.itemId, item)
    if (attachments?.state === 'read') {
      for (const item of attachments.items) byId.set(item.itemId, item)
    }
    return [...byId.values()].filter((item) => item.stage !== 'cancelled' && item.stage !== 'sent')
  })()

  const pickFiles = async (wsRoot: string, mRef: string) => {
    if (pickBusy) return
    setPickBusy(true)
    setPickNote('picking')
    try {
      const outcome = await pickDesktopAttachments(wsRoot, mRef)
      if (outcome.kind === 'picked') {
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          for (const item of outcome.items) map.set(item.itemId, item)
          return [...map.values()]
        })
        const refused = outcome.refused.length
        setPickNote(outcome.items.length === 0 && refused === 0
          ? '没有选中任何文件，草稿已保留。'
          : `已选 ${String(outcome.items.length)} 个文件${refused === 0 ? '' : `（${String(refused)} 个不符合要求）`}，点「上传」发送。`)
        onRefreshState?.()
      } else if (outcome.kind === 'cancelled') {
        setPickNote('已取消选文件，草稿已保留。')
      } else if (outcome.kind === 'unknown') {
        setPickNote('选文件超时了，请刷新状态再试。')
      } else {
        setPickNote(explainRefusal('选文件没成功', outcome.code, '没有添加附件。'))
      }
    } finally {
      setPickBusy(false)
    }
  }

  const uploadAttachmentItem = async (itemId: string) => {
    if (attBusyId !== null || matterRef === undefined || workspaceRoot === undefined) return
    setAttBusyId(itemId)
    try {
      const outcome = await uploadDesktopAttachment(itemId, matterRef, workspaceRoot)
      if (outcome.kind === 'stored') {
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(itemId, outcome.item)
          return [...map.values()]
        })
        setNotice(`附件「${outcome.item.name}」已准备好，会随下一条消息发出。`)
        onRefreshState?.()
      } else if (outcome.kind === 'unknown') {
        setNotice('上传超时了，请刷新核对。')
      } else {
        setNotice(explainRefusal('上传附件没成功', outcome.code))
      }
    } finally {
      setAttBusyId(null)
    }
  }

  const cancelAttachmentItem = async (itemId: string, name: string) => {
    if (attBusyId !== null) return
    setAttBusyId(itemId)
    try {
      const outcome = await cancelDesktopAttachment(itemId)
      if (outcome.kind === 'cancelled') {
        setLocalAttachments((prev) => {
          const existing = prev.find((x) => x.itemId === itemId) ?? attachments?.items.find((x) => x.itemId === itemId)
          if (existing === undefined) return prev
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(itemId, { ...existing, stage: 'cancelled' as const })
          return [...map.values()]
        })
        setNotice(`已移出附件「${name}」。`)
        onRefreshState?.()
      } else if (outcome.kind === 'unknown') {
        setNotice('取消附件超时了，请再试一次。')
      } else {
        setNotice(explainRefusal('移出附件没成功', outcome.code))
      }
    } finally {
      setAttBusyId(null)
    }
  }

  const adoptDroppedFiles = async (files: readonly File[]) => {
    if (pickBusy || files.length === 0) return
    if (workspaceRoot === undefined || matterRef === undefined) {
      setPickNote('请先进入事项再添加附件；草稿已保留。')
      return
    }
    const batch = files.slice(0, 8)
    const overflow = files.length - batch.length
    setPickBusy(true)
    setPickNote('picking')
    let storedCount = 0
    let candidateCount = 0
    let refusedCount = 0
    let unknownCount = 0
    try {
      for (const file of batch) {
        const adopted = await adoptDesktopAttachmentBlob(file)
        if (adopted.kind === 'refused') { refusedCount += 1; continue }
        if (adopted.kind === 'unknown') { unknownCount += 1; continue }
        candidateCount += 1
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(adopted.item.itemId, adopted.item)
          return [...map.values()]
        })
        const uploaded = await uploadDesktopAttachment(adopted.item.itemId, matterRef, workspaceRoot)
        if (uploaded.kind === 'stored') {
          storedCount += 1
          setLocalAttachments((prev) => {
            const map = new Map(prev.map((x) => [x.itemId, x]))
            map.set(adopted.item.itemId, uploaded.item)
            return [...map.values()]
          })
        }
      }
    } finally {
      setPickBusy(false)
    }
    const parts = [`共选 ${String(batch.length)} 个文件`]
    if (storedCount > 0) parts.push(`${String(storedCount)} 个已上传`)
    if (candidateCount - storedCount > 0) parts.push(`${String(candidateCount - storedCount)} 个待上传`)
    if (refusedCount > 0) parts.push(`${String(refusedCount)} 个未通过`)
    if (unknownCount > 0) parts.push(`${String(unknownCount)} 个超时`)
    if (overflow > 0) parts.push(`${String(overflow)} 个超出单次上限`)
    setPickNote(`${parts.join('，')}；附件将随下一条非空消息一同发送。`)
    onRefreshState?.()
  }

  const uploadPendingCandidates = async (pendingCandidates: readonly DesktopAttachmentItem[]) => {
    if (matterRef === undefined || workspaceRoot === undefined) return
    for (const candidate of pendingCandidates) {
      const uploaded = await uploadDesktopAttachment(candidate.itemId, matterRef, workspaceRoot)
      if (uploaded.kind === 'stored') {
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(candidate.itemId, uploaded.item)
          return [...map.values()]
        })
      }
    }
  }

  return {
    pickBusy,
    pickNote,
    attBusyId,
    dragActive,
    setDragActive,
    visibleAttachments,
    pickFiles,
    uploadAttachmentItem,
    cancelAttachmentItem,
    adoptDroppedFiles,
    uploadPendingCandidates,
  }
}
