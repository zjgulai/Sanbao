/** T02 local-system admission: one device-local read (runtime status enum, auth status, requested
 *  theme/density). Unlike a projection read this binds no matter or session — the request-scoped
 *  caller plus a ready, uncontaminated frame with an unmoved generation are the whole authority.
 *  Every step fails closed, and the post-read freshness re-check discards a torn read instead of
 *  presenting it as authoritative. */

export interface LocalSystemReadPorts {
  readonly verifyCaller: () => Promise<
    | { readonly state: 'allowed', readonly value: { readonly bindingRef: string } }
    | { readonly state: 'unavailable' }
  >
  readonly verifyFrame: () => Promise<
    | { readonly state: 'allowed', readonly value: { readonly frameGeneration: number } }
    | { readonly state: 'unavailable' }
  >
  readonly read: (frameGeneration: number) => Promise<
    | { readonly state: 'allowed', readonly value: unknown }
    | { readonly state: 'unavailable' }
  >
  readonly checkPostReadFreshness: (frameGeneration: number) => Promise<
    | { readonly state: 'allowed' }
    | { readonly state: 'stale' }
    | { readonly state: 'unavailable' }
  >
}

export type LocalSystemUnavailableCode = 'bootstrap-unavailable' | 'device-preferences-unavailable' | 'settings-unavailable' | 'extensions-store-unavailable' | 'knowledge-store-unavailable' | 'repo-wiki-store-unavailable' | 'collaboration-store-unavailable' | 'acceptance-store-unavailable' | 'notification-store-unavailable' | 'automation-store-unavailable' | 'domain-store-unavailable' | 'diagnostics-unavailable' | 'attention-unavailable' | 'artifact-versions-unavailable' | 'expert-directory-store-unavailable' | 'memory-store-unavailable' | 'review-store-unavailable' | 'knowledge-graph-unavailable' | 'inbox-channels-unavailable' | 'inbox-messages-unavailable' | 'billing-unavailable' | 'approval-grants-unavailable' | 'workspace-rules-unavailable' | 'workspace-pick-unavailable' | 'plugin-catalog-unavailable' | 'plugin-install-unavailable' | 'mcp-store-unavailable' | 'attachment-thumbnail-unavailable' | 'import-source-pick-unavailable' | 'skill-source-pick-unavailable' | 'excel-diff-unavailable' | 'commerce-stores-unavailable' | 'storefront-draft-unavailable'

export type LocalSystemReadResult<T> =
  | { readonly state: 'read', readonly correlation: string, readonly value: T }
  | {
      readonly state: 'unavailable'
      readonly code: LocalSystemUnavailableCode
      readonly stage: 'local-system'
      readonly retryable: true
      readonly correlation: string
    }

export async function admitLocalSystemRead<T>(input: {
  readonly correlation: string
  readonly ports: LocalSystemReadPorts
  readonly validatesReadValue: (value: unknown) => value is T
  readonly unavailableCode?: LocalSystemUnavailableCode
}): Promise<LocalSystemReadResult<T>> {
  const unavailable = (): LocalSystemReadResult<T> => ({
    state: 'unavailable',
    code: input.unavailableCode ?? 'bootstrap-unavailable',
    stage: 'local-system',
    retryable: true,
    correlation: input.correlation,
  })
  try {
    const caller = await input.ports.verifyCaller()
    if (caller.state !== 'allowed' || caller.value.bindingRef !== input.correlation) return unavailable()
    const frame = await input.ports.verifyFrame()
    if (frame.state !== 'allowed') return unavailable()
    const read = await input.ports.read(frame.value.frameGeneration)
    if (read.state !== 'allowed') return unavailable()
    const freshness = await input.ports.checkPostReadFreshness(frame.value.frameGeneration)
    if (freshness.state !== 'allowed') return unavailable()
    if (!input.validatesReadValue(read.value)) return unavailable()
    return { state: 'read', correlation: input.correlation, value: read.value }
  } catch {
    return unavailable()
  }
}

/** The write half of the same admission family — a device-local save
 *  (the settings families) binds no matter or session either. Caller + ready, uncontaminated
 *  frame with a generation that is re-checked AFTER the write decide whether the receipt may be
 *  presented; a torn or moved write is discarded, never confirmed. */
export interface LocalSystemWritePorts {
  readonly verifyCaller: () => Promise<
    | { readonly state: 'allowed', readonly value: { readonly bindingRef: string } }
    | { readonly state: 'unavailable' }
  >
  readonly verifyFrame: () => Promise<
    | { readonly state: 'allowed', readonly value: { readonly frameGeneration: number } }
    | { readonly state: 'unavailable' }
  >
  readonly write: (frameGeneration: number) => Promise<
    | { readonly state: 'allowed', readonly value: unknown }
    | { readonly state: 'unavailable' }
  >
  readonly checkPostWriteFreshness: (frameGeneration: number) => Promise<
    | { readonly state: 'allowed' }
    | { readonly state: 'stale' }
    | { readonly state: 'unavailable' }
  >
}

export type LocalSystemWriteResult<T> =
  | { readonly state: 'saved', readonly correlation: string, readonly value: T }
  | {
      readonly state: 'unavailable'
      readonly code: LocalSystemUnavailableCode
      readonly stage: 'local-system'
      readonly retryable: true
      readonly correlation: string
    }

export async function admitLocalSystemWrite<T>(input: {
  readonly correlation: string
  readonly ports: LocalSystemWritePorts
  readonly validatesWriteValue: (value: unknown) => value is T
  readonly unavailableCode?: LocalSystemUnavailableCode
}): Promise<LocalSystemWriteResult<T>> {
  const unavailable = (): LocalSystemWriteResult<T> => ({
    state: 'unavailable',
    code: input.unavailableCode ?? 'bootstrap-unavailable',
    stage: 'local-system',
    retryable: true,
    correlation: input.correlation,
  })
  try {
    const caller = await input.ports.verifyCaller()
    if (caller.state !== 'allowed' || caller.value.bindingRef !== input.correlation) return unavailable()
    const frame = await input.ports.verifyFrame()
    if (frame.state !== 'allowed') return unavailable()
    const written = await input.ports.write(frame.value.frameGeneration)
    if (written.state !== 'allowed') return unavailable()
    const freshness = await input.ports.checkPostWriteFreshness(frame.value.frameGeneration)
    if (freshness.state !== 'allowed') return unavailable()
    if (!input.validatesWriteValue(written.value)) return unavailable()
    return { state: 'saved', correlation: input.correlation, value: written.value }
  } catch {
    return unavailable()
  }
}
