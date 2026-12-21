import { join } from 'node:path'

import type { DomainSourceView, DomainSourceWriteRequest, DomainTicketWriteOutcome, WorkspaceListStatus } from '../../appservice/contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { expandAdoptablePath } from './declaration-fields.js'
import {
  deleteDomainScheduleBinding,
  loadDomainScheduleBindings,
  saveDomainScheduleBinding,
  toggleDomainScheduleBinding,
  type DomainScheduleSource,
} from './schedule-source.js'
import {
  loadDomainWatchRules,
  removeDomainWatchRule,
  toggleDomainWatchRule,
  upsertDomainWatchRule,
  type DomainWatchSource,
} from './watch-source.js'
import {
  loadDomainWebhookSources,
  removeDomainWebhookSource,
  toggleDomainWebhookSource,
  upsertDomainWebhookSource,
  type DomainWebhookSourceHandle,
} from './webhook-source.js'

export interface DomainSourceMutationDeps {
  readonly root: string
  readonly listWorkspaces?: () => Promise<WorkspaceListStatus> | WorkspaceListStatus
  readonly watchSource: Pick<DomainWatchSource, 'reload' | 'status'>
  readonly scheduleSource: Pick<DomainScheduleSource, 'reload' | 'status'>
  readonly webhookSource: Pick<DomainWebhookSourceHandle, 'reload' | 'status'>
}

function collectSources(deps: DomainSourceMutationDeps): readonly DomainSourceView[] {
  return [
    ...deps.watchSource.status().map((entry) => ({ kind: 'fs-watch' as const, ...entry })),
    ...deps.scheduleSource.status().map((entry) => ({ kind: 'schedule' as const, ...entry })),
    ...deps.webhookSource.status().map((entry) => ({ kind: 'webhook' as const, ...entry })),
  ]
}

async function resolveWorkspacePath(
  deps: DomainSourceMutationDeps,
  workspaceId: string | null | undefined,
  existingWorkspaceRoot: string | null | undefined,
): Promise<{ readonly ok: true; readonly workspaceRoot: string | null } | { readonly ok: false; readonly code: 'source-invalid' | 'workspace-path-not-adoptable' }> {
  if (workspaceId === undefined) return { ok: true, workspaceRoot: existingWorkspaceRoot ?? null }
  if (workspaceId === null) return { ok: true, workspaceRoot: null }
  const list = await deps.listWorkspaces?.()
  if (list === undefined || list.state !== 'read') return { ok: false, code: 'source-invalid' }
  const found = list.entries.find((entry) => entry.workspaceId === workspaceId)
  if (found === undefined) return { ok: false, code: 'source-invalid' }
  const expanded = expandAdoptablePath(found.path, { sageRoot: deps.root })
  if (expanded === null) return { ok: false, code: 'workspace-path-not-adoptable' }
  return { ok: true, workspaceRoot: expanded }
}

