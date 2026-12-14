import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { admitAuthLifecycle } from '../src/appservice/auth-lifecycle-admission.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import {
  installSageCallerGate,
  SAGE_CALLER_PROOF_HEADER,
  type CallerGateBeforeRequestDetails,
  type CallerGateBeforeSendHeadersDetails,
  type CallerGateFrameLike,
  type CallerGateSessionLike,
  type CallerGateWebContentsLike,
  type CallerGateWindowLike,
} from '../src/main/shell/caller-gate.js'
import { FramePolicy } from '../src/main/shell/frame-policy.js'

const readyFrame = (): FramePolicy => {
  const policy = new FramePolicy({ onContamination: () => {} })
  policy.ownedNavigationIntent('dsh-app://app/index.html')
  policy.onNavigationCommitted({ isMainFrame: true, url: 'dsh-app://app/index.html', singleFrameTree: true })
  return policy
}

describe('E2E-14: 0 violations, complete CB1 & placeholder closure', () => {
  it('admits GET /.sage/login & POST /.sage/logout only with valid caller and ready uncontaminated frame (works signed-out)', async () => {
    const unready = new FramePolicy({ onContamination: () => {} })
    const startLogin = vi.fn(async () => ({ ok: true as const, displayName: 'Tester' }))
    const signOut = vi.fn()
    const baseOpts = {
      viewState: null,
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out', displayName: null }),
        signOut,
        identitySession: () => null,
        refreshMaterial: () => null,
      } as never,
      adapter: { startLogin } as never,
    }

    const noCaller = createSageAppServiceProviders({
      ...baseOpts,
      callerBinding: null,
      framePolicySnapshot: () => readyFrame().snapshot(),
    })
    expect(await (await noCaller.login()).json()).toMatchObject({ code: 'auth-lifecycle-unavailable', stage: 'auth-lifecycle' })
    expect(await (await noCaller.logout()).json()).toMatchObject({ code: 'auth-lifecycle-unavailable', stage: 'auth-lifecycle' })

    const unreadyService = createSageAppServiceProviders({
      ...baseOpts,
      callerBinding: { correlation: 'corr-1' },
      framePolicySnapshot: () => unready.snapshot(),
    })
    expect(await (await unreadyService.login()).json()).toMatchObject({ code: 'auth-lifecycle-unavailable', stage: 'auth-lifecycle' })

    const contaminated = readyFrame()
    contaminated.onFrameCreated(false)
    const contaminatedService = createSageAppServiceProviders({
      ...baseOpts,
      callerBinding: { correlation: 'corr-2' },
      framePolicySnapshot: () => contaminated.snapshot(),
    })
    expect(await (await contaminatedService.logout()).json()).toMatchObject({ code: 'auth-lifecycle-unavailable', stage: 'auth-lifecycle' })
    expect(startLogin).not.toHaveBeenCalled()
    expect(signOut).not.toHaveBeenCalled()

    const cleanService = createSageAppServiceProviders({
      ...baseOpts,
      callerBinding: { correlation: 'corr-3', frameGeneration: 1, sessionRef: null, readPolicyBound: true },
      framePolicySnapshot: () => readyFrame().snapshot(),
    })
    expect(await (await cleanService.login()).json()).toMatchObject({ auth: 'signed-in', displayName: 'Tester' })
    expect(await (await cleanService.logout()).json()).toEqual({ auth: 'signed-out' })
    expect(startLogin).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('admitAuthLifecycle verifies caller correlation equality & frame allowance', async () => {
    const mismatch = await admitAuthLifecycle({
      operation: 'auth.login',
      correlation: 'expected',
      ports: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: 'other' } }),
        verifyFrame: async () => ({ state: 'allowed', value: { frameGeneration: 1 } }),
      },
    })
    expect(mismatch).toMatchObject({ state: 'unavailable', code: 'auth-lifecycle-unavailable', stage: 'auth-lifecycle' })

    const allowed = await admitAuthLifecycle({
      operation: 'auth.logout',
      correlation: 'expected',
      ports: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: 'expected' } }),
        verifyFrame: async () => ({ state: 'allowed', value: { frameGeneration: 2 } }),
      },
    })
    expect(allowed).toEqual({ state: 'admitted', correlation: 'expected', frameGeneration: 2 })
  })

  it('prepareEditDraftCreate enforces admitSessionCorePrecheck(edit-drafts.create) before calling editDraftPrepareCreate', async () => {
    const editDraftPrepareCreate = vi.fn()
    const service = createUnavailableFirstService(null, {
      protectedEffectPorts: {
        resolveIdentityPolicy: async () => ({ state: 'denied' }),
      },
      editDraftPrepareCreate,
    })
    const res = await service.prepareEditDraftCreate({ referenceId: 'ref-1', matterRef: 'matter-1' })
    expect(res).toBeInstanceOf(Response)
    expect(await (res as Response).json()).toMatchObject({ state: 'refused' })
    expect(editDraftPrepareCreate).not.toHaveBeenCalled()
  })

  it('savePlaybook/updatePlaybook/deletePlaybook fail closed via authLifecyclePorts when matter is inactive & frame unready', async () => {
    const playbookSave = vi.fn()
    const playbookUpdate = vi.fn()
    const playbookDelete = vi.fn()
    const unready = new FramePolicy({ onContamination: () => {} })
    const providers = createSageAppServiceProviders({
      viewState: null,
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out', displayName: null }),
        signOut: () => undefined,
        identitySession: () => null,
        refreshMaterial: () => null,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'stub' }) } as never,
      callerBinding: { correlation: 'pb-caller' },
      framePolicySnapshot: () => unready.snapshot(),
      playbookSave,
      playbookUpdate,
      playbookDelete,
    })

    for (const call of [
      () => providers.savePlaybook({ action: 'save', name: 'A', steps: [{ instruction: 's' }] }),
      () => providers.updatePlaybook({ action: 'update', playbookRef: 'pb-1', name: 'B', steps: [{ instruction: 's' }] }),
      () => providers.deletePlaybook({ action: 'delete', playbookRef: 'pb-1' }),
    ]) {
      const resp = await call()
      expect(await resp.json()).toEqual({ state: 'refused', code: 'auth-lifecycle-unavailable' })
    }
    expect(playbookSave).not.toHaveBeenCalled()
    expect(playbookUpdate).not.toHaveBeenCalled()
    expect(playbookDelete).not.toHaveBeenCalled()
  })

  it('enforces CallerBinding readPolicyBound & sessionRef consistency in production read runner', async () => {
    const sessionVault = {
      status: () => 'signed-in',
      snapshot: () => ({ status: 'signed-in', displayName: 'Reader' }),
      signOut: () => undefined,
      identitySession: () => ({ sessionRef: 'sess-real' }),
      refreshMaterial: () => null,
    }
    const providers = createSageAppServiceProviders({
      viewState: null,
      vault: sessionVault as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'stub' }) } as never,
      callerBinding: { correlation: 'cb1-test', frameGeneration: 1, sessionRef: 'sess-other', readPolicyBound: false },
      activeMatterContext: {
        snapshot: () => null,
        projection: () => null,
        contextGeneration: () => 0,
      } as never,
      framePolicySnapshot: () => readyFrame().snapshot(),
    })
    const res = await providers.runProjectionRead!(
      { operation: 'state.read', candidate: { kind: 'collection', collection: 'state' } },
      async () => new Response('should-not-run'),
    )
    expect(res.state).toBe('unavailable')
  })

  it('pins route-authority-matrix.json at zero violations & complete CB1', () => {
    const matrix = JSON.parse(
      readFileSync(new URL('../src/appservice/route-authority-matrix.json', import.meta.url), 'utf8'),
    ) as {
      callerBindings: { CB1: { status: string; missing: string[]; checks: string[] } }
      routes: Array<{ path: string; currentAuthority: { status: string } }>
    }
    expect(matrix.callerBindings.CB1.status).toBe('complete')
    expect(matrix.callerBindings.CB1.missing).toEqual([])
    expect(matrix.callerBindings.CB1.checks).toHaveLength(6)
    expect(matrix.routes.filter((r) => r.currentAuthority.status === 'violation')).toEqual([])
  })

  it('installSageCallerGate admits only expected live main-frame xhr, issues single-use nonce proof, strips spoofs, and cancels untrusted callers', () => {
    let beforeRequest: ((details: CallerGateBeforeRequestDetails, cb: (r: { cancel?: boolean }) => void) => void) | null = null
    let beforeSendHeaders: ((details: CallerGateBeforeSendHeadersDetails, cb: (r: { requestHeaders?: Record<string, string> }) => void) => void) | null = null
    const targetSession: CallerGateSessionLike = {
      webRequest: {
        onBeforeRequest(filterOrNull: { urls: string[] } | null, listener?: (details: CallerGateBeforeRequestDetails, cb: (r: { cancel?: boolean }) => void) => void) {
          beforeRequest = filterOrNull === null ? null : (listener ?? null)
        },
        onBeforeSendHeaders(filterOrNull: { urls: string[] } | null, listener?: (details: CallerGateBeforeSendHeadersDetails, cb: (r: { requestHeaders?: Record<string, string> }) => void) => void) {
          beforeSendHeaders = filterOrNull === null ? null : (listener ?? null)
        },
      },
    }

    const createFrame = (overrides: Partial<CallerGateFrameLike> = {}): CallerGateFrameLike => {
      const frame: CallerGateFrameLike = {
        origin: 'dsh-app://app',
        detached: false,
        parent: null,
        top: undefined,
        isDestroyed: () => false,
        ...overrides,
      }
      return { ...frame, top: overrides.top === undefined ? frame : overrides.top }
    }

    const mainFrame: CallerGateFrameLike = {
      origin: 'dsh-app://app',
      detached: false,
      parent: null,
      get top() { return mainFrame },
      isDestroyed: () => false,
    }
    const expectedContents: CallerGateWebContentsLike = {
      id: 101,
      session: targetSession,
      mainFrame,
      isDestroyed: () => false,
    }
    const expectedWindow: CallerGateWindowLike = {
      webContents: expectedContents,
      isDestroyed: () => false,
    }

    const panelMainFrame: CallerGateFrameLike = {
      origin: 'dsh-app://app',
      detached: false,
      parent: null,
      get top() { return panelMainFrame },
      isDestroyed: () => false,
    }
    const panelContents: CallerGateWebContentsLike = {
      id: 303,
      session: targetSession,
      mainFrame: panelMainFrame,
      isDestroyed: () => false,
    }
    const panelWindow: CallerGateWindowLike = {
      webContents: panelContents,
      isDestroyed: () => false,
    }

    let nowMs = 1_000
    let nonceSeq = 0
    const gate = installSageCallerGate(targetSession, () => expectedWindow, {
      now: () => nowMs,
      ttlMs: 5_000,
      mintNonce: () => `nonce-${++nonceSeq}`,
      getAdditionalWindows: () => [panelWindow],
    })
    expect(beforeRequest).not.toBeNull()
    expect(beforeSendHeaders).not.toBeNull()

    // Non-/.sage/* passes through untouched.
    let beforeDecision: { cancel?: boolean } = {}
    beforeRequest!({ id: 1, url: 'dsh-app://app/index.html', resourceType: 'mainFrame' }, (res) => { beforeDecision = res })
    expect(beforeDecision).toEqual({})

    // Trusted main-frame xhr GET & POST pass, strip spoofed header, emit single-use nonce proof.
    for (const [id, url, expectedNonce] of [
      [2, 'dsh-app://app/.sage/state', 'nonce-1'],
      [3, 'dsh-app://app/.sage/actions', 'nonce-2'],
    ] as const) {
      let reqRes: { cancel?: boolean } = {}
      beforeRequest!({
        id,
        url,
        webContentsId: 101,
        webContents: expectedContents,
        frame: mainFrame,
        resourceType: 'xhr',
      }, (res) => { reqRes = res })
      expect(reqRes).toEqual({})

      let hdrRes: { requestHeaders?: Record<string, string> } = {}
      beforeSendHeaders!({
        id,
        url,
        requestHeaders: { [SAGE_CALLER_PROOF_HEADER]: 'spoofed-by-renderer', accept: '*/*' },
      }, (res) => { hdrRes = res })
      expect(hdrRes.requestHeaders).toEqual({
        accept: '*/*',
        [SAGE_CALLER_PROOF_HEADER]: expectedNonce,
      })

      const handledReq = new Request(url, { headers: hdrRes.requestHeaders })
      expect(gate.resolveVerifiedOrigin(handledReq)).toBe('dsh-app://app')
      // Replay of same nonce fails closed.
      expect(gate.resolveVerifiedOrigin(handledReq)).toBeNull()
    }

    // Expired proof fails closed even with matching nonce.
    beforeRequest!({
      id: 4,
      url: 'dsh-app://app/.sage/state',
      webContentsId: 101,
      webContents: expectedContents,
      frame: mainFrame,
      resourceType: 'xhr',
    }, () => {})
    let expHeaders: Record<string, string> | undefined
    beforeSendHeaders!({ id: 4, url: 'dsh-app://app/.sage/state', requestHeaders: {} }, (res) => { expHeaders = res.requestHeaders })
    nowMs += 6_000
    expect(gate.resolveVerifiedOrigin(new Request('dsh-app://app/.sage/state', { headers: expHeaders }))).toBeNull()

    // T-W3-04: the main-created isolated window is admitted by the same per-window frame
    // proof; a window that is not in the allowlist stays cancelled (id 202 below).
    let panelDecision: { cancel?: boolean } = {}
    beforeRequest!({
      id: 5,
      url: 'dsh-app://app/.sage/excel-diff',
      webContentsId: 303,
      webContents: panelContents,
      frame: panelMainFrame,
      resourceType: 'xhr',
    }, (res) => { panelDecision = res })
    expect(panelDecision).toEqual({})
    let panelHeaders: Record<string, string> | undefined
    beforeSendHeaders!({ id: 5, url: 'dsh-app://app/.sage/excel-diff', requestHeaders: {} }, (res) => { panelHeaders = res.requestHeaders })
    expect(panelHeaders).toEqual({ [SAGE_CALLER_PROOF_HEADER]: 'nonce-4' })
    expect(gate.resolveVerifiedOrigin(new Request('dsh-app://app/.sage/excel-diff', { headers: panelHeaders }))).toBe('dsh-app://app')

    // Untrusted callers are cancelled in onBeforeRequest.
    const subframe = createFrame({ parent: mainFrame, top: mainFrame })
    const opaqueFrame = createFrame({ origin: 'null' })
    const otherContents: CallerGateWebContentsLike = {
      id: 202,
      session: targetSession,
      mainFrame: createFrame(),
      isDestroyed: () => false,
    }
    const rejectedCases: CallerGateBeforeRequestDetails[] = [
      { id: 10, url: 'dsh-app://app/.sage/state', webContentsId: 101, webContents: expectedContents, frame: subframe, resourceType: 'xhr' },
      { id: 11, url: 'dsh-app://app/.sage/state', webContentsId: 202, webContents: otherContents, frame: otherContents.mainFrame, resourceType: 'xhr' },
      { id: 12, url: 'dsh-app://app/.sage/state', webContentsId: 101, webContents: expectedContents, frame: opaqueFrame, resourceType: 'image' },
      { id: 13, url: 'dsh-app://app/.sage/state', resourceType: 'other' },
      { id: 14, url: 'dsh-app://app/.sage/state', webContentsId: 101, webContents: expectedContents, frame: mainFrame, resourceType: 'mainFrame' },
    ]
    for (const details of rejectedCases) {
      let cancelRes: { cancel?: boolean } = {}
      beforeRequest!(details, (res) => { cancelRes = res })
      expect(cancelRes).toEqual({ cancel: true })
    }

    gate.dispose()
    expect(beforeRequest).toBeNull()
    expect(beforeSendHeaders).toBeNull()
  })
})
