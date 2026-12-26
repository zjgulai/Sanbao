import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import type { DraftStatus } from '../src/appservice/contracts.js'
import { canonicalJson } from '../src/base/canonical-json.js'
import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  type AccessPlanItemWire,
} from '../src/domain/access-plan-contracts.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { ACTION_AUTHORITY_TABLE } from '../src/main/authority/action-authority-table.js'
import { createSageAuthorityRuntime } from '../src/main/authority/authority-runtime.js'
import { assembleSessionCoreAuthorizationRequest } from '../src/main/authority/authorization-assembly.js'
import { loadOrganizationPolicy } from '../src/main/authority/organization-policy.js'
import { ensureCloudDefaultOrganizationPolicy } from '../src/main/authority/organization-policy-reconcile.js'
import { createProjectionReadPolicy } from '../src/main/authority/projection-read-policy.js'
import { createTokenVault, type VaultSession } from '../src/main/authority/token-vault.js'
import {
  createPersistentTokenVault,
  type SafeStorageCipherPort,
} from '../src/main/authority/token-vault-persistence.js'
import {
  computeFrozenPlanDigest,
  computeWirePayloadSha256,
  validateStoreExecutionScope,
  verifyAndParsePulledAccessPlan,
  verifyFrozenPlanSnapshot,
} from '../src/main/commerce/desktop-store-access-plan.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { createDraftStore, type DraftGate } from '../src/main/matter/draft-store.js'
import { selectActiveMatter } from '../src/main/matter/active-matter-selection.js'
import { createMatterLinkStore } from '../src/main/matter/matter-workspace-links.js'
import { prepareBootAuthorityAndCredentials } from '../src/main/runtime/boot-host-hydration.js'
import { loadSessionPromptRequirementBundle } from '../src/main/runtime/publication-bundle.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { createSessionSendReconcile } from '../src/main/session/session-send-reconcile.js'
import { createSessionTurnClose } from '../src/main/session/session-turn-close.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { useCleanupStack } from './support/test-cleanup.js'

const cleanups = useCleanupStack()

const ACCOUNT_ID = '12345678-1234-4234-8234-123456789abc'
const PLAN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const PLAN_CODE = 'AP-20261226-L2C1'
const NOW_ISO = new Date().toISOString()
const CALLER = { correlation: 'caller:wave-l3-defect01-02' }

function makeAccessPlanWire(operatingScope: Record<string, unknown>) {
  const item: AccessPlanItemWire = {
    slug: 'voc-clean-skill',
    asset_kind: 'skill',
    pinned_version: '1.2.0',
    capability_standard_version: '1.0.0',
    engine_interface_version: 'mcp-v1',
    dependency_tier: 'all',
    required: true,
    permission_tier: 'read_only',
    sanbao_bucket: '扩展',
    required_connectors: [],
    seat_id: 'AGT-001',
  }
  const payload = {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: PLAN_ID,
    plan_code: PLAN_CODE,
    plan_kind: 'initial' as const,
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_l2_canary',
    issued_at: '2026-12-26T00:00:00.000Z',
    expires_at: '2027-01-26T00:00:00.000Z',
    max_permission_tier: 'read_only' as const,
    operating_scope: operatingScope,
    operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(operatingScope), 'utf8')),
    sanbao_resource_mapping: { 工作流: [], 专家: [], 知识中心: [], 扩展: ['voc-clean-skill'], 自动化: [] },
    items: [item],
  }
  const wirePayloadSha256 = sha256Hex(Buffer.from(canonicalJson(payload), 'utf8'))
  return {
    wirePayloadSha256,
    body: {
      plan_id: PLAN_ID,
      plan_code: PLAN_CODE,
      account_id: ACCOUNT_ID,
      plan_state: 'claimed_pending' as const,
      receipt_overall_state: 'pending' as const,
      envelope: {
        format: ACCESS_PLAN_ENVELOPE_FORMAT,
        payload,
        payload_sha256: wirePayloadSha256,
        wire_payload_sha256: wirePayloadSha256,
        signing_key_id: 'sage-store-ap-k1',
        signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
        signature: 'b'.repeat(64),
      },
      verification_hint: {
        expected_account_id: ACCOUNT_ID,
        expected_payload_sha256: wirePayloadSha256,
        expected_wire_payload_sha256: wirePayloadSha256,
        max_permission_tier: 'read_only' as const,
      },
    },
  }
}

