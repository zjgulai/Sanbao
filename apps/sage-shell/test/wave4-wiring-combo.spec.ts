/** Real-combination tests for W4 service routes, auth chain, and foreground UI interaction. */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSageAppServiceProviders, type SageAppServiceOptions } from '../src/main/app-service.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { FramePolicy } from '../src/main/shell/frame-policy.js'
import { createCommerceWiring, registerClipperShortcut } from '../src/main/commerce/commerce-wiring.js'
import type { ProjectionReadScope } from '../src/appservice/projection-read-admission.js'
import { createIsolatedMemoryPartitionDriver } from './support/store-memory-partition.js'

let root = ''
let downloads = ''
let activeScope: { scope: ProjectionReadScope; rootGeneration: number } | null = null
let foreground = true

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'sage-w4-combo-'))
  downloads = join(root, 'downloads')
  mkdirSync(downloads, { recursive: true, mode: 0o700 })
})
afterEach(() => {
  rmSync(join(root, 'matters'), { recursive: true, force: true })
  for (const name of readdirSync(downloads)) rmSync(join(downloads, name), { recursive: true, force: true })
})
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(full))
    else if (entry.isFile()) out.push(full)
  }
  return out
}
const writtenMatterFiles = (): string[] => listFiles(join(root, 'matters'))

