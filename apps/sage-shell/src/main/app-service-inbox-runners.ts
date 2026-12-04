/** Inbox local-system runners, extracted from `app-service.ts` for its line-count contract
 *  (matter-rehydrate-port.spec.ts <2000). Same admission ports and wire bodies — the
 *  factory only relocates the assembly. `SageAppServiceOptions` stays owned by
 *  `app-service.ts`; this module imports it as a type only. */
import { randomUUID } from 'node:crypto'

import { serviceJson } from '../appservice/errors.js'
import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'
import type { InboxChannelWriteRequest } from '../appservice/contracts.js'
import type { InboxMessageWriteRequest } from '../appservice/contracts.js'
import type { InboxChannelRecord, InboxChannelWriteOutcome } from './inbox/inbox-channel-store.js'
import type { InboxMessageRead, InboxMessageWriteOutcome } from './inbox/inbox-message-store.js'
import { isInboxChannelWriteOutcome, isInboxMessageWriteOutcome } from './app-service-verdicts.js'
import type { SageAppServiceOptions } from './app-service.js'

export function createInboxChannelsReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<{ readonly state: 'read', readonly channels: readonly InboxChannelRecord[], readonly capturedAt: string }>({
      correlation,
      unavailableCode: 'inbox-channels-unavailable',
      validatesReadValue: (value): value is { readonly state: 'read', readonly channels: readonly InboxChannelRecord[], readonly capturedAt: string } =>
        value !== null && typeof value === 'object' && !Array.isArray(value)
        && (value as Record<string, unknown>).state === 'read'
        && Array.isArray((value as Record<string, unknown>).channels)
        && typeof (value as Record<string, unknown>).capturedAt === 'string',
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const store = options.inboxChannelsStoreRead?.()
          if (store === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          // The wire contract carries state:'read' explicitly — the renderer parser refuses a
          // bare {channels, capturedAt} body, same convention as every sibling local-system read.
          return { state: 'allowed' as const, value: { state: 'read' as const, ...store } }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

export function createInboxChannelsWriteRunner(options: SageAppServiceOptions): (request: InboxChannelWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<InboxChannelWriteOutcome>({
      correlation,
      unavailableCode: 'inbox-channels-unavailable',
      validatesWriteValue: isInboxChannelWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.inboxChannelsStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}


export function createInboxMessagesReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<InboxMessageRead>({
      correlation,
      unavailableCode: 'inbox-messages-unavailable',
      validatesReadValue: (value): value is InboxMessageRead =>
        value !== null && typeof value === 'object' && !Array.isArray(value)
        && ((value as Record<string, unknown>).state === 'read'
          || (value as Record<string, unknown>).state === 'unavailable'),
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const store = options.inboxMessagesStoreRead?.()
          if (store === undefined || store.state !== 'read' || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: store }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

export function createInboxMessagesWriteRunner(options: SageAppServiceOptions): (request: InboxMessageWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<InboxMessageWriteOutcome>({
      correlation,
      unavailableCode: 'inbox-messages-unavailable',
      validatesWriteValue: isInboxMessageWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.inboxMessagesStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}