function makeFreshRoot(prefix: string) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  cleanups.push(() => rmSync(base, { recursive: true, force: true }))
  const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'Sage') })
  ensureSageDirectoriesSync(paths)
  return { base, paths }
}

function makeCloudOidcSession(): VaultSession {
  const now = new Date()
  return {
    accessToken: 'oidc-access-token',
    idToken: 'oidc-id-token',
    refreshToken: 'oidc-refresh-token',
    displayName: 'Cloud Seller',
    identityHandle: 'handle:cloud-seller-01',
    issuer: 'https://auth.sagegogo.com/oidc',
    authenticatedAt: new Date(now.getTime() - 60_000).toISOString(),
    expiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
    verifiedClaims: {
      issuer: 'https://auth.sagegogo.com/oidc',
      subject: 'user_cloud_seller_01',
      audience: ['sanbao-desktop'],
    },
  }
}

function makeTestCipher(): SafeStorageCipherPort {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText: string) => Buffer.from(`sealed:${plainText}`, 'utf8'),
    decryptString: (encrypted: Buffer) => {
      const text = encrypted.toString('utf8')
      if (!text.startsWith('sealed:')) throw new Error('bad-cipher')
      return text.slice('sealed:'.length)
    },
  }
}

async function getRoute(
  providers: ReturnType<typeof createSageAppServiceProviders>,
  path: string,
): Promise<{ readonly status: number; readonly body: Record<string, unknown> }> {
  const response = await handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, { method: 'GET' }),
    { callerBinding: CALLER, providers } as never,
  )
  return { status: response.status, body: await response.json() as Record<string, unknown> }
}

async function postRoute(
  providers: ReturnType<typeof createSageAppServiceProviders>,
  path: string,
  body: unknown,
): Promise<{ readonly status: number; readonly body: Record<string, unknown> }> {
  const response = await handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { callerBinding: CALLER, providers } as never,
  )
  return { status: response.status, body: await response.json() as Record<string, unknown> }
}