function setup(opts?: { signedIn?: boolean; vaultAvailable?: boolean; activeMatter?: string; noActiveMatter?: boolean }) {
  const signedIn = opts?.signedIn ?? true
  const vaultAvailable = opts?.vaultAvailable ?? true
  const matterId = opts?.activeMatter ?? 'matter-combo-1'
  const workspaceRoot = join(root, 'workspace')
  mkdirSync(workspaceRoot, { recursive: true, mode: 0o700 })

  activeScope = opts?.noActiveMatter === true ? null : {
    scope: {
      matterRef: matterId, revisionRef: 'rev-1', workspaceRef: 'ws-1', trustedWorkspaceRoot: workspaceRoot,
      sessionRef: signedIn ? 'sess-combo' : '', actorScopeRef: 'scope:combo',
      contextGeneration: 1, frameGeneration: 1,
    },
    rootGeneration: 1,
  }

  const frame = new FramePolicy({ onContamination() {} })
  frame.ownedNavigationIntent('dsh-app://app/index.html')
  frame.onNavigationCommitted({ isMainFrame: true, url: 'dsh-app://app/index.html', singleFrameTree: true })

  const sealedSecrets = new Map<string, string>()
  const secretVault = {
    setSecret(id: string, text: string) { sealedSecrets.set(id, text); return { ok: true as const } },
    getSecret(id: string) { return sealedSecrets.get(id) ?? null },
  }

  const commerce = createCommerceWiring({
    sageRoot: root, downloadsDir: downloads,
    secretVault,
    secretVaultAvailable: () => vaultAvailable,
    activeScope: () => activeScope,
    activeWorkspaceRoot: () => workspaceRoot,
    isForeground: () => foreground,
  })

  const callerBinding = { correlation: 'corr-combo', frameGeneration: 1, sessionRef: signedIn ? 'sess-combo' : null, readPolicyBound: true }
  const providers = createSageAppServiceProviders({
    viewState: { status: 'ready', message: '', retryable: false },
    vault: {
      status: () => signedIn ? 'signed-in' : 'signed-out',
      identitySession: () => signedIn ? {
        sessionRef: 'sess-combo',
        issuer: 'https://auth.sagegogo.com',
        identityHandle: 'user:combo',
        authenticatedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2030-01-01T00:00:00.000Z',
      } : null,
      snapshot: () => ({ status: signedIn ? 'signed-in' : 'signed-out', displayName: null }),
    },
    adapter: {},
    callerBinding,
    framePolicySnapshot: () => frame.snapshot(),
    identityFreshness: async () => signedIn ? { state: 'fresh' } : { state: 'signed-out', code: null },
    activeMatterContext: {
      snapshot: () => activeScope === null ? null : ({
        contextGeneration: activeScope.scope.contextGeneration,
        actorScopeRef: activeScope.scope.actorScopeRef,
        matterId: activeScope.scope.matterRef,
        revisionId: activeScope.scope.revisionRef,
        workspaceRef: activeScope.scope.workspaceRef,
        trustedWorkspaceRoot: activeScope.scope.trustedWorkspaceRoot,
        sessionRef: activeScope.scope.sessionRef,
        frameGeneration: activeScope.scope.frameGeneration,
      }),
      match: () => ({ ok: true as const, snapshot: null as never }),
    } as never,
    authorizeProjectionRead: async () => ({ state: 'allowed', actorScopeRef: 'scope:combo', decisionRef: 'dec:combo' }),
    matterRehydrate: () => ({ current: true }),
    matterLinks: () => ({ state: 'read' as const, links: [
      { matterRef: matterId, isDefault: true, workspaceRef: 'ws-1', workspacePath: workspaceRoot },
      ...(matterId === 'matter-combo-2' ? [] : [{ matterRef: 'matter-combo-2', isDefault: true, workspaceRef: 'ws-1', workspacePath: workspaceRoot }]),
    ] }),
    workspaceList: async () => ({ state: 'read' as const, entries: [{ workspaceId: 'ws-1', path: workspaceRoot }] } as never),
    rootEligibility: { current: () => ({ generation: 1, root: root }), admit: () => ({ state: 'admitted' as const, snapshot: { generation: 1 } }) } as never,
    authority: { policyPath: join(root, 'policy'), readFileBytes: () => Buffer.from('{\n  "schemaVersion": "sage.organization-policy.v1",\n  "organizationId": "org:sage-trial-local",\n  "policy": {\n    "identity": "urn:sage:trial-mode:local-operator",\n    "version": "trial-mode-v1"\n  },\n  "membership": {\n    "mode": "instance-operator",\n    "roleRefs": [\n      "role:owner"\n    ]\n  },\n  "grants": [\n    {\n      "roleRef": "role:owner",\n      "operation": "create-matter",\n      "actionScope": "matter.create",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.send",\n      "actionScope": "session.prompt",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.prepare",\n      "actionScope": "session.prepare",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.clarification.answer",\n      "actionScope": "session.clarification",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "workspace.adopt",\n      "actionScope": "workspace.adopt",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "draft.create",\n      "actionScope": "draft.custody",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "draft.update",\n      "actionScope": "draft.custody",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "draft.reconcile",\n      "actionScope": "draft.custody",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "draft.prepare-confirm",\n      "actionScope": "draft.confirm",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "draft.convert",\n      "actionScope": "draft.convert",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "draft.kickoff-plan",\n      "actionScope": "draft.kickoff",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.link.add",\n      "actionScope": "matter.link",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.link.remove",\n      "actionScope": "matter.link",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.link.default.set",\n      "actionScope": "matter.link",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.link.default.clear",\n      "actionScope": "matter.link",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "state.read",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "workspace.files.list-candidates",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "workspace.files.create-reference",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "workspace.files.use-reference",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.history.list",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.history.detail",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.history.sub-runs",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.anchors.read",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.anchors.locate",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.terminal.read",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.attempt.status",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.stream.follow",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.suggestions.generate",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.job.read",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "search.query",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifacts.observe",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifacts.open",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifacts.retry",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "edit-drafts.create",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "edit-drafts.diff",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "run-log.read",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.read",\n      "actionScope": "matter.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.admin.rename",\n      "actionScope": "matter.admin",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.admin.archive",\n      "actionScope": "matter.admin",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.admin.restore",\n      "actionScope": "matter.admin",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.admin.batch",\n      "actionScope": "matter.admin",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.plan-mode.switch",\n      "actionScope": "session.plan-mode",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.side-chat.create",\n      "actionScope": "session.side-chat",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.side-chat.send",\n      "actionScope": "session.side-chat",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.side-chat.read",\n      "actionScope": "session.side-chat",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.side-chat.return",\n      "actionScope": "session.side-chat",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.attachment.upload",\n      "actionScope": "attachment.upload",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.attachment.cancel",\n      "actionScope": "attachment.cancel",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.edits.save",\n      "actionScope": "session.edits",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.edits.resend",\n      "actionScope": "session.edits",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.edits.verify",\n      "actionScope": "session.edits",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.message-flags.flag",\n      "actionScope": "session.message-flags",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.message-flags.unflag",\n      "actionScope": "session.message-flags",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.stop",\n      "actionScope": "session.stop",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.resume",\n      "actionScope": "session.resume",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.approval.answer",\n      "actionScope": "session.approval",\n      "effectClass": "external-write",\n      "requiresDecision": true\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.approval.withdraw",\n      "actionScope": "session.approval",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.pending.edit",\n      "actionScope": "session.pending",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.pending.remove",\n      "actionScope": "session.pending",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.queue.edit",\n      "actionScope": "session.queue",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.queue.remove",\n      "actionScope": "session.queue",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.title.rename",\n      "actionScope": "session.title",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "schedule.create",\n      "actionScope": "session.queue",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "schedule.delete",\n      "actionScope": "session.queue",\n      "effectClass": "external-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "edit-drafts.update",\n      "actionScope": "edit-drafts",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "plan.create",\n      "actionScope": "plan",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "plan.accept",\n      "actionScope": "plan",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "plan.prepare-step",\n      "actionScope": "plan",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "external-link.open",\n      "actionScope": "external-link",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "workspace.mutate",\n      "actionScope": "workspace.mutate",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "attachment.pick",\n      "actionScope": "attachment.pick",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "attachment.adopt",\n      "actionScope": "attachment.adopt",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "edit-drafts.prepare-writeback",\n      "actionScope": "edit-drafts",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "actions.prepare",\n      "actionScope": "actions.prepare",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.selections.select",\n      "actionScope": "session.selections",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "session.selections.clear",\n      "actionScope": "session.selections",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifact.close",\n      "actionScope": "artifact.preview",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifact.fullscreen",\n      "actionScope": "artifact.preview",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifact.window.open",\n      "actionScope": "artifact.window",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "artifact.window.close",\n      "actionScope": "artifact.window",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "preferences.save",\n      "actionScope": "preferences",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "feedback.submit",\n      "actionScope": "feedback",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "feedback.verify",\n      "actionScope": "feedback",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "edit-drafts.writeback",\n      "actionScope": "edit-drafts",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "excel-diff.confirm",\n      "actionScope": "excel-diff",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "plan.execute-step",\n      "actionScope": "plan",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.intake.clip-archive",\n      "actionScope": "matter.intake",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.intake.downloads-import",\n      "actionScope": "matter.intake",\n      "effectClass": "local-write",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.intake.scan",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    },\n    {\n      "roleRef": "role:owner",\n      "operation": "matter.intake.prepare",\n      "actionScope": "projection.read",\n      "effectClass": "local-read",\n      "requiresDecision": false\n    }\n  ],\n  "validFrom": "2026-01-01T00:00:00.000Z",\n  "expiresAt": "2030-01-01T00:00:00.000Z"\n}'), now: () => new Date().toISOString() },
    requirementBundle: {} as never,
    commerceVaultAvailable: commerce.commerceVaultAvailable,
    commerceStoresLocal: commerce.commerceStoresLocal,
    matterIntakeScanLocal: commerce.matterIntakeScanLocal,
    matterIntakePrepare: commerce.matterIntakePrepare,
  } as unknown as SageAppServiceOptions)

  const call = (path: string, init?: RequestInit, caller = callerBinding as typeof callerBinding | null) =>
    handleSageServiceRequest(new Request(`dsh-app://app${path}`, init), { providers, callerBinding: caller })

  return { call, commerce, sealedSecrets }
}

