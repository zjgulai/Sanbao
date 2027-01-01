import { canonicalProtectedRoots } from './source/source-admission.js'
import { verifySourceToken, verifySourceTokenBytes } from './source/source-token-store.js'
import { parseDocumentBuffer } from './knowledge/document-parser.js'
import { MAX_KNOWLEDGE_IMPORT_CHARS, type CollaborationWriteRequest, type ExpertDirectoryWriteRequest, type GraphWriteRequest, type BillingWriteRequest, type InboxChannelWriteRequest, type KnowledgeBaseCreateRequest, type MemoryWriteRequest, type RepoWikiGenerateOutcome, type RepoWikiGenerateRequest, type RepoWikiProjectSummary, type ReviewWriteRequest, type WorkspaceListStatus, type WorkspaceRuleWriteRequest } from '../appservice/contracts.js'
import { MARKET_SKILL_INSTALL_PAYLOADS } from '../product/market-install-payloads.js'
import { EXPERT_REGISTRY } from '../product/expert-registry.generated.js'
import { addDiscussion, addIssue, addProject, addWorkItem, moveDiscussion, moveIssue, moveProject } from '../persistence/collaboration-store.js'
import type { SagePaths } from '../profile/paths.js'
import { EXPERT_PRESET_BUNDLES, SKILL_DISPLAY_TITLES, SKILL_SOP_BRIEFS } from '../product/experts/expert-skill-bundles.js'
import { readExtensionsUserLayer, removeExtensionsCategoryEntry, writeExtensionsCategoryLayer } from './extensions/extensions.js'
import { readExpertDirectory, mutateExpertDirectory } from './extensions/expert-directory-store.js'
import { existsSync, readFileSync } from 'node:fs'
import { isRecord } from '../base/record.js'
import { DATA_FILES } from '../persistence/data-files.js'
import { mutateMemoryStore, readMemoryStore } from './memory/memory-store.js'
import { syncMissingRecallVectorsAsync } from './memory/memory-recall.js'
import { createBridgeDistillInvoker, distillTurnMemoryCandidates, distillTurnMemoryCandidatesAsync, readMemoryCandidates } from './memory/memory-candidates.js'
import { retractRuleFromWorkspaceMemoryMd } from './memory/workspace-memory-md.js'
import { join } from 'node:path'
import type { BridgeCaller } from './runtime/bridge-answer.js'
import { mutateReviewStore, readReviewStore, recoverReviewLifecycle } from './matter/review-store.js'
import type { MatterLifecycleEvents } from './matter/matter-lifecycle-events.js'
import { extractAndUpsertKnowledgeGraphFromText, mutateGraphStore, readKnowledgeGraphProjection } from './knowledge/graph-store.js'
import { updateEmbeddingConfig } from './knowledge/embedding-config-store.js'
import { handleWorkspaceLockRequest } from './security/workspace-lock-store.js'
import { mutateInboxChannels, readInboxChannels } from './inbox/inbox-channel-store.js'
import { armedRemoteApprovers } from './inbox/remote-approver-registry.js'
import { installSkillFiles, skillBodyExists, uninstallSkillFiles } from './extensions/skill-install.js'
import { readProposals } from './knowledge/proposal-store.js'
import { inboxDropDir } from './inbox/inbox-provider-file.js'
import { mutateBillingStore, readBillingStore } from './commerce/billing-store.js'
import { mutateWorkspaceRules, readWorkspaceRules } from './workspace/workspace-rules-store.js'
import { createKnowledgeBase } from './knowledge/knowledge-store.js'
import { createRepoWikiStore } from './knowledge/repo-wiki-store.js'
import { adoptablePath } from './domain/declaration-fields.js'
import { removeExpertKnowledgeBinding, setExpertKnowledgeBinding } from './knowledge/expert-kb-bindings.js'
import { createSourcePickWiring } from './source/source-pick-wiring.js'
import { createMobileApprovalBridge, type MobileApprovalBridgeDeps } from './session/mobile-approval-bridge.js'
import { updateRuntimeCapabilities } from './runtime/runtime-capabilities-store.js'
import { withLocalPatchMutex, type LocalPatchWriteOutcome } from './runtime/generation-remint.js'

