/**
 * Wave F1 (ADR-0698): Matter admin, matter list projection, inbox message ledger, and
 * run monitor wiring extracted from `src/main/index.ts` into `main/matter/`.
 * Delegates all persistence to existing store modules (`DATA_FILE_WRITERS` untouched).
 */
import { join } from 'node:path'

import type { WorkspaceListStatus } from '../../appservice/contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { SagePaths } from '../../profile/paths.js'
import { readInboxChannels } from '../inbox/inbox-channel-store.js'
import { mutateInboxMessages, readInboxMessages } from '../inbox/inbox-message-store.js'
import { shapeRunMonitor } from '../observability/run-monitor.js'
import type { RunTelemetry } from '../observability/run-telemetry.js'
import type { SessionContextBindingsStore } from '../session/context-bindings-store.js'
import type { SessionChannel } from '../session/session-channel.js'
import type { DraftStore } from './draft-store.js'
import type { MatterLinkStore } from './matter-workspace-links.js'
import { createMatterAdmin, matterTerminalOf } from './matter-admin.js'
import { createMatterList, matterExpertIdsOf, matterWorkspaceOf } from './matter-list.js'

export function createMainMatterAndInboxProjectionWiring<TRunLogs, TRename>(input: {
  readonly paths: SagePaths
  readonly drafts: DraftStore
  readonly signedIn: () => boolean
  readonly activeMatterId: () => string | null
  readonly matterLinks: MatterLinkStore
  readonly lastWorkspaceFold: () => WorkspaceListStatus | undefined
  readonly pendingCount: (matterRef: string) => number
  readonly acceptanceCandidateCount: (matterRef: string) => number
  readonly sessionContextBindings: SessionContextBindingsStore
  readonly refreshBadge: (count: number | null) => void
  readonly replyMessage: (request: Parameters<typeof mutateInboxMessages>[1]) => Promise<import('../inbox/inbox-message-store.js').InboxMessageWriteOutcome> | undefined
  readonly scopedMatterRef: () => string
  readonly sessionChannel: Pick<SessionChannel, 'read'>
  readonly telemetry: RunTelemetry
  readonly runLogs: TRunLogs
  readonly renameMatterSession: TRename
}) {
  let matterListRef: ReturnType<typeof createMatterList> | undefined
  const matterAdmin = createMatterAdmin({
    filePath: join(input.paths.root, DATA_FILES.mattersAdmin),
    now: () => new Date().toISOString(),
    knownMatter: (matterRef) => matterListRef?.derive().items.some((item) => item.matterRef === matterRef) ?? false,
    renameMatter: ({ matterRef, title }) => input.drafts.renameConvertedMatter(matterRef, title, input.signedIn()),
  })
  const matterList = createMatterList({
    activeMatterRef: input.activeMatterId,
    listDraftFacts: () => {
      const gate = input.drafts.list(input.signedIn())
      if (gate.state !== 'ready') {
        return { state: 'unavailable' as const, code: gate.state === 'locked' ? 'matter-list-locked' : 'matter-list-unreadable' }
      }
      const facts = []
      for (const draft of gate.drafts) {
        const attempt = draft.attempt ?? null
        if (draft.status !== 'converted' && attempt === null) continue
        facts.push({
          draftId: draft.draftId,
          matterRef: draft.matterRef,
          title: draft.fields.goal,
          attempt: attempt === null ? null : { correlation: attempt.correlation, state: attempt.state },
          updatedAt: draft.updatedAt,
        })
      }
      return { state: 'ready' as const, facts }
    },
    workspaceOf: matterWorkspaceOf((matterRef) => input.matterLinks.defaultOf(matterRef), input.lastWorkspaceFold),
    pendingCount: input.pendingCount,
    acceptanceCandidateCount: input.acceptanceCandidateCount,
    archivedOf: (matterRef) => matterAdmin.isArchived(matterRef),
    pinnedOf: (matterRef) => matterAdmin.isPinned(matterRef),
    readAtOf: (matterRef) => matterAdmin.readAtOf(matterRef),
    expertIdsOf: (matterRef) => matterExpertIdsOf(input.paths.root, input.sessionContextBindings, matterRef),
    terminalOf: (matterRef) => matterTerminalOf(matterAdmin, matterRef),
    inboxOf: (matterRef) => {
      const read = readInboxMessages(input.paths.root)
      if (read.state !== 'read') return null
      const linked = read.messages
        .filter((message) => message.matterRef === matterRef)
        .sort((left, right) => (left.receivedAt < right.receivedAt ? 1 : left.receivedAt > right.receivedAt ? -1 : 0))[0]
      if (linked === undefined) return null
      return {
        source: { channelType: linked.channelType, channelId: linked.channelId, senderName: linked.senderName },
        assignee: linked.assignee,
        delegate: linked.delegatedFrom,
        handoverNote: linked.handoverNote,
      }
    },
  })
  matterListRef = matterList
  const matterListWiring = {
    matterList: () => {
      const state = matterList.derive()
      input.refreshBadge(state.state === 'read' ? state.counts.action : null)
      return state
    },
  }
  const inboxMessageDeps = {
    knownChannel: (channelId: string) => {
      const channels = readInboxChannels(input.paths.root)
      if (channels.state !== 'read') return null
      return channels.channels.find((channel) => channel.channelId === channelId)?.type ?? null
    },
    knownMatter: (matterRef: string) => matterList.derive().items.some((item) => item.matterRef === matterRef),
  }
  const inboxMessagesWiring = {
    inboxMessagesStoreRead: () => {
      const store = readInboxMessages(input.paths.root)
      return store.state === 'read' ? store : undefined
    },
    inboxMessagesStoreWrite: (request: Parameters<typeof mutateInboxMessages>[1]) => {
      if (request.kind === 'message-reply') {
        const delegated = input.replyMessage(request)
        if (delegated !== undefined) return delegated
      }
      const outcome = mutateInboxMessages(input.paths.root, request, inboxMessageDeps)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
  }
  const monitorWiring = {
    runMonitor: async () => {
      const matterRef = input.scopedMatterRef()
      const status = await input.sessionChannel.read({ matterRef })
      return shapeRunMonitor(matterRef, status, input.telemetry.factsFor(matterRef, status))
    },
    runLogRead: input.runLogs,
  }
  const matterAdminWiring = {
    matterAdmin: matterAdmin.list,
    matterAdminArchive: matterAdmin.archive,
    matterAdminRestore: matterAdmin.restore,
    matterAdminBatch: matterAdmin.batch,
    matterAdminRename: input.renameMatterSession,
  }
  return { matterAdmin, matterList, matterListWiring, inboxMessageDeps, inboxMessagesWiring, monitorWiring, matterAdminWiring }
}
