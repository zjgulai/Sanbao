/**
 * Epoch 1.4 cross-stack wire collision acceptance (C1-C8), real HTTP only.
 *
 * Uses the reusable xstack harness for temp PG16 (:55433), extracted Sage-2.0
 * snapshot, real Django runserver, local RS256 JWKS, identity seeding, account
 * erasure, and a temp Ed25519 sagepack key. All test state lives under
 * /private/tmp and is removed in finally; only the sanitized JSON evidence file
 * is retained.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  XSTACK_DEFAULTS,
  cleanupAll,
  eraseAccount,
  extractSage20,
  getFreePort,
  makeTempEd25519SagepackKey,
  pgBin,
  seedDesktopIdentity,
  startDjango,
  startOidcJwks,
  startTempPg16,
} from './epoch14-xstack-harness.mjs'
import { buildClientHarnessBundle, callClientHarness } from './epoch14-wire-client-harness.mjs'
import { runExtraSeed } from './epoch14-wire-fixtures.mjs'
import {
  compactHttpResult, httpJson, isTcpOpen, makeStoreToken, safeError, sha256Hex,
} from './epoch14-wire-http.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = execFileSync('git', ['-C', HERE, 'rev-parse', '--show-toplevel'], {
  encoding: 'utf8', timeout: 15_000,
}).trim()
const EVIDENCE_PATH = '/private/tmp/sage-batch4-evidence/xstack-epoch14-wire-8of8.json'
const EVIDENCE_DIR = dirname(EVIDENCE_PATH)

const REQUEST_SCOPE = {
  schema_version: '1.0',
  brand: ['lute_home_demo'],
  market: ['DE'],
  channel: ['amazon', 'shopify'],
  product: ['h4_wire_kettle_001'],
  period: { mode: 'rolling_days', days: 30 },
  campaign: 'none',
}
const DESKTOP_HEADERS = {
  'X-Sage-Desktop-Version': '0.3.0',
  'X-Sage-Contract-Epoch': '1.4',
}
const FULL_SCOPE = 'desktop.commerce.read desktop.store'

const evidence = {
  schema: 'xstack-epoch14-wire-collision.v1',
  generatedAt: new Date().toISOString(),
  requested: {
    C1: {
      headers: { 'X-Sage-Desktop-Version': '0.3.0', 'X-Sage-Contract-Epoch': '1.4', 'X-Billing-Account': '<present>' },
      realRoutes: ['/api/desktop/billing', '/api/desktop/connectors/impact'],
      specPaths: ['/api/desktop/billing/summary', '/api/desktop/governance/overview'],
      expectSpecPathMismatch: true,
    },
    C2: {
      selectedSlugs: [{ slug: 'storyboard', enable_automation: true }],
      expectedScopeDimensions: ['brand', 'market', 'channel', 'product', 'period', 'campaign'],
      expectAutomationBucketContains: 'storyboard',
      expectClientValidation: 'verifyAndParsePulledAccessPlan',
      expectWirePayloadSha256Recompute: true,
      wireItemAutomationSlotNote: 'Sage-2.0 current wire items omit optional automation_slot; the 5th bucket is observed in sanbao_resource_mapping["自动化"].',
    },
    C3: {
      artifactSlug: 'platform-general-compliance-pack',
      acceptance: 'real artifact download must pass parseDesktopAccessPlanArtifactResponse, verifyDownloadedAccessPlanArtifact ok:true, importSagepack ok:true and real physical mount; legacy in-band trust fields fail C3 and must be reported blocked.',
      security001: { packageSlug: 'slug-a', fedSlotSlug: 'slug-b' },
      receipt: { expectValidReceipt: true, expectHostSignatureVerificationState: 'unverified' },
    },
    C4: { slug: 'voc-nps-estimation', expectedHttp: 422, expectedCode: 'REQUIRED_DEPENDENCY_UNAVAILABLE', expectReasonCopy: true },
    C5: { slug: 'safety-distance-measure', expectedHttp: 409, expectedCode: 'OFFICIAL_REVIEW_PUBLISH_REQUIRED', expectedHttpClass: 409, expectedSemanticClass: 'governance_gate_block' },
    C6: { route: 'POST /mcp/v1 tools/list', requiredTools: ['sage_quote', 'sage_run', 'sage_get_run'], hiddenTools: ['sage_provide_input'], expectedToolCount: 10 },
    C7: { claims: { phone_number_verified: true, verifiedEmail: false }, route: 'GET /api/desktop/account', expectedHttp: 403, expectedCode: 'desktop-account-not-linked' },
    C8: { erase: 'backend.account._erase_account', expectedHttp: 401, expectedCode: 'desktop-token-revoked', expectedReason: 'account_deleted', clientPurge: 'purgeSessionResidue', survivorOwnerKeyLedgerInboxIntact: true },
  },
  observed: {},
  assertions: {},
  summary: {},
}

let resources = {}
let fatalError = null
let clientHarness = null

async function runStage(id, fn) {
  try {
    const result = await fn()
    evidence.observed[id] = { requested: result.requested, observed: result.observed }
    evidence.assertions[id] = result.assertion
  } catch (error) {
    const message = safeError(error)
    evidence.observed[id] = { error: message }
    evidence.assertions[id] = { pass: false, error: message }
  }
}

try {
  // 1. Temp Ed25519 sagepack key + clean Sage-2.0 archive + PG16 on :55433.
  resources.key = await makeTempEd25519SagepackKey()
  resources.extract = await extractSage20({ dest: XSTACK_DEFAULTS.extractDest })
  resources.pg = await startTempPg16({
    port: XSTACK_DEFAULTS.pgPort,
    dir: XSTACK_DEFAULTS.pgDir,
    dbName: XSTACK_DEFAULTS.pgDb,
  })

  // 2. Real Django HTTP server + local RS256 JWKS.
  const oidcPort = await getFreePort()
  const djangoPort = await getFreePort()
  const djangoSecret = randomBytes(48).toString('base64url')
  const mediaRoot = join(resources.extract.dest, 'tmp', 'h4-media')
  const djangoEnv = {
    SAGE_SECRET_KEY: djangoSecret,
    SAGE_MEDIA_ROOT: mediaRoot,
    SAGE_DESKTOP_OIDC_ISSUER: XSTACK_DEFAULTS.oidcIssuer,
    SAGE_DESKTOP_OIDC_JWKS_URI: `http://127.0.0.1:${oidcPort}/jwks.json`,
    SAGE_DESKTOP_OIDC_AUDIENCE: XSTACK_DEFAULTS.audience,
    SAGE_DESKTOP_OIDC_CLIENT_ID: XSTACK_DEFAULTS.clientId,
    SAGE_DESKTOP_OIDC_SCOPE: XSTACK_DEFAULTS.scope,
    SAGE_DESKTOP_STORE_SCOPE: 'desktop.store',
    SAGE_STORE_SAGEPACK_PRIVATE_KEY_FILE: resources.key.privateKeyPath,
    SAGE_STORE_SAGEPACK_KID: resources.key.kid,
    NO_PROXY: '127.0.0.1,localhost',
    no_proxy: '127.0.0.1,localhost',
  }
  resources.django = await startDjango({
    dest: resources.extract.dest,
    port: djangoPort,
    dbName: XSTACK_DEFAULTS.pgDb,
    dbPort: XSTACK_DEFAULTS.pgPort,
    env: djangoEnv,
  })
  resources.oidc = await startOidcJwks({
    port: oidcPort,
    issuer: XSTACK_DEFAULTS.oidcIssuer,
    audience: XSTACK_DEFAULTS.audience,
    clientId: XSTACK_DEFAULTS.clientId,
  })
  const actualDjangoPort = resources.django.port

  evidence.environment = {
    sage20Head: resources.extract.headSha,
    sage20Extract: resources.extract.dest,
    pgPort: resources.pg.port,
    pgVersion: execFileSync(pgBin('postgres'), ['--version'], { encoding: 'utf8' }).trim(),
    djangoPort: actualDjangoPort,
    oidcPort,
    nodeVersion: process.version,
  }

  // 3. Seed three identities (owner, victim, survivor) before any HTTP call.
  const owner = await seedDesktopIdentity({
    dest: resources.extract.dest, dbName: XSTACK_DEFAULTS.pgDb, port: XSTACK_DEFAULTS.pgPort,
    issuer: XSTACK_DEFAULTS.oidcIssuer, subject: 'h4-owner-sub', email: 'owner@xstack.test', emailVerified: true,
  })
  const victim = await seedDesktopIdentity({
    dest: resources.extract.dest, dbName: XSTACK_DEFAULTS.pgDb, port: XSTACK_DEFAULTS.pgPort,
    issuer: XSTACK_DEFAULTS.oidcIssuer, subject: 'h4-victim-sub', email: 'victim@xstack.test', emailVerified: true,
  })
  const survivor = await seedDesktopIdentity({
    dest: resources.extract.dest, dbName: XSTACK_DEFAULTS.pgDb, port: XSTACK_DEFAULTS.pgPort,
    issuer: XSTACK_DEFAULTS.oidcIssuer, subject: 'h4-survivor-sub', email: 'survivor@xstack.test', emailVerified: true,
  })

  clientHarness = buildClientHarnessBundle(resources.extract.dest)

  const apiToken = makeStoreToken(owner.accountId)
  const csrfSecret = randomBytes(16).toString('hex')
  const extra = runExtraSeed({
    dest: resources.extract.dest, dbName: XSTACK_DEFAULTS.pgDb, dbPort: XSTACK_DEFAULTS.pgPort,
    secretKey: djangoSecret, mediaRoot,
    payload: {
      ownerUserId: owner.userId,
      ownerAccountId: owner.accountId,
      apiToken,
      csrfSecret,
    },
  })

  const ownerToken = resources.oidc.mintToken({ sub: 'h4-owner-sub', scope: FULL_SCOPE })
  const desktopAuthHeaders = {
    ...DESKTOP_HEADERS,
    Authorization: `Bearer ${ownerToken}`,
    'X-Billing-Account': owner.accountId,
  }
  const sellerHeaders = {
    ...DESKTOP_HEADERS,
    Cookie: `sessionid=${extra.sessionKey}; csrftoken=${csrfSecret}`,
    'X-CSRFToken': csrfSecret,
    'X-Billing-Account': owner.accountId,
    'Content-Type': 'application/json',
  }
  const sellerPostPlan = async (body) => httpJson({
    port: actualDjangoPort,
    path: '/api/store/v1/access-plans',
    method: 'POST',
    headers: sellerHeaders,
    body: JSON.stringify(body),
  })
  const desktopGet = async (path) => httpJson({
    port: actualDjangoPort, path, method: 'GET', headers: desktopAuthHeaders,
  })

  // C1 — protocol headers, real routes, and user-copy spec path mismatch.
  await runStage('C1', async () => {
    const billing = await desktopGet('/api/desktop/billing')
    const connector = await desktopGet(`/api/desktop/connectors/impact?connection_id=${encodeURIComponent(extra.connectorId)}`)
    const copyBilling = await desktopGet('/api/desktop/billing/summary')
    const copyGovernance = await desktopGet('/api/desktop/governance/overview')
    const specBillingMismatch = !(copyBilling.status === 200 && copyBilling.json && copyBilling.json.state === 'read')
    const specGovernanceMismatch = !(copyGovernance.status === 200 && copyGovernance.json && copyGovernance.json.state === 'read')
    const observed = {
      realBilling: compactHttpResult(billing),
      realConnectorImpact: compactHttpResult(connector, {
        connectionId: connector.json && typeof connector.json.connectionId === 'string' ? connector.json.connectionId : null,
        connectorType: connector.json && typeof connector.json.connectorType === 'string' ? connector.json.connectorType : null,
      }),
      specPathBillingSummary: compactHttpResult(copyBilling),
      specPathGovernanceOverview: compactHttpResult(copyGovernance),
      specPathMismatch: specBillingMismatch || specGovernanceMismatch,
    }
    const pass = billing.status === 200 && billing.json?.state === 'read'
      && connector.status === 200 && connector.json?.state === 'read'
      && connector.json?.connectionId === extra.connectorId
      && specBillingMismatch && specGovernanceMismatch && observed.specPathMismatch === true
    return {
      requested: evidence.requested.C1,
      observed,
      assertion: {
        pass,
        billing200: billing.status === 200,
        connectorImpact200: connector.status === 200 && connector.json?.connectionId === extra.connectorId,
        realRoutesObserved: { realBillingStatus: billing.status, realConnectorImpactStatus: connector.status },
        specPathBillingSummary: { status: copyBilling.status, errorCode: copyBilling.json?.error?.code ?? null },
        specPathGovernanceOverview: { status: copyGovernance.status, errorCode: copyGovernance.json?.error?.code ?? null },
        specPathMismatchRecorded: observed.specPathMismatch,
      },
    }
  })

  // C2 — real seller creation + desktop pull + client validator + digest recompute.
  let planCode = null
  let pulledPlan = null
  let planItems = []
  await runStage('C2', async () => {
    const createResponse = await sellerPostPlan({
      operating_scope: REQUEST_SCOPE,
      selected_slugs: [{ slug: 'storyboard', enable_automation: true }],
    })
    const createdPlan = createResponse.json && createResponse.json.access_plan ? createResponse.json.access_plan : null
    planCode = createdPlan && typeof createdPlan.plan_code === 'string' ? createdPlan.plan_code : null
    let pullResponse = null
    let clientResult = null
    if (createResponse.status === 201 && planCode) {
      pullResponse = await desktopGet(`/api/desktop/store/access-plans/${encodeURIComponent(planCode)}`)
      if (pullResponse.status === 200 && pullResponse.json) {
        pulledPlan = pullResponse.json
        planItems = Array.isArray(pulledPlan.envelope?.payload?.items) ? pulledPlan.envelope.payload.items : []
        clientResult = callClientHarness(clientHarness.bundlePath, {
          mode: 'c2',
          pulled: pulledPlan,
          requestedPlanCode: planCode,
          expectedAccountId: owner.accountId,
        })
      }
    }
    const scopeKeys = clientResult ? clientResult.scopeDimensionsPresent : []
    const automation = clientResult ? clientResult.mappingAutomation : null
    const wire = clientResult ? clientResult.wireChecks : null
    const platformItem = clientResult ? clientResult.items.find((item) => item.slug === 'platform-general-compliance-pack') : null
    const storyboardItem = clientResult ? clientResult.items.find((item) => item.slug === 'storyboard') : null
    const pass = createResponse.status === 201
      && Boolean(planCode)
      && pullResponse !== null && pullResponse.status === 200
      && clientResult !== null
      && clientResult.state === 'read'
      && clientResult.scopeValid === true
      && scopeKeys.length === 6
      && Array.isArray(automation) && automation.includes('storyboard')
      && wire !== null
      && wire.recomputed !== null && /^[0-9a-f]{64}$/u.test(wire.recomputed)
      && wire.matchesEnvelopeWire === true
      && wire.matchesEnvelopePayload === true
      && wire.matchesHintExpectedWire === true
      && wire.matchesHintExpectedPayload === true
      && clientResult.frozenPlanDigest === wire.recomputed
      && Boolean(storyboardItem) && storyboardItem.asset_kind === 'workflow'
      && Boolean(platformItem) && platformItem.delivery_mode === 'signed_sagepack_archive' && platformItem.has_artifact_sha256 === true
    return {
      requested: evidence.requested.C2,
      observed: {
        create: compactHttpResult(createResponse, { planCode }),
        pull: pullResponse === null ? null : compactHttpResult(pullResponse, { planId: pulledPlan?.plan_id ?? null, planState: pulledPlan?.plan_state ?? null }),
        clientValidation: clientResult,
        scopeDimensionsPresent: scopeKeys,
        automationBucket: automation,
        automationSlotFieldOnWireItem: storyboardItem ? storyboardItem.automation_slot_present : null,
        storyboardItem,
        platformItem,
        itemSlugs: planItems.map((item) => item.slug),
      },
      assertion: {
        pass,
        created: createResponse.status === 201,
        pulled: pullResponse?.status === 200,
        clientState: clientResult?.state ?? null,
        clientCode: clientResult?.code ?? null,
        sixScopeDimensions: scopeKeys.length === 6,
        automationBucketHasStoryboard: Array.isArray(automation) && automation.includes('storyboard'),
        automationSlotFieldOnWireItem: storyboardItem ? storyboardItem.automation_slot_present : null,
        automationSlotNote: 'Server wire item omits optional automation_slot (observed false); enable_automation:true is reflected in sanbao_resource_mapping["自动化"] containing storyboard.',
        wirePayloadSha256Recomputed: Boolean(wire && wire.recomputed && /^[0-9a-f]{64}$/u.test(wire.recomputed)),
        wirePayloadSha256MatchesAll: Boolean(wire && wire.matchesEnvelopeWire && wire.matchesEnvelopePayload && wire.matchesHintExpectedWire && wire.matchesHintExpectedPayload),
      },
    }
  })

  // C3 — real .sagepack artifact, legacy-format fail-closed, Security-001, receipt.
  await runStage('C3', async () => {
    let artifactResponse = null
    let c3Client = null
    let itemForArtifact = null
    let itemSlugB = null
    if (planCode && planItems.length > 0) {
      itemForArtifact = planItems.find((item) => item.slug === 'platform-general-compliance-pack') ?? planItems[0]
      if (itemForArtifact) {
        itemSlugB = { ...itemForArtifact, slug: 'slug-b' }
        artifactResponse = await desktopGet(`/api/desktop/store/access-plans/${encodeURIComponent(planCode)}/artifacts/${encodeURIComponent(itemForArtifact.slug)}`)
        if (artifactResponse.status === 200 && artifactResponse.json) {
          c3Client = callClientHarness(clientHarness.bundlePath, {
            mode: 'c3',
            pulled: artifactResponse.json,
            expectedPlanCode: planCode,
            item: itemForArtifact,
            itemSlugB,
            publicKeyPem: resources.key.publicKeyPem,
            privateKeyPath: resources.key.privateKeyPath,
            mountRoot: join(resources.extract.dest, 'h4-mount-root'),
            kid: resources.key.kid,
          })
        }
      }
    }
    let receiptObserved = null
    let receiptAssertion = { attempted: false, pass: false }
    if (planCode && pulledPlan && planItems.length > 0) {
      const kbMountOk = c3Client?.mount?.attempted === true && c3Client?.mount?.success === true
      const receiptItems = planItems.map((item) => {
        if (item.slug === itemForArtifact?.slug) {
          if (kbMountOk) {
            return {
              slug: item.slug,
              asset_kind: item.asset_kind,
              required: item.required !== false,
              state: 'succeeded',
              retained_safe: true,
              reason_code: '',
              message: 'Epoch 1.4 sagepack verified via OfficialPublicKeyRing, imported and physically mounted.',
            }
          }
          return {
            slug: item.slug,
            asset_kind: item.asset_kind,
            required: item.required !== false,
            state: 'failed',
            retained_safe: false,
            reason_code: c3Client?.realSagepackImport?.code || c3Client?.realArtifactVerify?.code || 'artifact-not-mounted',
            message: 'Epoch 1.4 artifact was not mounted by the host.',
          }
        }
        return {
          slug: item.slug,
          asset_kind: item.asset_kind,
          required: item.required !== false,
          state: 'pending',
          retained_safe: false,
          reason_code: 'not-exercised-in-artifact-harness',
          message: `${item.asset_kind} item is not mounted by the artifact download harness.`,
        }
      })
      const rawReceiptRequest = {
        idempotency_key: randomUUID(),
        host_instance_id: 'h4-wire-host',
        host_version: '0.3.0',
        plan_sha256: pulledPlan.envelope.wire_payload_sha256,
        retain_safe_components: kbMountOk,
        retained_safe_components: kbMountOk,
        reported_at: new Date().toISOString(),
        items: receiptItems,
      }
      const validated = callClientHarness(clientHarness.bundlePath, {
        mode: 'receipt',
        request: rawReceiptRequest,
        expectedPlanSha256: pulledPlan.envelope.wire_payload_sha256,
      })
      let postResult = null
      let parsedReceipt = null
      if (validated.valid && validated.normalized) {
        postResult = await httpJson({
          port: actualDjangoPort,
          path: `/api/desktop/store/access-plans/${encodeURIComponent(planCode)}/receipt`,
          method: 'POST',
          headers: { ...desktopAuthHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(validated.normalized),
        })
        if (postResult.status === 200 && postResult.json) {
          parsedReceipt = callClientHarness(clientHarness.bundlePath, {
            mode: 'receipt',
            response: postResult.json,
            expectedPlanSha256: pulledPlan.envelope.wire_payload_sha256,
          })
        }
      }
      receiptObserved = {
        requestedFields: Object.keys(rawReceiptRequest),
        requestValidated: validated.valid,
        post: postResult === null ? null : compactHttpResult(postResult, { planCode: postResult.json?.plan_code ?? null, planState: postResult.json?.plan_state ?? null }),
        parsed: parsedReceipt,
      }
      const receiptKbItem = parsedReceipt?.items?.find((it) => it.slug === itemForArtifact?.slug) ?? null
      receiptAssertion = {
        attempted: true,
        pass: validated.valid === true
          && postResult !== null && postResult.status === 200
          && parsedReceipt !== null && parsedReceipt.parsed === true
          && parsedReceipt.receipt?.resolvedHostSignatureVerificationState === 'unverified'
          && receiptKbItem !== null
          && receiptKbItem.state === (kbMountOk ? 'succeeded' : 'failed'),
      }
    }
    const realResp = c3Client?.response ?? null
    const realVerify = c3Client?.realArtifactVerify ?? null
    const sec = c3Client?.security001 ?? null
    const mountObserved = c3Client?.mount ?? null
    const failClosedObserved = Boolean(realVerify && realVerify.ok === false)
    const security001Pass = Boolean(sec && sec.exportedOk === true
      && sec.controlMatchedSlug?.ok === true
      && sec.crossSlugMatchedSlugB?.ok === false
      && sec.crossSlugMatchedSlugB?.code === 'sagepack-slug-mismatch'
      && sec.crossKindMatchedKind?.ok === false
      && sec.crossKindMatchedKind?.code === 'sagepack-artifact-kind-mismatch'
      && sec.remoteManifestSlugBinding?.ok === false
      && sec.remoteManifestSlugBinding?.code === 'artifact-slug-mismatch')
    const preconditionFailures = []
    if (!realResp) preconditionFailures.push('artifact-response-missing')
    if (realVerify?.ok !== true) preconditionFailures.push('real-artifact-verify:' + (realVerify?.code ?? 'not-run'))
    if (c3Client?.clientParse?.parseDesktopAccessPlanArtifactResponse !== true) preconditionFailures.push('parseDesktopAccessPlanArtifactResponse:null')
    if (realResp?.containsForbiddenArtifactTrustField !== false) preconditionFailures.push('containsForbiddenArtifactTrustField:' + String(realResp?.containsForbiddenArtifactTrustField))
    if (realResp?.hasPinnedPublicKeyPem !== false) preconditionFailures.push('hasPinnedPublicKeyPem:' + String(realResp?.hasPinnedPublicKeyPem))
    if (realResp?.hasSagepackPublicKeyPem !== false) preconditionFailures.push('hasSagepackPublicKeyPem:' + String(realResp?.hasSagepackPublicKeyPem))
    if (c3Client?.realSagepackImport?.ok !== true) preconditionFailures.push('importSagepack:' + (c3Client?.realSagepackImport?.code ?? 'not-run'))
    const mountSuccess = Boolean(mountObserved && mountObserved.attempted === true && mountObserved.success === true)
    if (preconditionFailures.length === 0 && !mountSuccess) preconditionFailures.push('real-mount:not-succeeded')
    const pass = artifactResponse?.status === 200
      && preconditionFailures.length === 0
      && mountSuccess
      && security001Pass
      && receiptAssertion.pass
    const blockerCode = pass
      ? null
      : (realVerify?.ok === false
          ? realVerify.code
          : (c3Client?.realSagepackImport?.ok === false
              ? c3Client.realSagepackImport.code
              : (!security001Pass ? 'security001-boundary-failed' : (!receiptAssertion.pass ? 'receipt-verification-failed' : (preconditionFailures[0] ?? null)))))
    const blockedBy = pass
      ? null
      : (preconditionFailures.length > 0
          ? 'sage20_head_artifact_download_verify_or_mount_blocked'
          : (!security001Pass ? 'security001_boundary_failed' : (!receiptAssertion.pass ? 'receipt_verification_failed' : null)))
    return {
      requested: evidence.requested.C3,
      observed: {
        artifactHttp: artifactResponse === null ? null : compactHttpResult(artifactResponse, {
          bundleSlug: artifactResponse.json?.bundle?.slug ?? null,
          assetKind: artifactResponse.json?.bundle?.asset_kind ?? null,
        }),
        rawResponse: realResp,
        clientParse: c3Client?.clientParse ?? null,
        realArtifactVerify: realVerify,
        slugBRealArtifactVerify: c3Client?.slugBRealArtifactVerify ?? null,
        realSagepackImport: c3Client?.realSagepackImport ?? null,
        mount: mountObserved,
        preconditionFailures,
        blockedBy,
        blockerCode,
        legacyFormatFailClosed: failClosedObserved,
        security001: sec,
        receipt: receiptObserved,
      },
      assertion: {
        pass,
        artifactHttp200: artifactResponse?.status === 200,
        blockedBy,
        blockerCode,
        preconditionFailures,
        realArtifactVerifyOk: realVerify?.ok === true,
        parsedArtifactOk: c3Client?.clientParse?.parseDesktopAccessPlanArtifactResponse === true,
        containsForbiddenArtifactTrustField: realResp?.containsForbiddenArtifactTrustField ?? null,
        hasPinnedPublicKeyPem: realResp?.hasPinnedPublicKeyPem ?? null,
        hasSagepackPublicKeyPem: realResp?.hasSagepackPublicKeyPem ?? null,
        realSagepackImportOk: c3Client?.realSagepackImport?.ok === true,
        mountAttempted: mountObserved?.attempted === true,
        mountSuccess,
        legacyWireFailClosed: failClosedObserved,
        security001Pass,
        receiptPass: receiptAssertion.pass,
        receiptHostSignatureVerificationState: receiptObserved?.parsed?.receipt?.resolvedHostSignatureVerificationState ?? null,
      },
    }
  })

  // C4 — unpublished required dependency -> 422 REQUIRED_DEPENDENCY_UNAVAILABLE + reason copy.
  await runStage('C4', async () => {
    const response = await sellerPostPlan({
      operating_scope: REQUEST_SCOPE,
      selected_slugs: ['voc-nps-estimation'],
    })
    const reasonMap = callClientHarness(clientHarness.bundlePath, {
      mode: 'reason',
      items: [{ code: 'REQUIRED_DEPENDENCY_UNAVAILABLE', what: '安装接入项' }],
    })
    const copy = reasonMap.REQUIRED_DEPENDENCY_UNAVAILABLE
    const serverCode = response.json?.error?.code ?? null
    const pass = response.status === 422
      && serverCode === 'REQUIRED_DEPENDENCY_UNAVAILABLE'
      && Boolean(copy && typeof copy.described === 'string' && copy.described.includes('占位缺口'))
    return {
      requested: evidence.requested.C4,
      observed: {
        http: compactHttpResult(response, { serverCode, serverMessage: response.json?.error?.message?.slice(0, 300) ?? null }),
        reasonCopy: copy,
      },
      assertion: { pass, http422: response.status === 422, codeMatch: serverCode === 'REQUIRED_DEPENDENCY_UNAVAILABLE', sellerCopyPresent: Boolean(copy && copy.described) },
    }
  })

  // C5 — unreviewed supply -> 409 OFFICIAL_REVIEW_PUBLISH_REQUIRED -> governance_gate_block.
  await runStage('C5', async () => {
    const create = await sellerPostPlan({
      operating_scope: REQUEST_SCOPE,
      selected_slugs: ['safety-distance-measure'],
    })
    const createdCode = create.json?.access_plan?.plan_code ?? null
    let artifactResponse = null
    if (create.status === 201 && createdCode) {
      artifactResponse = await desktopGet(`/api/desktop/store/access-plans/${encodeURIComponent(createdCode)}/artifacts/safety-distance-measure`)
    }
    const reasonMap = callClientHarness(clientHarness.bundlePath, {
      mode: 'reason',
      items: [{ code: 'OFFICIAL_REVIEW_PUBLISH_REQUIRED', what: '拉取资产包' }],
    })
    const copy = reasonMap.OFFICIAL_REVIEW_PUBLISH_REQUIRED
    const serverCode = artifactResponse?.json?.error?.code ?? null
    const pass = create.status === 201
      && artifactResponse !== null && artifactResponse.status === 409
      && serverCode === 'OFFICIAL_REVIEW_PUBLISH_REQUIRED'
      && copy?.officialGate?.http === 409
      && copy?.officialGate?.semanticClass === 'governance_gate_block'
      && Boolean(copy?.governanceCopy)
    return {
      requested: evidence.requested.C5,
      observed: {
        create: compactHttpResult(create, { planCode: createdCode }),
        artifactPull: artifactResponse === null ? null : compactHttpResult(artifactResponse, {
          serverCode,
          serverMessage: artifactResponse.json?.error?.message?.slice(0, 300) ?? null,
        }),
        reasonCopy: copy,
      },
      assertion: {
        pass,
        planCreated: create.status === 201,
        http409: artifactResponse?.status === 409,
        codeMatch: serverCode === 'OFFICIAL_REVIEW_PUBLISH_REQUIRED',
        semanticClass: copy?.officialGate?.semanticClass ?? null,
        governanceGateBlock: copy?.officialGate?.semanticClass === 'governance_gate_block',
      },
    }
  })

  // C6 — real MCP tools/list with seeded StoreApiKey.
  await runStage('C6', async () => {
    const response = await httpJson({
      port: actualDjangoPort,
      path: '/mcp/v1',
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    const tools = Array.isArray(response.json?.result?.tools) ? response.json.result.tools : []
    const names = tools.map((tool) => tool && tool.name).filter((name) => typeof name === 'string')
    const headlessSource = readFileSync(join(REPO_ROOT, 'apps/sage-shell/src/main/domain/headless-workflow-executor.ts'), 'utf8')
    const requiredTools = ['sage_quote', 'sage_run', 'sage_get_run']
    const requiredInSource = requiredTools.filter((name) => headlessSource.includes(name))
    const missingRequired = requiredTools.filter((name) => !names.includes(name))
    const hiddenExposed = names.includes('sage_provide_input')
    const pass = response.status === 200
      && names.length === 10
      && requiredInSource.length === 3
      && missingRequired.length === 0
      && hiddenExposed === false
    return {
      requested: evidence.requested.C6,
      observed: {
        http: compactHttpResult(response),
        toolCount: names.length,
        tools: names,
        requiredInHeadlessExecutorSource: requiredInSource,
        missingRequired,
        hiddenExposed,
      },
      assertion: {
        pass,
        http200: response.status === 200,
        count10: names.length === 10,
        requiredAllPresent: missingRequired.length === 0,
        sageProvideInputAbsent: hiddenExposed === false,
        headlessRequiredSourceMatches: requiredInSource.length === 3,
      },
    }
  })

  // C7 — phone-only verified JWT without verified email -> 403 desktop-account-not-linked.
  await runStage('C7', async () => {
    const phoneToken = resources.oidc.mintToken({
      sub: 'h4-phone-only-sub',
      scope: FULL_SCOPE,
      phone_number: '+8613800138000',
      phone_number_verified: true,
    })
    const response = await httpJson({
      port: actualDjangoPort,
      path: '/api/desktop/account',
      method: 'GET',
      headers: { ...DESKTOP_HEADERS, Authorization: `Bearer ${phoneToken}` },
    })
    const code = response.json?.code ?? null
    const pass = response.status === 403 && code === 'desktop-account-not-linked'
    return {
      requested: evidence.requested.C7,
      observed: {
        http: compactHttpResult(response),
        claimsObserved: { phone_number_verified: true, hasEmailVerifiedTrue: false, phone_number_present: true },
      },
      assertion: { pass, http403: response.status === 403, codeMatch: code === 'desktop-account-not-linked' },
    }
  })

  // C8 — real _erase_account(), new-iat JWT -> 401 account_deleted, client purge, survivor intact.
  await runStage('C8', async () => {
    const baselineToken = resources.oidc.mintToken({ sub: 'h4-victim-sub', scope: FULL_SCOPE })
    const baseline = await httpJson({
      port: actualDjangoPort,
      path: '/api/desktop/account',
      method: 'GET',
      headers: { ...DESKTOP_HEADERS, Authorization: `Bearer ${baselineToken}` },
    })
    const eraseStartedAt = Math.floor(Date.now() / 1000)
    const erased = await eraseAccount({ userId: victim.userId })
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1100))
    const newIat = Math.floor(Date.now() / 1000)
    const revokedToken = resources.oidc.mintToken({
      sub: 'h4-victim-sub',
      scope: FULL_SCOPE,
      iat: newIat,
      jti: `h4-post-erase-${randomUUID()}`,
    })
    const revokedResponse = await httpJson({
      port: actualDjangoPort,
      path: '/api/desktop/account',
      method: 'GET',
      headers: { ...DESKTOP_HEADERS, Authorization: `Bearer ${revokedToken}` },
    })
    const purge = callClientHarness(clientHarness.bundlePath, {
      mode: 'c8-purge',
      sageRoot: join(resources.extract.dest, 'h4-sage-root'),
      victim: { issuer: XSTACK_DEFAULTS.oidcIssuer, subject: 'h4-victim-sub' },
      owner: { issuer: XSTACK_DEFAULTS.oidcIssuer, subject: 'h4-survivor-sub' },
    })
    const expectedSurvivorKey = sha256Hex(`${XSTACK_DEFAULTS.oidcIssuer}|h4-survivor-sub`)
    const expectedVictimKey = sha256Hex(`${XSTACK_DEFAULTS.oidcIssuer}|h4-victim-sub`)
    const code = revokedResponse.json?.code ?? null
    const reason = revokedResponse.json?.reason ?? null
    const ownerIntact = purge.survivorOwnerKey === expectedSurvivorKey
      && purge.durable.ledgerExists === true
      && purge.durable.inboxExists === true
      && purge.durable.ledgerBytesUnchanged === true
      && purge.durable.inboxBytesUnchanged === true
      && purge.durable.survivorLedgerSlotEqual === true
      && purge.durable.survivorInboxSlotEqual === true
    const residueGone = purge.residueGone.cache && purge.residueGone.scratch && purge.residueGone.pendingInputs
    const pass = baseline.status === 200
      && erased.erased === true
      && erased.desktopTokenRevocations >= 1
      && newIat > eraseStartedAt
      && revokedResponse.status === 401
      && code === 'desktop-token-revoked'
      && reason === 'account_deleted'
      && purge.reason === 'token-revoked'
      && purge.complete === true
      && purge.memoryCleared === true
      && purge.failedPaths.length === 0
      && purge.removedCount >= 3
      && residueGone
      && purge.victimOwnerKey === expectedVictimKey
      && ownerIntact
      && purge.durable.victimLedgerSlotPreserved === true
      && purge.durable.victimInboxSlotPreserved === true
    return {
      requested: evidence.requested.C8,
      observed: {
        baseline: compactHttpResult(baseline),
        erased,
        newJwtIat: newIat,
        eraseStartedAt,
        revokedResponse: compactHttpResult(revokedResponse, { reason: revokedResponse.json?.reason ?? null }),
        clientPurge: purge,
        ownerKeyChecks: {
          victimKeyMatches: purge.victimOwnerKey === expectedVictimKey,
          survivorKeyMatches: purge.survivorOwnerKey === expectedSurvivorKey,
        },
      },
      assertion: {
        pass,
        baseline200: baseline.status === 200,
        eraseSucceeded: erased.erased === true && erased.desktopTokenRevocations >= 1,
        newIatAfterErase: newIat > eraseStartedAt,
        revoked401: revokedResponse.status === 401,
        codeMatch: code === 'desktop-token-revoked',
        reasonMatch: reason === 'account_deleted',
        purgeComplete: purge.complete === true && purge.failedPaths.length === 0,
        residueRemoved: residueGone,
        survivorOwnerDataIntact: ownerIntact,
      },
    }
  })
} catch (error) {
  fatalError = safeError(error, 1200)
} finally {
  const cleanup = { attempted: true }
  try {
    cleanup.result = await cleanupAll()
  } catch (error) {
    cleanup.error = safeError(error, 1200)
  }
  const lsof = spawnSync('lsof', ['-nP', '-iTCP:55433', '-sTCP:LISTEN'], { encoding: 'utf8', timeout: 10_000 })
  cleanup.checks = {
    pg16Port55433Listening: await isTcpOpen(55433),
    lsofPort55433Stdout: (lsof.stdout ?? '').trim(),
    lsofPort55433ExitCode: typeof lsof.status === 'number' ? lsof.status : null,
    pgDirExists: existsSync(XSTACK_DEFAULTS.pgDir),
    sourceDirExists: existsSync(XSTACK_DEFAULTS.extractDest),
    tempKeyDirExists: resources.key ? existsSync(dirname(resources.key.privateKeyPath)) : false,
    djangoPortListening: resources.django ? await isTcpOpen(resources.django.port) : false,
    oidcPortListening: resources.oidc ? await isTcpOpen(resources.oidc.port) : false,
  }
  cleanup.pass = cleanup.result?.cleaned === true
    && cleanup.checks.pg16Port55433Listening === false
    && cleanup.checks.pgDirExists === false
    && cleanup.checks.sourceDirExists === false
    && cleanup.checks.tempKeyDirExists === false
    && cleanup.checks.djangoPortListening === false
    && cleanup.checks.oidcPortListening === false
  evidence.cleanup = cleanup
  if (fatalError) evidence.fatalError = fatalError

  const ids = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8']
  const perCheck = {}
  let passed = 0
  for (const id of ids) {
    const pass = evidence.assertions[id]?.pass === true
    perCheck[id] = pass
    if (pass) passed += 1
  }
  evidence.summary = {
    passed,
    total: ids.length,
    allPassed: passed === ids.length && cleanup.pass === true && !fatalError,
    perCheck,
    cleanupPassed: cleanup.pass,
  }
  try {
    mkdirSync(EVIDENCE_DIR, { recursive: true })
    writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
  } catch (error) {
    console.error(`failed to write evidence: ${safeError(error)}`)
    process.exitCode = 1
  }
  console.log(JSON.stringify({
    evidencePath: EVIDENCE_PATH,
    summary: evidence.summary,
    cleanup: { pass: cleanup.pass, checks: cleanup.checks, stopped: cleanup.result?.stopped ?? null },
  }, null, 2))
  if (!evidence.summary.allPassed) process.exitCode = 1
}