describe('L2-DEFECT-01: StoreExecutionScope wildcard parity & wire_payload_sha256 invariant', () => {
  it('accepts wildcard brand/market/channel/product with campaign "*" and "none" while preserving exact wire_payload_sha256', () => {
    for (const campaign of ['*', 'none'] as const) {
      const scope = {
        schema_version: '1.0',
        brand: '*',
        market: '*',
        channel: '*',
        product: '*',
        period: { mode: 'unbounded' },
        campaign,
      }
      const { body, wirePayloadSha256 } = makeAccessPlanWire(scope)
      const parsed = verifyAndParsePulledAccessPlan(body, {
        requestedPlanCode: PLAN_CODE,
        expectedAccountId: ACCOUNT_ID,
        nowMs: Date.parse('2026-12-26T12:00:00.000Z'),
      })
      expect(parsed.state).toBe('read')
      if (parsed.state !== 'read') return

      expect(parsed.data.envelope.payload.operating_scope.brand).toBe('*')
      expect(Array.isArray(parsed.data.envelope.payload.operating_scope.brand)).toBe(false)
      expect(parsed.data.envelope.payload.operating_scope.campaign).toBe(campaign)
      expect(parsed.data.frozenPlanDigest).toBe(wirePayloadSha256)
      expect(parsed.data.envelope.payload_sha256).toBe(wirePayloadSha256)
      expect(parsed.data.envelope.wire_payload_sha256).toBe(wirePayloadSha256)
      expect(computeWirePayloadSha256(parsed.data.envelope.rawPayload)).toBe(wirePayloadSha256)
      expect(computeFrozenPlanDigest(parsed.data.envelope.payload)).toBe(wirePayloadSha256)
      expect(canonicalJson(parsed.data.envelope.payload)).toContain('"brand":"*"')
      expect(
        verifyFrozenPlanSnapshot({
          expectedPlanCode: PLAN_CODE,
          expectedFrozenPlanDigest: wirePayloadSha256,
          actualPlanCode: parsed.data.plan_code,
          actualFrozenPlanDigest: parsed.data.frozenPlanDigest,
        }),
      ).toEqual({ ok: true })
    }
  })

  it('accepts explicit brand ["l2_canary"] alongside rolling_days and date_range periods', () => {
    const scopes = [
      {
        schema_version: '1.0',
        brand: ['l2_canary'],
        market: ['US', 'DE'],
        channel: ['amazon', 'shopify'],
        product: ['sku-core-001'],
        period: { mode: 'rolling_days', days: 30 },
        campaign: ['camp_q4_2026'],
      },
      {
        schema_version: '1.0',
        brand: ['l2_canary'],
        market: '*',
        channel: '*',
        product: '*',
        period: { mode: 'date_range', start_date: '2026-01-01', end_date: '2026-12-31' },
        campaign: 'none',
      },
    ]

    for (const scope of scopes) {
      const { body, wirePayloadSha256 } = makeAccessPlanWire(scope)
      const parsed = verifyAndParsePulledAccessPlan(body, {
        requestedPlanCode: PLAN_CODE,
        expectedAccountId: ACCOUNT_ID,
        nowMs: Date.parse('2026-12-26T12:00:00.000Z'),
      })
      expect(parsed.state).toBe('read')
      if (parsed.state !== 'read') return
      expect(parsed.data.envelope.payload.operating_scope.brand).toEqual(['l2_canary'])
      expect(parsed.data.frozenPlanDigest).toBe(wirePayloadSha256)
      expect(computeFrozenPlanDigest(parsed.data.envelope.payload)).toBe(wirePayloadSha256)
    }
  })

  it('fails closed on invalid brand / market / period shapes', () => {
    const baseScope = {
      schema_version: '1.0',
      brand: '*',
      market: '*',
      channel: '*',
      product: '*',
      period: { mode: 'unbounded' },
      campaign: '*',
    }
    const invalidScopes: readonly Record<string, unknown>[] = [
      { ...baseScope, brand: ['*'] },
      { ...baseScope, brand: [] },
      { ...baseScope, brand: 'all' },
      { ...baseScope, brand: ['l2_canary', 'l2_canary'] },
      { ...baseScope, brand: ['sk-live-secret12345'] },
      { ...baseScope, brand: ['UPPERCASE'] },
      { ...baseScope, market: ['UK'] },
      { ...baseScope, market: ['EU'] },
      { ...baseScope, market: ['GLOBAL'] },
      { ...baseScope, period: { mode: 'rolling_days', days: 367 } },
      { ...baseScope, period: { mode: 'date_range', start_date: '2024-01-01', end_date: '2027-01-01' } },
    ]

    for (const invalid of invalidScopes) {
      expect(validateStoreExecutionScope(invalid)).toBeNull()
      const { body } = makeAccessPlanWire(invalid)
      const parsed = verifyAndParsePulledAccessPlan(body, {
        requestedPlanCode: PLAN_CODE,
        expectedAccountId: ACCOUNT_ID,
        nowMs: Date.parse('2026-12-26T12:00:00.000Z'),
      })
      expect(parsed).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
  })
})

describe('L2-DEFECT-02: auto-materialize cloud default organization-policy.json', () => {
  it('(a) fresh empty $SAGE_ROOT after Cloud OIDC login creates 0600 policy and unblocks workspace/pick, workspace.adopt, and 03 新任务 routes', async () => {
    const { paths, base } = makeFreshRoot('sage-l3-oidc-fresh-')
    expect(existsSync(paths.organizationPolicyFile)).toBe(false)

    const vault = createTokenVault({ mintSessionRef: () => 'session:cloud-oidc-01' })
    const activeMatterContext = createActiveMatterContext()
    const attemptStore = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attemptStore.close())
    const turnClose = createSessionTurnClose({ attempts: attemptStore, now: () => NOW_ISO })
    const reconcile = createSessionSendReconcile({
      attempts: attemptStore,
      readChannel: async () => ({
        state: 'no-session' as const,
        execution: 'idle' as const,
        lastTurnEnd: null,
        lastTurnEndEdge: null,
      }),
      close: turnClose,
    })
    const linkStore = createMatterLinkStore({
      linksDir: join(base, 'links'),
      now: () => NOW_ISO,
      nextId: () => 'link-1',
    })
    let draftSeq = 0
    const draftStore = createDraftStore({
      draftsDir: paths.draftsDir,
      now: () => NOW_ISO,
      nextId: () => `cloud-draft-${++draftSeq}`,
      randomKey: () => randomBytes(32),
    })
    const gateToStatus = (gate: DraftGate): DraftStatus =>
      gate.state === 'locked'
        ? { state: 'locked', drafts: [] }
        : {
            state: 'unlocked',
            drafts: gate.drafts.map((draft) => ({
              draftId: draft.draftId,
              fields: draft.fields,
              clarification: draft.clarification,
              history: draft.history,
              status: draft.status,
              matterRef: draft.matterRef,
              attempt: draft.attempt ?? null,
              complete: draft.fields.goal.trim() !== ''
                && draft.fields.deliverable.trim() !== ''
                && draft.fields.responsibility.trim() !== '',
              createdAt: draft.createdAt,
              updatedAt: draft.updatedAt,
            })),
          }
    const authority = {
      policyPath: paths.organizationPolicyFile,
      readFileBytes: (p: string) => readFileSync(p),
      now: () => new Date().toISOString(),
    }
    const readPolicy = createProjectionReadPolicy({
      vault,
      policyPath: paths.organizationPolicyFile,
      readFileBytes: (p: string) => readFileSync(p),
      now: () => new Date().toISOString(),
    })

    const workspacePath = join(base, 'picked-workspace')
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ready', retryable: true },
      vault,
      adapter: {
        startLogin: async (v) => {
          const flow = v.beginPending()
          if (flow === null) return { ok: false as const, code: 'login-in-progress' as const }
          const session = makeCloudOidcSession()
          v.signIn(flow, session)
          return { ok: true as const, displayName: session.displayName ?? 'Cloud Seller' }
        },
        refreshSession: async () => ({ ok: false as const, code: 'refresh-rejected' as const }),
        revokeRefreshToken: async () => undefined,
      },
      callerBinding: CALLER,
      activeMatterContext,
      framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
      authority,
      sagePaths: paths,
      sessionPromptAttempts: attemptStore,
      sessionSendReconcile: reconcile,
      requirementBundle: loadSessionPromptRequirementBundle(),
      pickWorkspace: async () => ({
        state: 'picked' as const,
        candidateToken: 'cand-token-01',
        suggestedTitle: 'Picked Workspace',
        displayPath: workspacePath,
        alreadyAdopted: false,
      }),
      draftList: () => gateToStatus(draftStore.list(vault.status() === 'signed-in')),
      draftCreate: ({ rawInput }) => {
        const gate = draftStore.create(rawInput, vault.status() === 'signed-in')
        return gate === undefined ? undefined : gateToStatus(gate)
      },
      draftUpdate: (request) => {
        const gate = draftStore.update(request.draftId, request, vault.status() === 'signed-in')
        return gate === undefined ? undefined : gateToStatus(gate)
      },
      reconcileDraftCreation: async () => ({ state: 'settled' as const, matterRef: 'matter:cloud-01' }),
      draftSettleAttempt: (request) => draftStore.settleAttempt(request.draftId, request.correlation, request.matterRef) !== undefined,
      draftNoteMatchingAttempt: (request) => draftStore.noteMatchingAttempt(request.draftId, request.correlation, request.state) !== undefined,
      matterRehydrate: () => ({ matter: {} as never, current: true }),
      matterLinks: () => ({
        state: 'read' as const,
        links: [{
          matterRef: 'matter:cloud-01',
          workspaceRef: 'workspace:cloud-01',
          workspacePath,
          linkedAt: NOW_ISO,
          isDefault: true,
        }],
        trail: [],
      }),
      workspaceList: async () => ({
        source: 'workspace-follow' as const,
        state: 'read' as const,
        reason: null,
        entries: [{
          workspaceId: 'workspace:cloud-01',
          path: workspacePath,
          title: 'Picked Workspace',
          sessionCount: 0,
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        }],
        order: ['workspace:cloud-01'],
        archivedSessions: 0,
        frames: 1,
        unapplied: 0,
      }),
      selectActiveMatter: async (candidate) => {
        const result = await selectActiveMatter({
          candidate,
          context: activeMatterContext,
          ports: {
            readActiveIdentitySession: () => {
              const s = vault.identitySession()
              return s === null ? undefined : { sessionRef: s.sessionRef }
            },
            authorizeMatterRead: (req) => readPolicy.authorizeMatterRead(req),
            resolveCurrentRevision: ({ matterId }) => ({ matterId, revisionId: 'rev:cloud-01.1' }),
            resolveDefaultWorkspace: ({ matterId }) => ({ matterId, workspaceRef: 'workspace:cloud-01' }),
            readFreshWorkspaceFold: async () => ({
              state: 'read' as const,
              entries: [{ workspaceId: 'workspace:cloud-01', path: workspacePath }],
            }),
            snapshotFramePolicy: () => ({ generation: 1, ready: true, contaminated: false }),
          },
        })
        if (result.ok) {
          return { state: 'selected' as const, context: { state: 'active' as const, ...result.projection } }
        }
        return { state: 'refused' as const, code: result.code as never, retryable: false }
      },
      matterLinkAdmission: {
        authorizeMatterRead: ({ sessionRef, matterRef }) => {
          const res = readPolicy.checkMatterRead({ sessionRef, matterId: matterRef })
          if (res === undefined) return undefined
          if (res.state === 'unavailable') {
            return res.code === undefined
              ? { state: 'unavailable' as const }
              : { state: 'unavailable' as const, code: res.code }
          }
          return { state: res.state }
        },
        resolveCurrentMatter: (matterRef) => ({ matterRef }),
        readWorkspaces: async () => ({
          source: 'workspace-follow' as const,
          state: 'read' as const,
          reason: null,
          entries: [{
            workspaceId: 'workspace:cloud-01',
            path: workspacePath,
            title: 'Picked Workspace',
            sessionCount: 0,
            createdAt: NOW_ISO,
            updatedAt: NOW_ISO,
          }],
          order: ['workspace:cloud-01'],
          archivedSessions: 0,
          frames: 1,
          unapplied: 0,
        }),
        readLinks: () => linkStore.snapshot(),
        write: (req) => linkStore.apply(req),
      },
    })

    // 1. Cloud OIDC login materializes organization-policy.json (mode 0600)
    const loginRes = await getRoute(providers, '/.sage/login')
    expect(loginRes.status).toBe(202)
    expect(loginRes.body).toMatchObject({ auth: 'signed-in', displayName: 'Cloud Seller' })
    expect(existsSync(paths.organizationPolicyFile)).toBe(true)
    expect(statSync(paths.organizationPolicyFile).mode & 0o777).toBe(0o600)

    const loaded = loadOrganizationPolicy({
      policyPath: paths.organizationPolicyFile,
      readFileBytes: (p) => readFileSync(p),
    })
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') return
    expect(loaded.policy.organizationId).toBe('org:sage-cloud-personal')
    expect(loaded.policy.policy.identity).toBe('urn:sage:cloud-default:personal-operator')
    expect(loaded.policy.policy.version).toBe('cloud-default-v1')
    expect(loaded.policy.roleRefs).toEqual(['role:owner'])

    // 2. Real createSageAuthorityRuntime + workspace.adopt succeeds immediately
    const session = vault.identitySession()
    expect(session).not.toBeNull()
    const assembledAdopt = assembleSessionCoreAuthorizationRequest({
      operation: 'workspace.adopt',
      sessionRef: session!.sessionRef,
      organizationRef: loaded.policy.organizationId,
      table: ACTION_AUTHORITY_TABLE,
    })
    expect(assembledAdopt.kind).toBe('request')
    if (assembledAdopt.kind !== 'request') return
    const adoptResolution = createSageAuthorityRuntime({ vault, ...authority }).resolve(assembledAdopt.request)
    expect(adoptResolution.kind).toBe('authorized')

    // 3. /.sage/workspace/pick succeeds
    const pickRes = await postRoute(providers, '/.sage/workspace/pick', {})
    expect(pickRes.body).toMatchObject({
      state: 'picked',
      candidateToken: 'cand-token-01',
      suggestedTitle: 'Picked Workspace',
      displayPath: workspacePath,
      alreadyAdopted: false,
    })
    expect(pickRes.body.code).not.toBe('workspace-authority-unavailable')
    expect(pickRes.body.code).not.toBe('policy-provider-unavailable')

    // 4. 03 新任务 routes: context/select, draft/create, matter/link, session/send admission
    const selectRes = await postRoute(providers, '/.sage/context/select', {
      matterId: 'matter:cloud-01',
      expectedContextGeneration: 0,
    })
    expect(selectRes.body.state).toBe('selected')
    expect(selectRes.body.code).not.toBe('policy-provider-unavailable')

    const draftRes = await postRoute(providers, '/.sage/draft/create', { rawInput: '云端登录新建任务' })
    expect(draftRes.body.state).toBe('unlocked')
    expect((draftRes.body.drafts as unknown[]).length).toBe(1)
    expect(draftRes.body.code).not.toBe('policy-provider-unavailable')

    const linkRes = await postRoute(providers, '/.sage/matter/link', {
      action: 'link',
      matterRef: 'matter:cloud-01',
      workspaceRef: 'workspace:cloud-01',
    })
    expect(linkRes.body.code).not.toBe('policy-provider-unavailable')
    expect(linkRes.body.code).not.toBe('workspace-authority-unavailable')

    const sendRes = await postRoute(providers, '/.sage/session/send', {
      matterRef: 'matter:cloud-01',
      workspaceRoot: workspacePath,
      text: '云端 OIDC 登录后首条任务消息',
    })
    expect(sendRes.body.code).not.toBe('policy-provider-unavailable')
    expect(sendRes.body.code).not.toBe('workspace-authority-unavailable')
  })

  it('(a-refused) rolls back vault session and returns policy-provisioning-failed if organization-policy.json is a symlink', async () => {
    const { paths, base } = makeFreshRoot('sage-l3-oidc-symlink-')
    const target = join(base, 'external-policy.json')
    writeFileSync(target, '{"custom":true}\n', 'utf8')
    symlinkSync(target, paths.organizationPolicyFile)

    const vault = createTokenVault({ mintSessionRef: () => 'session:cloud-symlink' })
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ready', retryable: true },
      vault,
      adapter: {
        startLogin: async (v) => {
          const flow = v.beginPending()
          if (flow === null) return { ok: false as const, code: 'login-in-progress' as const }
          v.signIn(flow, makeCloudOidcSession())
          return { ok: true as const, displayName: 'Cloud Seller' }
        },
        refreshSession: async () => ({ ok: false as const, code: 'refresh-rejected' as const }),
        revokeRefreshToken: async () => undefined,
      },
      callerBinding: CALLER,
      framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
      authority: {
        policyPath: paths.organizationPolicyFile,
        readFileBytes: (p) => readFileSync(p),
        now: () => new Date().toISOString(),
      },
    })

    const loginRes = await getRoute(providers, '/.sage/login')
    expect(loginRes.status).toBe(200)
    expect(loginRes.body).toMatchObject({
      code: 'policy-provisioning-failed',
      stage: 'login',
      retryable: false,
    })
    expect(vault.identitySession()).toBeNull()
    expect(readFileSync(target, 'utf8')).toBe('{"custom":true}\n')
  })

  it('(b) never overwrites an existing organization-policy.json', async () => {
    const { paths } = makeFreshRoot('sage-l3-existing-policy-')
    const existingBody = `${JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'org:enterprise-custom',
      policy: { identity: 'urn:enterprise:custom', version: 'v99' },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2028-01-01T00:00:00.000Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      grants: [],
    }, null, 2)}\n`
    writeFileSync(paths.organizationPolicyFile, existingBody, { mode: 0o600 })

    expect(ensureCloudDefaultOrganizationPolicy(paths.root)).toEqual({ state: 'already-present' })
    expect(ensureCloudDefaultOrganizationPolicy(paths.organizationPolicyFile)).toEqual({ state: 'already-present' })
    expect(ensureCloudDefaultOrganizationPolicy({ policyPath: paths.organizationPolicyFile })).toEqual({
      state: 'already-present',
    })
    expect(readFileSync(paths.organizationPolicyFile, 'utf8')).toBe(existingBody)
  })

  it('(c) cold-boot hydration via prepareBootAuthorityAndCredentials and createSageAppServiceProviders(hydratedFromDisk: true) materializes 0600 policy', () => {
    // 1. prepareBootAuthorityAndCredentials with sealed Cloud OIDC vault on disk
    const { paths: bootPaths } = makeFreshRoot('sage-l3-boot-hydrate-')
    const cipher = makeTestCipher()
    const seedVault = createPersistentTokenVault({
      sageRoot: bootPaths.root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'handle:seed-01' }),
      mintSessionRef: () => 'session:seed-01',
    }).vault
    const seedFlow = seedVault.beginPending()
    expect(seedFlow).not.toBeNull()
    expect(seedVault.signIn(seedFlow!, makeCloudOidcSession())).toBe(true)
    expect(existsSync(bootPaths.organizationPolicyFile)).toBe(false)

    const booted = prepareBootAuthorityAndCredentials({
      paths: bootPaths,
      isPackaged: true,
      trialScope: { mode: 'off' },
      trialStartedAt: new Date(),
      cipher,
      callBridge: async () => ({ ok: true, result: {} }),
    })
    expect(booted.hydratedFromDisk).toBe(true)
    expect(existsSync(bootPaths.organizationPolicyFile)).toBe(true)
    expect(statSync(bootPaths.organizationPolicyFile).mode & 0o777).toBe(0o600)

    // 2. createSageAppServiceProviders({ ..., hydratedFromDisk: true })
    const { paths: providerPaths } = makeFreshRoot('sage-l3-provider-hydrate-')
    const vault = createTokenVault({ mintSessionRef: () => 'session:hydrated-01' })
    const flow = vault.beginPending()
    expect(flow).not.toBeNull()
    expect(vault.signIn(flow!, makeCloudOidcSession())).toBe(true)
    expect(existsSync(providerPaths.organizationPolicyFile)).toBe(false)

    // Without hydratedFromDisk: true, must stay absent (fresh-root-policy-absent contract)
    createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ready', retryable: true },
      vault,
      adapter: {
        startLogin: async () => ({ ok: false as const, code: 'fixture-only' as const }),
        refreshSession: async () => ({ ok: false as const, code: 'refresh-rejected' as const }),
        revokeRefreshToken: async () => undefined,
      },
      sagePaths: providerPaths,
    })
    expect(existsSync(providerPaths.organizationPolicyFile)).toBe(false)

    // With hydratedFromDisk: true and non-trial Cloud OIDC session, materializes 0600 policy
    createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ready', retryable: true },
      vault,
      adapter: {
        startLogin: async () => ({ ok: false as const, code: 'fixture-only' as const }),
        refreshSession: async () => ({ ok: false as const, code: 'refresh-rejected' as const }),
        revokeRefreshToken: async () => undefined,
      },
      hydratedFromDisk: true,
      sagePaths: providerPaths,
    })
    expect(existsSync(providerPaths.organizationPolicyFile)).toBe(true)
    expect(statSync(providerPaths.organizationPolicyFile).mode & 0o777).toBe(0o600)
  })
})