/** E2E-12 (A03): persists and live-reloads fs-watch / schedule / webhook sources via canonical writers. */
export async function handleDomainSourceWrite(
  deps: DomainSourceMutationDeps,
  request: DomainSourceWriteRequest,
): Promise<DomainTicketWriteOutcome> {
  const watchFile = join(deps.root, DATA_FILES.domainWatchSources)
  const scheduleFile = join(deps.root, DATA_FILES.domainScheduleBindings)
  const webhookFile = join(deps.root, DATA_FILES.domainWebhookSources)

  if (request.operation === 'source-save') {
    if (request.sourceType === 'fs-watch') {
      const expandedDirectory = expandAdoptablePath(request.directory, { sageRoot: deps.root })
      if (expandedDirectory === null) return { state: 'refused', code: 'workspace-path-not-adoptable' }
      const existing = loadDomainWatchRules(watchFile).find((r) => r.watchId === request.id)
      const resolved = await resolveWorkspacePath(deps, request.workspaceId, existing?.workspaceRoot)
      if (!resolved.ok) return { state: 'refused', code: resolved.code }
      const ok = upsertDomainWatchRule(watchFile, {
        watchId: request.id,
        name: request.name !== undefined ? request.name : (existing?.name ?? null),
        directory: expandedDirectory,
        instruction: request.instruction,
        workspaceRoot: resolved.workspaceRoot,
        expertRef: request.expertRef !== undefined ? request.expertRef : (existing?.expertRef ?? null),
        matterRef: request.matterRef !== undefined ? request.matterRef : (existing?.matterRef ?? null),
        ...(request.enabled !== undefined ? { enabled: request.enabled } : existing?.enabled !== undefined ? { enabled: existing.enabled } : {}),
        ...(request.autoDispatch !== undefined ? { autoDispatch: request.autoDispatch } : existing?.autoDispatch !== undefined ? { autoDispatch: existing.autoDispatch } : {}),
      })
      if (!ok) return { state: 'refused', code: 'source-invalid' }
      deps.watchSource.reload()
      return { state: 'sources-saved', sources: collectSources(deps) }
    }
    if (request.sourceType === 'schedule') {
      const existing = loadDomainScheduleBindings(scheduleFile).find((b) => b.scheduleId === request.id)
      const resolved = await resolveWorkspacePath(deps, request.workspaceId, existing?.workspaceRoot)
      if (!resolved.ok) return { state: 'refused', code: resolved.code }
      const ok = saveDomainScheduleBinding(scheduleFile, {
        scheduleId: request.id,
        workspaceRoot: resolved.workspaceRoot,
        expertRef: request.expertRef !== undefined ? request.expertRef : (existing?.expertRef ?? null),
        matterRef: request.matterRef !== undefined ? request.matterRef : (existing?.matterRef ?? null),
        ...(request.enabled !== undefined ? { enabled: request.enabled } : existing?.enabled !== undefined ? { enabled: existing.enabled } : {}),
        ...(request.autoDispatch !== undefined ? { autoDispatch: request.autoDispatch } : existing?.autoDispatch !== undefined ? { autoDispatch: existing.autoDispatch } : {}),
      })
      if (!ok) return { state: 'refused', code: 'source-invalid' }
      await deps.scheduleSource.reload()
      return { state: 'sources-saved', sources: collectSources(deps) }
    }
    const existing = loadDomainWebhookSources(webhookFile).sources.find((s) => s.sourceId === request.id)
    const resolved = await resolveWorkspacePath(deps, request.workspaceId, existing?.workspaceRoot)
    if (!resolved.ok) return { state: 'refused', code: resolved.code }
    const ok = upsertDomainWebhookSource(webhookFile, {
      sourceId: request.id,
      kind: 'github',
      secret: request.secret,
      workspaceRoot: resolved.workspaceRoot,
      expertRef: request.expertRef !== undefined ? request.expertRef : (existing?.expertRef ?? null),
      matterRef: request.matterRef !== undefined ? request.matterRef : (existing?.matterRef ?? null),
      prompt: request.prompt !== undefined ? request.prompt : (existing?.prompt ?? null),
      ...(request.enabled !== undefined ? { enabled: request.enabled } : existing?.enabled !== undefined ? { enabled: existing.enabled } : {}),
      ...(request.autoDispatch !== undefined ? { autoDispatch: request.autoDispatch } : existing?.autoDispatch !== undefined ? { autoDispatch: existing.autoDispatch } : {}),
    })
    if (!ok) return { state: 'refused', code: 'source-invalid' }
    deps.webhookSource.reload()
    return { state: 'sources-saved', sources: collectSources(deps) }
  }

  if (request.operation === 'source-toggle') {
    if (request.sourceType === 'fs-watch') {
      if (!toggleDomainWatchRule(watchFile, request.id, request.enabled)) {
        return { state: 'refused', code: 'source-not-found' }
      }
      deps.watchSource.reload()
      return { state: 'sources-saved', sources: collectSources(deps) }
    }
    if (request.sourceType === 'schedule') {
      if (!toggleDomainScheduleBinding(scheduleFile, request.id, request.enabled)) {
        return { state: 'refused', code: 'source-not-found' }
      }
      await deps.scheduleSource.reload()
      return { state: 'sources-saved', sources: collectSources(deps) }
    }
    if (!toggleDomainWebhookSource(webhookFile, request.id, request.enabled)) {
      return { state: 'refused', code: 'source-not-found' }
    }
    deps.webhookSource.reload()
    return { state: 'sources-saved', sources: collectSources(deps) }
  }

  if (request.sourceType === 'fs-watch') {
    if (!loadDomainWatchRules(watchFile).some((r) => r.watchId === request.id)) {
      return { state: 'refused', code: 'source-not-found' }
    }
    if (!removeDomainWatchRule(watchFile, request.id)) return { state: 'unavailable', reason: 'domain-store-unavailable' }
    deps.watchSource.reload()
    return { state: 'sources-saved', sources: collectSources(deps) }
  }
  if (request.sourceType === 'schedule') {
    if (!loadDomainScheduleBindings(scheduleFile).some((b) => b.scheduleId === request.id)) {
      return { state: 'refused', code: 'source-not-found' }
    }
    if (!deleteDomainScheduleBinding(scheduleFile, request.id)) return { state: 'unavailable', reason: 'domain-store-unavailable' }
    await deps.scheduleSource.reload()
    return { state: 'sources-saved', sources: collectSources(deps) }
  }
  if (!loadDomainWebhookSources(webhookFile).sources.some((s) => s.sourceId === request.id)) {
    return { state: 'refused', code: 'source-not-found' }
  }
  if (!removeDomainWebhookSource(webhookFile, request.id)) return { state: 'unavailable', reason: 'domain-store-unavailable' }
  deps.webhookSource.reload()
  return { state: 'sources-saved', sources: collectSources(deps) }
}
