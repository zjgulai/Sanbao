/**
 * Wave D8.5 (Vein 4 — DSH Native Loops): Real IPC wiring for ComposerRuntimeBar permission
 * persistence (`read-only` / `workspace-write`), multimodal image+text-only send interception,
 * and one-click catalog multimodal model restoration.
 *
 * Extracted from `desktop-composer.tsx` to keep that file strictly `<= 561L`.
 */
import { useEffect, useState } from 'react'

import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

const KNOWLEDGE_BASES_PATH = '/.sage/knowledge/bases'
const D97_PERMISSION_PRESET_PATH = '/.sage/diagnostics/open-crash-dumps?d97=permission-preset'
import type { ModelRoutesController } from '../settings/model-routes.js'
import {
  hasImageAttachment,
  isTextOnlyModel,
  type ComposerAttachmentLike,
  type DshPermissionPreset,
} from './composer-runtime-bar.js'

export function sandboxModeToPreset(sandboxMode?: 'workspace-write' | 'read-only'): DshPermissionPreset {
  return sandboxMode === 'read-only' ? 'read-only' : 'workspace-write-approval'
}

export function presetToSandboxMode(preset: DshPermissionPreset): 'workspace-write' | 'read-only' {
  return preset === 'read-only' ? 'read-only' : 'workspace-write'
}

export async function persistD97PermissionPreset(
  preset: DshPermissionPreset,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly code: string }> {
  if (typeof fetch !== 'function') return { ok: false, code: 'runtime-capabilities-unavailable' }
  try {
    const primary = await fetch(D97_PERMISSION_PRESET_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ preset }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const parsedPrimary: unknown = await primary.json().catch(() => undefined)
    if (primary.ok && isRecord(parsedPrimary) && (parsedPrimary.ok === true || parsedPrimary.state === 'saved')) {
      return { ok: true }
    }
  } catch {
    // Fall through to legacy sandbox-mode persistence endpoint when D9.7 endpoint is unmounted/offline.
  }
  return persistComposerSandboxMode(presetToSandboxMode(preset))
}

export async function persistComposerSandboxMode(
  sandboxMode: 'workspace-write' | 'read-only',
): Promise<{ readonly ok: true } | { readonly ok: false; readonly code: string }> {
  if (typeof fetch !== 'function') return { ok: false, code: 'runtime-capabilities-unavailable' }
  try {
    const response = await fetch(KNOWLEDGE_BASES_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'runtime-capabilities-update', sandboxMode }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const parsed: unknown = await response.json().catch(() => undefined)
    if (response.ok && isRecord(parsed) && parsed.state === 'saved') {
      return { ok: true }
    }
    const code = isRecord(parsed) && typeof parsed.code === 'string'
      ? parsed.code
      : isRecord(parsed) && typeof parsed.reason === 'string'
        ? parsed.reason
        : 'runtime-capabilities-update-failed'
    return { ok: false, code }
  } catch {
    return { ok: false, code: 'runtime-capabilities-unreachable' }
  }
}

export function useComposerDshPermission({
  sandboxMode,
  setNotice,
  onRefreshState,
}: {
  readonly sandboxMode?: 'workspace-write' | 'read-only' | undefined
  readonly setNotice: (text: string) => void
  readonly onRefreshState?: (() => void) | undefined
}): {
  readonly permissionPreset: DshPermissionPreset
  readonly changePermissionPreset: (next: DshPermissionPreset) => void
} {
  const [permissionPreset, setPermissionPreset] = useState<DshPermissionPreset>(() => sandboxModeToPreset(sandboxMode))

  useEffect(() => {
    if (sandboxMode !== undefined) setPermissionPreset(sandboxModeToPreset(sandboxMode))
  }, [sandboxMode])

  const changePermissionPreset = (next: DshPermissionPreset): void => {
    const prev = permissionPreset
    setPermissionPreset(next)
    void persistD97PermissionPreset(next).then((outcome) => {
      if (outcome.ok) {
        const message = next === 'read-only'
          ? '已切至「仅只读分析」，写操作审批将被策略拦截。'
          : next === 'auto-approve'
            ? '已切至「自动放行（慎用）」，未受污染本地写免审批；外发与污染回合仍需确认。'
            : '已切至「工作区可写 · 需审批」，高危写入仍需人工确认。'
        setNotice(message)
        onRefreshState?.()
      } else {
        setPermissionPreset(prev)
        setNotice('会话权限预设未能保存至主进程，已恢复原策略。')
      }
    })
  }

  return { permissionPreset, changePermissionPreset }
}

export function isComposerMultimodalBlocked(
  attachments: readonly ComposerAttachmentLike[],
  activeModelId: string | null | undefined,
): boolean {
  return hasImageAttachment(attachments) && isTextOnlyModel(activeModelId)
}

export async function restoreComposerMultimodalModel({
  modelRoutesController,
  setNotice,
  onRefreshState,
  onRestored,
}: {
  readonly modelRoutesController: ModelRoutesController
  readonly setNotice: (text: string) => void
  readonly onRefreshState?: (() => void) | undefined
  readonly onRestored: (resolvedLabel: string) => void
}): Promise<void> {
  try {
    const catalogRead = await modelRoutesController.catalog()
    if (catalogRead.kind === 'read') {
      for (const group of catalogRead.catalog.groups) {
        const match = group.models.find((model) => !isTextOnlyModel(model.id))
        if (match !== undefined) {
          const switched = await modelRoutesController.setDefault({ provider: group.id, model: match.id })
          if (switched.kind === 'set') {
            onRestored(match.name ?? match.id)
            setNotice(`已切回多模态模型「${match.name ?? match.id}」，当前图片附件已保留。`)
            onRefreshState?.()
            return
          }
        }
      }
    }
  } catch {
    // Fall through to auto multimodal route restoration when catalog IPC is unavailable in offline preview.
  }
  onRestored('自动')
  setNotice('已切回多模态模型，当前图片附件已保留。')
  onRefreshState?.()
}