export function createKnowledgeAndCollaborationWiring(
  paths: SagePaths,
  options?: {
    readonly resolveActiveWorkspaceDir?: () => string | undefined
    readonly lifecycle?: MatterLifecycleEvents
    readonly remintLocalPatch?: (input: {
      readonly patchBytes: Buffer | undefined
      readonly writePatch: () => boolean
    }) => Promise<LocalPatchWriteOutcome>
  } | undefined,
) {
  // BR-65: canonical protected root for source admission — same root the sandbox
  // profile denies reads on.
  const protectedRoots: readonly string[] = canonicalProtectedRoots(paths.root)
  // BR-65: the pick providers issue the tokens knowledgeCreate verifies below —
  // issuer and verifier share this wiring unit and the same protectedRoots.
  const sourcePickWiring = createSourcePickWiring(paths, options)
  let approvalPorts: Pick<MobileApprovalBridgeDeps, 'listPendingApprovals' | 'answerApproval'> = {
    listPendingApprovals: () => [],
    answerApproval: () => ({ ok: false, code: 'no-active-approval-session' }),
  }
  const mobileBridge = createMobileApprovalBridge({
    listPendingApprovals: () => approvalPorts.listPendingApprovals(),
    answerApproval: (req) => approvalPorts.answerApproval(req),
  })
  const bindMobileApprovalPorts = (ports: Pick<MobileApprovalBridgeDeps, 'listPendingApprovals' | 'answerApproval'>): void => {
    approvalPorts = ports
  }
  const revokeMobileBridge = (): Promise<unknown> => mobileBridge.revoke()
  /** T12 / B2-9 / B2-10: discriminated-union knowledge & extension write port without colon-splitting or fake kb-<uuid>. */
  const knowledgeWiring = {
    knowledgeCreate: (request: KnowledgeBaseCreateRequest) => {
      if (request.kind === 'install-extension') {
        if (request.category === 'plugins') {
          return { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
        }
        // ADR-0517 D2 / W9-B-2: a skills payload materializes the bundle into the
        // runtime-discovered root first; the declaration row below stays a receipt.
        // BR-65: bytes must carry provenance — `catalogRef` resolves the first-party
        // payload here, `sourceToken` re-verifies the main-issued pick (per-file
        // digest/stat compare, single-use); bare `files` is byte-only and refused.
        // Provenance fields are skills-only.
        if ((request.catalogRef !== undefined || request.sourceToken !== undefined) && request.category !== 'skills') {
          return { state: 'unavailable' as const, reason: 'source-admission-required' as const }
        }
        if (request.category === 'skills') {
          let effectiveFiles: readonly { readonly path: string, readonly content: string }[] | undefined
          if (request.catalogRef !== undefined) {
            const payload = MARKET_SKILL_INSTALL_PAYLOADS[request.catalogRef]
            if (payload === undefined || payload.id !== request.id) {
              return { state: 'unavailable' as const, reason: 'catalog-ref-unknown' as const }
            }
            effectiveFiles = payload.files
          } else if (request.sourceToken !== undefined) {
            const verified = verifySourceToken(request.sourceToken, 'skill-bundle', protectedRoots)
            if (verified.state === 'refused') {
              return { state: 'unavailable' as const, reason: verified.code }
            }
            effectiveFiles = verified.files
          } else if (request.files !== undefined) {
            return { state: 'unavailable' as const, reason: 'source-admission-required' as const }
          }
          if (effectiveFiles !== undefined) {
            const installed = installSkillFiles(paths.harnessHome, request.id, effectiveFiles)
            if (installed.state === 'refused') {
              return { state: 'unavailable' as const, reason: installed.code }
            }
            if (installed.state === 'unavailable') {
              return { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
            }
          }
        }
        const cat = request.category
        const ok = writeExtensionsCategoryLayer(paths, cat, [{
          id: request.id,
          name: request.displayName,
          version: request.version ?? '1.0.0',
        }])
        return ok
          ? { state: 'saved' as const, baseId: 'ext-declaration', savedAt: new Date().toISOString() }
          : { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
      }
      if (request.kind === 'uninstall-extension') {
        if (request.category === 'skills') {
          const removed = uninstallSkillFiles(paths.harnessHome, request.id)
          if (removed.state === 'refused') return { state: 'unavailable' as const, reason: removed.code }
          if (removed.state === 'unavailable') return { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
        }
        const ok = removeExtensionsCategoryEntry(paths, request.category, request.id)
        return ok
          ? { state: 'saved' as const, baseId: 'ext-declaration', savedAt: new Date().toISOString() }
          : { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
      }
      if (request.kind === 'runtime-capabilities-update') {
        return (async () => {
          // Mutex serializes patch write + generation remint + capability config commit; update rolls
          // back both files together if the remint refuses or throws.
          const applied = await withLocalPatchMutex(paths.root, () =>
            updateRuntimeCapabilities(paths, request, options?.remintLocalPatch, { skipMutex: true }))
          if (!applied.ok) {
            // Preserve the explicit remint/rollback failure code for callers and diagnostics.
            return { state: 'unavailable' as const, reason: applied.code as 'knowledge-store-unavailable' }
          }
          const allowLan = applied.config.mobilePairing.allowLan === true
          let pairing: { readonly url: string | null; readonly expiresAt: string | null; readonly lanEnabled: boolean } | undefined
          if (request.mobilePairingAction === 'mint' && applied.config.mobilePairing.pairingCode !== null) {
            const bridge = await mobileBridge.mintPairing(applied.config.mobilePairing.pairingCode, { allowLan }).catch(() => null)
            if (bridge !== null) pairing = { url: bridge.url, expiresAt: bridge.expiresAt, lanEnabled: bridge.lanEnabled === true }
          } else if (request.mobilePairingAction === 'revoke') {
            await mobileBridge.revoke().catch(() => undefined)
          } else if (request.mobilePairingAllowLan !== undefined && applied.config.mobilePairing.enabled && applied.config.mobilePairing.pairingCode !== null) {
            const bridge = await mobileBridge.mintPairing(applied.config.mobilePairing.pairingCode, { allowLan }).catch(() => null)
            if (bridge !== null) pairing = { url: bridge.url, expiresAt: bridge.expiresAt, lanEnabled: bridge.lanEnabled === true }
          }
          const activeCode = (request.mobilePairingAction === 'mint' || request.mobilePairingAllowLan !== undefined)
            && applied.config.mobilePairing.enabled
            && applied.config.mobilePairing.pairingCode !== null
            ? applied.config.mobilePairing.pairingCode
            : null
          const baseId = activeCode !== null ? `PAIR:${activeCode}` : 'runtime-capabilities'
          return {
            state: 'saved' as const,
            baseId,
            savedAt: applied.config.updatedAt,
            ...(pairing === undefined ? {} : { pairing }),
          }
        })()
      }
      if (request.kind === 'embedding-config-update') {
        const applied = updateEmbeddingConfig(paths.root, request)
        if (!applied.ok) {
          return applied.code === 'persistence-unavailable'
            ? { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
            : { state: 'unavailable' as const, reason: applied.code }
        }
        return { state: 'saved' as const, baseId: 'embedding-config', savedAt: applied.config.updatedAt }
      }
      if (request.kind === 'workspace-lock') {
        const outcome = handleWorkspaceLockRequest(paths.root, request)
        if (!outcome.ok) {
          return { state: 'unavailable' as const, reason: outcome.reason }
        }
        return {
          state: 'saved' as const,
          baseId: 'workspace-lock',
          savedAt: outcome.savedAt,
          workspaceLock: outcome.workspaceLock,
        }
      }
      // BR-65 + BC-07: document-import must carry a main-issued source token; main re-reads
      // raw bytes, verifies fingerprint, and runs parseDocumentBuffer (never renderer echo).
      if (request.kind === 'document-import') {
        const importRequest = request
        return (async () => {
          const verified = verifySourceTokenBytes(importRequest.sourceToken, 'document-import', protectedRoots)
          if (verified.state === 'refused') {
            return { state: 'unavailable' as const, reason: verified.code }
          }
          const rawBytes = verified.files[0]?.bytes
          if (rawBytes === undefined) {
            return { state: 'unavailable' as const, reason: 'source-token-unknown' as const }
          }
          const parsed = await parseDocumentBuffer(importRequest.fileName, rawBytes)
          if (!parsed.ok) {
            return { state: 'unavailable' as const, reason: parsed.code }
          }
          if (parsed.text.length > MAX_KNOWLEDGE_IMPORT_CHARS) {
            return { state: 'unavailable' as const, reason: 'source-too-large' as const }
          }
          const saved = createKnowledgeBase(paths.root, { ...importRequest, text: parsed.text })
          if (saved.state === 'saved') {
            void syncMissingRecallVectorsAsync(paths.root).catch(() => 0)
            try { extractAndUpsertKnowledgeGraphFromText(paths.root, { title: importRequest.fileName, text: parsed.text }) } catch {}
          }
          return saved
        })()
      }
      if (request.kind === 'expert-binding-set') {
        return setExpertKnowledgeBinding(paths.root, request)
      }
      if (request.kind === 'expert-binding-remove') {
        return removeExpertKnowledgeBinding(paths.root, request)
      }
      // note-append and document-import both live in the store (A06): one write面 for entries.
      const created = createKnowledgeBase(paths.root, request)
      if (created.state === 'saved') {
        void syncMissingRecallVectorsAsync(paths.root).catch(() => 0)
        if (request.kind === 'note-append') {
          try { extractAndUpsertKnowledgeGraphFromText(paths.root, { title: request.title, text: request.content, ...(request.sourceRef === undefined ? {} : { sourceRef: request.sourceRef }) }) } catch {}
        }
      }
      return created
    },
  }
  /** QDR.P07: the collaboration write port. Same reason as the knowledge port — the store needs the
   *  data root, which only main holds. The store's own `rejected` verdict is passed through so the
   *  route can answer with the domain code instead of collapsing it into store-unavailable. */
  const collaborationWiring = {
    collaborationWrite: (request: CollaborationWriteRequest) => {
      const now = new Date().toISOString()
      if (request.kind === 'project-create') {
        const result = addProject(paths.root, {
          projectId: request.projectId,
          title: request.title,
          ...(request.summary === undefined ? {} : { summary: request.summary }),
          ...(request.status === undefined ? {} : { status: request.status }),
          now,
        })
        if (result.state === 'unavailable') return undefined
        if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
        return { state: 'saved' as const, entity: 'project' as const, id: result.value.projectId, status: result.value.status, savedAt: result.value.updatedAt }
      }
      if (request.kind === 'project-move') {
        const result = moveProject(paths.root, { projectId: request.projectId, status: request.status, now })
        if (result.state === 'unavailable') return undefined
        if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
        return { state: 'saved' as const, entity: 'project' as const, id: result.value.projectId, status: result.value.status, savedAt: result.value.updatedAt }
      }
      if (request.kind === 'issue-create') {
        const result = addIssue(paths.root, {
          issueId: request.issueId,
          projectId: request.projectId,
          title: request.title,
          ...(request.summary === undefined ? {} : { summary: request.summary }),
          ...(request.status === undefined ? {} : { status: request.status }),
          now,
        })
        if (result.state === 'unavailable') return undefined
        if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
        return { state: 'saved' as const, entity: 'issue' as const, id: result.value.issueId, status: result.value.status, savedAt: result.value.updatedAt }
      }
      if (request.kind === 'issue-move') {
        const result = moveIssue(paths.root, { issueId: request.issueId, status: request.status, now })
        if (result.state === 'unavailable') return undefined
        if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
        return { state: 'saved' as const, entity: 'issue' as const, id: result.value.issueId, status: result.value.status, savedAt: result.value.updatedAt }
      }
      if (request.kind === 'work-item-create') {
        const result = addWorkItem(paths.root, {
          workItemId: request.workItemId,
          title: request.title,
          ...(request.summary === undefined ? {} : { summary: request.summary }),
          kind: request.workItemKind,
          ...(request.meta === undefined ? {} : { meta: request.meta }),
          now,
        })
        if (result.state === 'unavailable') return undefined
        if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
        return { state: 'saved' as const, entity: 'work-item' as const, id: result.value.workItemId, workItemKind: result.value.kind, savedAt: result.value.updatedAt }
      }
      if (request.kind === 'discussion-create') {
        const result = addDiscussion(paths.root, {
          discussionId: request.discussionId,
          title: request.title,
          ...(request.summary === undefined ? {} : { summary: request.summary }),
          now,
        })
        if (result.state === 'unavailable') return undefined
        if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
        return { state: 'saved' as const, entity: 'discussion' as const, id: result.value.discussionId, status: result.value.status, savedAt: result.value.updatedAt }
      }
      const result = moveDiscussion(paths.root, { discussionId: request.discussionId, status: request.status, now })
      if (result.state === 'unavailable') return undefined
      if (result.state === 'rejected') return { state: 'rejected' as const, code: result.code, message: result.message }
      return { state: 'saved' as const, entity: 'discussion' as const, id: result.value.discussionId, status: result.value.status, savedAt: result.value.updatedAt }
    },
  }

  /** Figma expert directory (S027/S030/S032): custom experts + user teams. Same device-local
   *  family as the collaboration write — the store needs the data root, which only main holds.
   *  Built-in membership is checked against the generated registry (the only built-in source);
   *  a store `unavailable` collapses to the port's own absent-verdict so the kernel answers its
   *  named denial instead of a fabricated body. */
  const expertDirectoryWiring = {
    expertDirectoryRead: () => {
      const directory = readExpertDirectory(paths.root)
      if (directory.state !== 'read') return undefined
      return { experts: directory.experts, teams: directory.teams, capturedAt: new Date().toISOString() }
    },
    expertDirectoryWrite: (request: ExpertDirectoryWriteRequest) => {
      const outcome = mutateExpertDirectory(
        paths.root,
        request,
        (ref) => EXPERT_REGISTRY.experts.some((expert) => expert.id === ref),
      )
      return outcome.state === 'unavailable' ? undefined : outcome
    },
  }

  /** Figma memory domain (S070): personal memory items + auto-memory settings. Same
   *  device-local family as the expert directory — the store needs the data root, which
   *  only main holds. A store `unavailable` collapses to the port's own absent-verdict so
   *  the kernel answers its named denial instead of a fabricated body. */
  const memoryWiring = {
    memoryStoreRead: () => {
      const store = readMemoryStore(paths.root)
      if (store.state !== 'read') return undefined
      // A16: the proposal ledger rides the same read; an unreadable file is `null`, never [].
      const proposals = readProposals(paths.root)
      const candidates = readMemoryCandidates(paths.root)
      return {
        items: store.items,
        settings: store.settings,
        proposals: proposals.state === 'read' ? proposals.proposals : null,
        candidates: candidates.state === 'read' ? candidates.candidates : null,
        capturedAt: new Date().toISOString(),
      }
    },
    memoryDistillOnTurnComplete: (event: { readonly matterRef: string; readonly goal: string; readonly reply?: string | null }) => {
      distillTurnMemoryCandidates(paths.root, { matterRef: event.matterRef, goalText: event.goal, assistantReply: event.reply ?? null })
    },
    memoryDistillOnTurnCompleteAsync: async (
      event: { readonly matterRef: string; readonly goal: string; readonly reply?: string | null; readonly readReply?: () => Promise<string | null> },
      callBridge?: BridgeCaller,
    ) => {
      let assistantReply = event.reply ?? null
      if (assistantReply === null && typeof event.readReply === 'function') {
        assistantReply = await event.readReply().catch(() => null)
      }
      const invokeModel = callBridge === undefined
        ? undefined
        : createBridgeDistillInvoker({ callBridge, scratchDir: join(paths.root, 'scratch', 'memory-distill') })
      return distillTurnMemoryCandidatesAsync(
        paths.root,
        { matterRef: event.matterRef, goalText: event.goal, assistantReply },
        invokeModel === undefined ? undefined : { invokeModel },
      )
    },
    memoryStoreWrite: (request: MemoryWriteRequest) => {
      let retractedContent: string | null = null
      if (request.kind === 'item-remove' || request.kind === 'candidate-discard') {
        const targetId = request.kind === 'item-remove' ? request.memoryId : request.candidateId
        const itemsSnap = readMemoryStore(paths.root)
        if (itemsSnap.state === 'read') {
          retractedContent = itemsSnap.items.find((item) => item.memoryId === targetId)?.content ?? null
        }
        if (retractedContent === null) {
          const candsSnap = readMemoryCandidates(paths.root)
          if (candsSnap.state === 'read') {
            retractedContent = candsSnap.candidates.find((c) => c.candidateId === targetId)?.content ?? null
          }
        }
      }
      const outcome = mutateMemoryStore(paths.root, request)
      if (outcome.state === 'unavailable') return undefined
      if (outcome.state === 'saved' && retractedContent !== null && retractedContent.trim() !== '') {
        const candidateDirs = new Set<string>()
        const activeWs = options?.resolveActiveWorkspaceDir?.()
        if (typeof activeWs === 'string' && activeWs.trim() !== '') candidateDirs.add(activeWs.trim())
        try {
          const pathsFile = join(paths.root, DATA_FILES.matterLinksWorkspacePaths)
          if (existsSync(pathsFile)) {
            const parsed: unknown = JSON.parse(readFileSync(pathsFile, 'utf8'))
            if (isRecord(parsed)) {
              for (const val of Object.values(parsed)) {
                if (typeof val === 'string' && val.trim() !== '') candidateDirs.add(val.trim())
              }
            }
          }
        } catch { /* ignore unreadable workspace-paths */ }
        try {
          const metaFile = join(paths.root, DATA_FILES.preferencesWorkspaceMeta)
          if (existsSync(metaFile)) {
            const parsed: unknown = JSON.parse(readFileSync(metaFile, 'utf8'))
            if (isRecord(parsed) && Array.isArray(parsed.entries)) {
              for (const entry of parsed.entries) {
                if (isRecord(entry) && typeof entry.path === 'string' && entry.path.trim() !== '') {
                  candidateDirs.add(entry.path.trim())
                }
              }
            }
          }
        } catch { /* ignore unreadable workspace-meta */ }
        for (const wsDir of candidateDirs) {
          try {
            retractRuleFromWorkspaceMemoryMd(wsDir, retractedContent)
          } catch { /* best-effort workspace MEMORY.md scrub */ }
        }
      }
      return outcome
    },
  }

  /** Figma review domain (S023): review reports + findings. Same device-local family —
   *  the store needs the data root, which only main holds. A store `unavailable`
   *  collapses to the port's own absent-verdict so the kernel answers its named denial
   *  instead of a fabricated body. */
  const readReviews = () => {
    if (options?.lifecycle !== undefined) recoverReviewLifecycle(paths.root, options.lifecycle)
    return readReviewStore(paths.root)
  }
  const reviewWiring = {
    reviewStoreRead: () => {
      const store = readReviews()
      if (store.state !== 'read') return undefined
      return { reports: store.reports, findings: store.findings, capturedAt: store.capturedAt }
    },
    reviewStoreWrite: (request: ReviewWriteRequest) => {
      const outcome = mutateReviewStore(paths.root, request, options?.lifecycle)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
    reviews: () => {
      const store = readReviews()
      return store.state === 'read'
        ? { state: 'read' as const, capturedAt: store.capturedAt, reports: store.reports, findings: store.findings }
        : { state: 'unavailable' as const, code: 'review-store-unavailable', reports: [], findings: [] }
    },
  }

  /** Figma knowledge-graph domain (S042, DB-9): the merged projection reads business
   *  stores plus expert nodes and computed collaboration edges; writes go to the
   *  business stores only. Same device-local family — a corrupt store answers
   *  `unavailable` rather than a half-populated graph. */
  const graphWiring = {
    knowledgeGraphRead: () => readKnowledgeGraphProjection(paths.root),
    knowledgeGraphWrite: (request: GraphWriteRequest) => {
      const outcome = mutateGraphStore(paths.root, request)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
  }

  let wecomPortGetter: () => number | null = () => null
  const bindInboxWebhookPort = (getter: () => number | null): void => {
    wecomPortGetter = getter
  }

  /** Figma inbox-channel domain (S051/S052): channel configuration and wake policy.
   *  Same device-local family — credential VALUES stay in the instance-credential
   *  store; this file carries only the credentialsRef name. */
  const inboxWiring = {
    inboxChannelsStoreRead: () => {
      const store = readInboxChannels(paths.root)
      if (store.state !== 'read') return undefined
      const webhookPort = wecomPortGetter()
      // A13 + E2E-07: file-source channels carry their drop directory and WeCom webhook
      // channels carry their loopback callback endpoint. Derived at read time — never persisted.
      return {
        channels: store.channels.map((channel) => ({
          ...channel,
          dropDirectory: channel.source === 'file' ? inboxDropDir(paths.root, channel.channelId) : null,
          webhookEndpoint: (channel.type === 'wecom' || channel.type === 'dingtalk') && channel.wakePolicy.mode === 'webhook' && webhookPort !== null
            ? `http://127.0.0.1:${String(webhookPort)}/${channel.type}/${channel.channelId}`
            : null,
          // S054: only a boolean crosses the wire — the armed principal id never enters a read.
          remoteApprovalArmed: channel.source === 'platform' && armedRemoteApprovers(channel.channelId).length > 0,
        })),
        capturedAt: store.capturedAt,
      }
    },
    inboxChannelsStoreWrite: (request: InboxChannelWriteRequest) => {
      const outcome = mutateInboxChannels(paths.root, request)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
  }

  /** Figma billing domain (S064/S066): local-estimate records + editable price book.
   *  Aggregation reads the device-local usage ledgers (flow runs, review reports,
   *  outcome evaluations, playbook runs) — an estimate, never vendor billing. */
  const billingWiring = {
    billingStoreRead: () => {
      const store = readBillingStore(paths.root)
      return store.state === 'read' ? store : undefined
    },
    billingStoreWrite: (request: BillingWriteRequest) => {
      const outcome = mutateBillingStore(paths.root, request)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
  }

  /** Figma workspace-rules domain (帧 17): workspace-scoped convention rules with
   *  append-only versions. Same device-local family — a store `unavailable` collapses
   *  to the port's own absent-verdict so the kernel answers its named denial. */
  const workspaceRulesWiring = {
    workspaceRulesStoreRead: () => {
      const store = readWorkspaceRules(paths.root)
      if (store.state !== 'read') return undefined
      return { rules: store.rules, capturedAt: store.capturedAt }
    },
    workspaceRulesStoreWrite: (request: WorkspaceRuleWriteRequest) => {
      const outcome = mutateWorkspaceRules(paths.root, request)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
  }

  const readMobileBridgeStatus = () => mobileBridge.status()
  const repoWikiStore = createRepoWikiStore(paths.root)
  const readRepoWikiProjects = (): readonly RepoWikiProjectSummary[] => {
    const snap = repoWikiStore.read()
    return snap.state === 'read' ? snap.projects : []
  }
  const createRepoWikiGenerate = (
    listWorkspaces: () => Promise<WorkspaceListStatus> | WorkspaceListStatus,
  ) => async (request: RepoWikiGenerateRequest): Promise<RepoWikiGenerateOutcome> => {
    const list = await listWorkspaces()
    if (list.state !== 'read') return { state: 'refused', code: 'workspace-not-found' }
    const entry = list.entries.find((item) => item.workspaceId === request.workspaceId)
    if (entry === undefined) return { state: 'refused', code: 'workspace-not-found' }
    if (!adoptablePath(entry.path)) return { state: 'refused', code: 'workspace-path-not-adoptable' }
    return repoWikiStore.generate({ workspaceId: entry.workspaceId, title: entry.title, repoRoot: entry.path })
  }
  return { knowledgeWiring, collaborationWiring, expertDirectoryWiring, memoryWiring, reviewWiring, graphWiring, inboxWiring, bindInboxWebhookPort, billingWiring, workspaceRulesWiring, sourcePickWiring, bindMobileApprovalPorts, revokeMobileBridge, readMobileBridgeStatus, readRepoWikiProjects, createRepoWikiGenerate }
}

export function buildLocalSkillsRoster(paths: SagePaths) {
  const extSkills = readExtensionsUserLayer(paths).entries.skills
  // ADR-0517 D3 / W9-B-2: a declaration row is invocable only while its skill body
  // exists under the runtime-discovered root; receipts without bodies stay out.
  const userSkillRows = extSkills.state === 'read'
    ? extSkills.items
      .filter((s) => skillBodyExists(paths.harnessHome, s.id))
      .map((s) => ({ name: s.id, displayName: s.displayName, description: s.displayName, source: 'user' as const, provider: 'local', userInvocable: true, modelInvocable: true }))
    : []
  const bundleSkillNames = [
    ...new Set([
      ...Object.keys(SKILL_SOP_BRIEFS),
      ...Object.values(EXPERT_PRESET_BUNDLES).flatMap((b) => b.coreSkills),
    ]),
  ]
  const bundleRows = bundleSkillNames.map((name) => {
    const brief = SKILL_SOP_BRIEFS[name]
    const displayName = brief?.title ?? SKILL_DISPLAY_TITLES[name] ?? null
    return {
      name,
      ...(displayName === null ? {} : { displayName }),
      description: brief?.summary ?? '垂类跨境电商专家核心技能',
      source: 'preset' as const,
      provider: 'sage-overseas',
      userInvocable: true,
      modelInvocable: true,
    }
  })
  const seen = new Set(userSkillRows.map((r) => r.name))
  return [...userSkillRows, ...bundleRows.filter((b) => !seen.has(b.name))]
}
