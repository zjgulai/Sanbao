import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type Classification = 'read-only' | 'local-preference' | 'local-system' | 'protected-effect' | 'personal-cloud' | 'unsupported'

interface RouteAuthorityRow {
  readonly sourceConstant: string
  readonly path: string
  readonly method: 'GET' | 'POST'
  readonly classification: Classification
  readonly policyProfile: string
  readonly operations: readonly string[]
  readonly callerBinding: 'CB1'
  readonly activeContext: string
  readonly providers: readonly string[]
  readonly persistence: string
  readonly runtimeLevel: string
  readonly runCommand: { readonly required: boolean, readonly actual: boolean }
  readonly protectedAdmission?: { readonly required: boolean, readonly actual: boolean }
  readonly sourceReadAdmission?: { readonly required: boolean, readonly actual: boolean }
  readonly contextSelection?: { readonly required: boolean, readonly actual: boolean }
  readonly localSystemAdmission?: { readonly required: boolean, readonly actual: boolean }
  readonly unsupportedOperations: readonly string[]
  readonly currentAuthority: { readonly status: 'compliant' | 'partial' | 'violation' | 'unsupported', readonly mode: string }
}

interface RouteAuthorityMatrix {
  readonly schemaVersion: number
  readonly sourceCommit: string
  readonly denominator: { readonly expected: number, readonly sourcePath: string, readonly constantPattern: string }
  readonly callerBindings: {
    readonly CB1: { readonly status: string, readonly symbol: string, readonly checks: readonly string[], readonly missing: readonly string[] }
  }
  readonly routes: readonly RouteAuthorityRow[]
}

const matrix = JSON.parse(readFileSync(new URL('../src/appservice/route-authority-matrix.json', import.meta.url), 'utf8')) as RouteAuthorityMatrix