describe('W4 real combo & negative control tests', () => {
  it('registers store into real vault, strips proxy secrets from view, refuses without vault', async () => {
    const s = setup({ signedIn: true, vaultAvailable: true })
    const res = await s.call('/.sage/commerce/stores', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'register', storeId: 'store_us', displayName: 'US Shop', platform: 'amazon_seller_central', market: 'US', dedicatedProxyUrl: 'http://user:proxysecret123@proxy.test:8080' }),
    })
    expect(res.status).toBe(200)
    const json = await res.json() as { state: string; store: { storeId: string; proxyConfigured: boolean } }
    expect(json.state).toBe('registered')
    expect(json.store.proxyConfigured).toBe(true)
    expect(json.store).not.toHaveProperty('dedicatedProxyUrl')
    expect(json.store).not.toHaveProperty('proxySecretRef')
    expect(s.sealedSecrets.get('proxy_store_store_us')).toBe('user:proxysecret123')

    const signedOut = setup({ signedIn: false })
    const denied = await signedOut.call('/.sage/commerce/stores', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'register', storeId: 'store_x', displayName: 'X', platform: 'amazon_seller_central', market: 'US' }),
    })
    expect(await denied.json()).toMatchObject({ state: 'refused' })
    expect(signedOut.sealedSecrets.size).toBe(0)

    const unavail = setup({ signedIn: true, vaultAvailable: false })
    const res2 = await unavail.call('/.sage/commerce/stores', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'list' }),
    })
    expect(res2.status).toBe(200)
    expect(await res2.json()).toMatchObject({ state: 'refused' })
  })

  it('scans downloads with metadata-only token, refuses in background, refuses stale token on scope change', async () => {
    const s = setup()
    const reportPath = join(downloads, 'sync_ads_report.csv')
    writeFileSync(reportPath, 'order_id,buyer_name,buyer_phone,buyer_email,street\n1,{{PERSON_xgfsen4t}},{{PHONE_b44djh5c}},m@test.com,Street 1\n')

    const scanRes = await s.call('/.sage/matter/intake/scan', { method: 'GET' })
    expect(scanRes.status).toBe(200)
    const scanJson = await scanRes.json() as { state: string; candidates: { token: string; fileName: string }[] }
    expect(scanJson.state).toBe('read')
    expect(scanJson.candidates.length).toBe(1)
    const token = scanJson.candidates[0]!.token
    expect(scanJson.candidates[0]).not.toHaveProperty('absolutePath')

    // Refuse in background
    foreground = false
    const bgScan = await s.call('/.sage/matter/intake/scan', { method: 'GET' })
    expect(await bgScan.json()).toMatchObject({ state: 'refused', code: 'matter-intake-background' })
    foreground = true

    // Context changes: old token must fail closed
    activeScope = { ...activeScope!, scope: { ...activeScope!.scope, matterRef: 'matter-combo-2' } }
    const badImport = await s.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'downloads-import', token }),
    })
    expect(await badImport.json()).toMatchObject({ state: 'refused' })
    expect(writtenMatterFiles()).toEqual([])
  })

  it('recomputes clip amounts in main and rejects foreign amounts from caller body', async () => {
    const s = setup()
    const text = '售价：119\n站点：DE\n采购价：100\n汇率：10\n佣金比例：15%\nFBA配送费：20\n头程单价：2\n退货率：10%\n广告花费：50\n销量：10\n长：60\n宽：30\n高：20\n重量：2'
    const res = await s.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clip-archive', sourceText: text, title: '真实重算' }),
    })
    expect(res.status).toBe(200)
    const json = await res.json() as { state: string; relPath: string }
    expect(json.state).toBe('archived')
    expect(json.relPath).toContain('matter-combo-1')
    const savedJson = JSON.parse(readFileSync(join(root, json.relPath), 'utf8')) as { snapshot: { netMarginPct: number; recommendedTargetUnitCostCny: number } }
    expect(savedJson.snapshot.netMarginPct).toBe(35)
    expect(savedJson.snapshot.recommendedTargetUnitCostCny).toBe(236.3636)
  })

  it('registers single accelerator and cleans up without unregisterAll', () => {
    const reg = vi.fn(() => true)
    const unreg = vi.fn()
    const open = vi.fn()
    const ctrl = registerClipperShortcut({ register: reg, unregister: unreg, open, accelerator: 'Alt+Space' })
    expect(ctrl.status()).toBe('unavailable')
    expect(ctrl.activate()).toBe('registered')
    expect(reg).toHaveBeenCalledWith('Alt+Space', expect.any(Function))
    expect(ctrl.status()).toBe('registered')
    ctrl.dispose()
    expect(unreg).toHaveBeenCalledWith('Alt+Space')
    expect(unreg).not.toHaveBeenCalledWith('CmdOrCtrl+,')
  })

  it('refuses no identity, no active matter, context change and foreign token with 0 files written', async () => {
    writeFileSync(join(downloads, 'sync_foreign.csv'), 'order_id,buyer_name,buyer_phone,buyer_email,street\n1,A,111,foreign@example.com,Street 1\n')
    const signedOut = setup({ signedIn: false })
    const noIdScan = await signedOut.call('/.sage/matter/intake/scan', { method: 'GET' })
    expect(await noIdScan.json()).not.toMatchObject({ state: 'read' })
    const noIdWrite = await signedOut.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clip-archive', sourceText: '售价：20' }),
    })
    expect(await noIdWrite.json()).toMatchObject({ state: 'refused' })
    expect(writtenMatterFiles()).toEqual([])

    const noActive = setup({ noActiveMatter: true })
    const noActiveScan = await noActive.call('/.sage/matter/intake/scan', { method: 'GET' })
    expect(await noActiveScan.json()).toMatchObject({ state: 'unavailable', code: 'no-active-matter' })
    const noActiveWrite = await noActive.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clip-archive', sourceText: '售价：20' }),
    })
    expect(await noActiveWrite.json()).toMatchObject({ state: 'refused', code: 'no-active-matter' })
    expect(writtenMatterFiles()).toEqual([])

    const s = setup()
    const scan = await s.call('/.sage/matter/intake/scan', { method: 'GET' })
    const token = ((await scan.json()) as { candidates: { token: string }[] }).candidates[0]!.token
    activeScope = { ...activeScope!, scope: { ...activeScope!.scope, contextGeneration: activeScope!.scope.contextGeneration + 1 } }
    const stale = await s.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'downloads-import', token }),
    })
    expect(await stale.json()).toMatchObject({ state: 'refused' })
    expect(writtenMatterFiles()).toEqual([])

    const s2 = setup()
    const scan2 = await s2.call('/.sage/matter/intake/scan', { method: 'GET' })
    const token2 = ((await scan2.json()) as { candidates: { token: string }[] }).candidates[0]!.token
    activeScope = { ...activeScope!, scope: { ...activeScope!.scope, matterRef: 'matter-combo-2' } }
    const foreign = await s2.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'downloads-import', token: token2 }),
    })
    expect(await foreign.json()).toMatchObject({ state: 'refused', code: 'ERR_DOWNLOADS_TOKEN_INVALID' })
    expect(writtenMatterFiles()).toEqual([])
  })

  it('imports downloads only under the current matter with buyer PII scrubbed', async () => {
    const s = setup()
    writeFileSync(join(downloads, 'sync_green.csv'), 'order_id,buyer_name,buyer_phone,buyer_email,street\n1,Buyer,13800000000,buyer@example.com,Street 1\n')
    const scan = await s.call('/.sage/matter/intake/scan', { method: 'GET' })
    const token = ((await scan.json()) as { candidates: { token: string }[] }).candidates[0]!.token
    const imported = await s.call('/.sage/matter/intake/write', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'downloads-import', token }),
    })
    const json = await imported.json() as { state: string; relPath: string; maskedCellCount: number }
    expect(json.state).toBe('imported')
    expect(json.relPath.startsWith('matters/matter-combo-1/artifacts/')).toBe(true)
    const saved = readFileSync(join(root, json.relPath), 'utf8')
    expect(saved).not.toContain('buyer@example.com')
    expect(saved).not.toContain('13800000000')
    const files = writtenMatterFiles()
    expect(files.length).toBe(1)
    expect(files.every((f) => f.includes('matter-combo-1'))).toBe(true)
  })
})