describe('route authority truth matrix', () => {
  it('pins the full 105-path denominator (118 method records) and six policy classes', () => {
    expect(matrix.schemaVersion).toBe(1)
    expect(matrix.sourceCommit).toBe('eeff8967190815c7b5018f7d11b748818d487d37')
    expect(matrix.denominator).toEqual({
      expected: 105,
      sourcePath: 'apps/sage-shell/src/appservice/route-skeleton.ts',
      constantPattern: '^const SAGE_.*_PATH',
    })
    // 99 unique paths, 111 method records: twelve local-system routes each carry GET and POST
    // (settings, experts, teams, memory, reviews, knowledge/graph, inbox/channels,
    // inbox/messages, billing, workspace-rules, extensions/mcp, extensions/install); B03 adds
    // the POST-only approval-grants/revoke; the kickoff-plan draft route adds one POST-only
    // protected-effect record; job-read adds one POST-only read-only record; schedule adds one
    // POST-only protected-effect record; extensions/catalog adds one GET-only local-system
    // record; the collaboration write adds one POST-only local-system record; T9 adds the
    // POST-only domain record; BR-65 adds two POST-only local-system pick records
    // (knowledge/import-source-pick, extensions/skill-source-pick); NA-06 adds one POST-only
    // local-system record (diagnostics/open-crash-dumps); WSX-06 adds one POST-only
    // local-system pick record (workspace/pick); CUX-14 adds one POST-only read-only record
    // (session/suggestions); CUX-15 adds one GET-only local-system record (attention); E2E-12
    // adds one POST-only local-system record (knowledge/wiki/generate).
    expect(matrix.routes).toHaveLength(118)
    expect(new Set(matrix.routes.map((route) => route.path)).size).toBe(105)
    expect(new Set(matrix.routes.map((route) => route.sourceConstant)).size).toBe(105)
    expect(Object.fromEntries(['read-only', 'local-preference', 'local-system', 'protected-effect', 'personal-cloud', 'unsupported'].map((classification) => [
      classification,
      matrix.routes.filter((route) => route.classification === classification).length,
    ]))).toEqual({ 'read-only': 18, 'local-preference': 0, 'local-system': 48, 'protected-effect': 50, 'personal-cloud': 2, unsupported: 0 })
  })

  it('records every authority dimension instead of treating route presence as authority', () => {
    for (const route of matrix.routes) {
      expect(route.sourceConstant).toMatch(/^SAGE_[A-Z0-9_]+_PATH$/)
      expect(route.path).toMatch(/^\/\.sage\//)
      expect(['GET', 'POST']).toContain(route.method)
      expect(route.policyProfile).not.toBe('')
      expect(route.operations.length).toBeGreaterThan(0)
      expect(route.callerBinding).toBe('CB1')
      expect(route.activeContext).not.toBe('')
      expect(route.providers.length).toBeGreaterThan(0)
      expect(route.persistence).not.toBe('')
      expect(route.runtimeLevel).not.toBe('')
      expect(typeof route.runCommand.required).toBe('boolean')
      expect(typeof route.runCommand.actual).toBe('boolean')
      expect(route.currentAuthority.mode).not.toBe('')
    }
  })

  it('keeps CB1 complete with all 6 trust dimensions and zero missing items', () => {
    expect(matrix.callerBindings.CB1.status).toBe('complete')
    expect(matrix.callerBindings.CB1.symbol).toBe('verifySageServiceCaller')
    expect(matrix.callerBindings.CB1.checks).toEqual([
      'sage-service-url',
      'origin-required',
      'frame-ready',
      'frame-not-contaminated',
      'active-session',
      'read-policy',
    ])
    expect(matrix.callerBindings.CB1.missing).toEqual([])
  })

  it('records two runCommand routes, forty-four admitted protected routes (including convert, prepare-confirm, kickoff-plan, playbook and edit-drafts/create), two auth-lifecycle routes, one context selection route, and 0 violations', () => {
    const protectedRoutes = matrix.routes.filter((route) => route.classification === 'protected-effect')
    const throughRunCommand = protectedRoutes.filter((route) => route.runCommand.actual)
    const throughProtectedAdmission = protectedRoutes.filter((route) => route.protectedAdmission?.actual === true)
    const throughContextSelection = protectedRoutes.filter((route) => route.contextSelection?.actual === true)
    const bypasses = protectedRoutes.filter((route) => route.currentAuthority.status === 'violation')
    expect(throughRunCommand.map((route) => route.path).sort()).toEqual(['/.sage/actions', '/.sage/draft/convert'])
    expect(throughRunCommand.every((route) => route.currentAuthority.status === 'compliant')).toBe(true)
    expect(throughProtectedAdmission.map((route) => route.path).sort()).toEqual([
      '/.sage/actions/prepare',
      '/.sage/artifacts/close',
      '/.sage/artifacts/fullscreen',
      '/.sage/artifacts/window',
      '/.sage/attachments/adopt',
      '/.sage/attachments/cancel',
      '/.sage/attachments/pick',
      '/.sage/attachments/upload',
      '/.sage/draft/convert',
      '/.sage/draft/create',
      '/.sage/draft/kickoff-plan',
      '/.sage/draft/prepare-confirm',
      '/.sage/draft/reconcile',
      '/.sage/draft/update',
      '/.sage/edit-drafts/create',
      '/.sage/edit-drafts/prepare-writeback',
      '/.sage/edit-drafts/update',
      '/.sage/edit-drafts/writeback',
      '/.sage/excel-diff/confirm',
      '/.sage/external-link',
      '/.sage/feedback',
      '/.sage/matter-admin',
      '/.sage/matter/intake/write',
      '/.sage/matter/link',
      '/.sage/plans',
      '/.sage/playbook',
      '/.sage/preferences',
      '/.sage/session/approval-answer',
      '/.sage/session/approval-withdraw',
      '/.sage/session/clarification-answer',
      '/.sage/session/edits',
      '/.sage/session/message-flags',
      '/.sage/session/pending',
      '/.sage/session/plan-mode',
      '/.sage/session/queue',
      '/.sage/session/resume',
      '/.sage/session/schedule',
      '/.sage/session/selections',
      '/.sage/session/send',
      '/.sage/session/stop',
      '/.sage/session/title',
      '/.sage/side-chats',
      '/.sage/workspace/adopt',
      '/.sage/workspace/mutate',
    ])
    const CONVERSION_PRECHECK = new Set(['/.sage/draft/prepare-confirm', '/.sage/draft/convert', '/.sage/draft/kickoff-plan'])
    const SESSION_CONTROL_FRONT_AUTHORITY = new Set(['/.sage/session/stop', '/.sage/session/resume'])
    const EDIT_DRAFT_CREATE = '/.sage/edit-drafts/create'
    const coreAdmission = throughProtectedAdmission.filter((route) =>
      !CONVERSION_PRECHECK.has(route.path) && !SESSION_CONTROL_FRONT_AUTHORITY.has(route.path) && route.path !== EDIT_DRAFT_CREATE)
    expect(coreAdmission.every((route) =>
      !route.runCommand.required
      && route.protectedAdmission?.required === true
      && route.currentAuthority.mode === 'protected-effect-admission-unavailable-first')).toBe(true)
    const precheckAdmission = throughProtectedAdmission.filter((route) => CONVERSION_PRECHECK.has(route.path))
    expect(precheckAdmission.every((route) => route.protectedAdmission?.required === true && route.currentAuthority.status === 'compliant')).toBe(true)
    const sessionControlAdmission = throughProtectedAdmission.filter((route) => SESSION_CONTROL_FRONT_AUTHORITY.has(route.path))
    expect(sessionControlAdmission.map((route) => route.path).sort()).toEqual([
      '/.sage/session/resume',
      '/.sage/session/stop',
    ])
    expect(sessionControlAdmission.every((route) =>
      !route.runCommand.required
      && route.protectedAdmission?.required === true
      && route.currentAuthority.mode === 'session-control-front-authority-admission')).toBe(true)
    const editDraftCreateAdmission = throughProtectedAdmission.filter((route) => route.path === EDIT_DRAFT_CREATE)
    expect(editDraftCreateAdmission).toHaveLength(1)
    expect(editDraftCreateAdmission[0]).toMatchObject({
      sourceReadAdmission: { required: true, actual: true },
      protectedAdmission: { required: true, actual: true },
      currentAuthority: { status: 'compliant', mode: 'protected-effect-source-read-and-precheck-admitted' },
    })
    expect([
      ...coreAdmission.map((route) => route.path),
      ...precheckAdmission.map((route) => route.path),
      ...sessionControlAdmission.map((route) => route.path),
      EDIT_DRAFT_CREATE,
    ].sort()).toEqual(throughProtectedAdmission.map((route) => route.path).sort())
    expect(throughContextSelection.map((route) => route.path)).toEqual(['/.sage/context/select'])
    expect(throughContextSelection.every((route) =>
      !route.runCommand.required
      && route.contextSelection?.required === true
      && route.currentAuthority.mode === 'active-context-selection-unavailable-first')).toBe(true)
    expect(bypasses).toHaveLength(0)
    for (const authPath of ['/.sage/login', '/.sage/logout']) {
      expect(matrix.routes.find((route) => route.path === authPath)).toMatchObject({
        runCommand: { required: false, actual: false },
        currentAuthority: { status: 'compliant', mode: 'auth-lifecycle-admission-unavailable-first' },
      })
    }
  })

  it('records the local-system bootstrap route as admitted while keeping its facts device-local', () => {
    const bootstrap = matrix.routes.find((route) => route.path === '/.sage/bootstrap')
    expect(bootstrap).toMatchObject({
      classification: 'local-system',
      policyProfile: 'local-system',
      operations: ['read'],
      providers: ['bootstrapRead'],
      runCommand: { required: false, actual: false },
      localSystemAdmission: { required: true, actual: true },
      currentAuthority: {
        status: 'compliant',
        mode: 'local-system-admission-unavailable-first',
      },
    })
  })

  it('records attachment cancel as admitted while keeping pick on its distinct authority boundary', () => {
    const byPath = new Map(matrix.routes.map((route) => [route.path, route]))
    expect(byPath.get('/.sage/attachments/cancel')).toMatchObject({
      classification: 'protected-effect',
      policyProfile: 'business-command',
      operations: ['cancel'],
      providers: ['cancelAttachment'],
      persistence: 'none; production dispatch is withheld after admission',
      runCommand: { required: false, actual: false },
      protectedAdmission: { required: true, actual: true },
      currentAuthority: {
        status: 'compliant',
        mode: 'protected-effect-admission-unavailable-first',
      },
    })
    expect(byPath.get('/.sage/attachments/cancel')?.activeContext).toContain('itemId is an opaque clue')
    expect(byPath.get('/.sage/attachments/pick')).toMatchObject({
      operations: ['pick'],
      runCommand: { required: false, actual: false },
      protectedAdmission: { required: true, actual: true },
      currentAuthority: { status: 'compliant', mode: 'protected-effect-admission-unavailable-first' },
    })
  })

  it('records attachment upload as admitted while keeping renderer scope fields non-authoritative', () => {
    const upload = matrix.routes.find((route) => route.path === '/.sage/attachments/upload')
    expect(upload).toMatchObject({
      classification: 'protected-effect',
      policyProfile: 'business-command',
      operations: ['upload'],
      activeContext: 'request matterRef is a candidate only; itemId is an opaque clue and renderer workspaceRoot is not authority',
      providers: ['uploadAttachment'],
      persistence: 'none; production dispatch is withheld after admission',
      runCommand: { required: false, actual: false },
      protectedAdmission: { required: true, actual: true },
      currentAuthority: {
        status: 'compliant',
        mode: 'protected-effect-admission-unavailable-first',
      },
    })
  })

  it('does not flatten mixed or unsupported operations into a green route label', () => {
    const byPath = new Map(matrix.routes.map((route) => [route.path, route]))
    expect(byPath.get('/.sage/feedback')).toMatchObject({
      classification: 'protected-effect',
      policyProfile: 'business-command',
      unsupportedOperations: [],
    })
    expect(byPath.get('/.sage/edit-drafts/writeback')).toMatchObject({
      classification: 'protected-effect',
      unsupportedOperations: [],
    })
    expect(byPath.get('/.sage/matter-admin')).toMatchObject({
      classification: 'protected-effect',
      policyProfile: 'business-command',
      unsupportedOperations: [],
    })
    expect(byPath.get('/.sage/plans')).toMatchObject({
      classification: 'protected-effect',
      policyProfile: 'business-command',
      unsupportedOperations: [],
    })
  })
})
