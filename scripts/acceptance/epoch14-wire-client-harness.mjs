/**
 * Builds and invokes the esbuild-bundled real desktop client harness for Epoch 1.4 wire checks.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { nodeCommand } from '../lib/real-node.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = execFileSync('git', ['-C', HERE, 'rev-parse', '--show-toplevel'], {
  encoding: 'utf8', timeout: 15_000,
}).trim()
const ESBUILD = join(REPO_ROOT, 'apps', 'sage-shell', 'node_modules', '.bin', 'esbuild')

function buildClientHarness() {
  const imports = [
    `import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'`,
    `import { join } from 'node:path'`,
    `import { createHash } from 'node:crypto'`,
    `import { verifyAndParsePulledAccessPlan, verifyDownloadedAccessPlanArtifact, parseDesktopAccessPlanArtifactResponse, containsForbiddenArtifactTrustField } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/commerce/desktop-store-access-plan.ts'))}`,
    `import { validateStoreExecutionScope, computeWirePayloadSha256, validateAccessReceiptReportRequest, parseDesktopAccessReceiptReportResponse, resolveHostSignatureVerificationState } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/commerce/desktop-store-access-plan-validation.ts'))}`,
    `import { importSagepack, exportSagepack } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/knowledge/sagepack-bundle.ts'))}`,
    `import { mountSingleAccessPlanItem } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/commerce/access-plan-item-mount-executor.ts'))}`,
    `import { createPlaybookStore } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/knowledge/playbook-store.ts'))}`,
    `import { readKnowledgeEntries } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/knowledge/knowledge-store.ts'))}`,
    `import { ensureSageDirectoriesSync, resolveSagePaths } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/profile/paths.ts'))}`,
    `import { setSagepackTrustRingForTests } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/knowledge/sagepack-trust-ring.ts'))}`,
    `import { SESSION_RESIDUE_CACHE_DIRS, resolveCommerceOwner, writeOwnerSlot, readOwnerSlot } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/commerce/owner-envelope.ts'))}`,
    `import { purgeSessionResidue } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/main/security/session-purge.ts'))}`,
    `import { ACCESS_PLAN_REFUSAL_COPY, GOVERNANCE_GATE_COPY, OFFICIAL_REVIEW_PUBLISH_GATE, describeReasonFamily, explainRefusal } from ${JSON.stringify(join(REPO_ROOT, 'apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts'))}`,
  ].join('\n')

  const body = String.raw`
function outcome(value) {
  if (value && value.ok === true) return { ok: true, code: null, verifiedSha256: value.verifiedSha256 ?? null }
  return {
    ok: false,
    code: value && typeof value.code === 'string' ? value.code : 'unknown',
    message: value && typeof value.message === 'string' ? value.message.slice(0, 240) : undefined,
  }
}
function trustPaths(value, path = '$', out = [], depth = 0) {
  if (depth > 64 || value === null || typeof value !== 'object') return out
  if (Array.isArray(value)) {
    value.forEach((item, index) => trustPaths(item, path + '[' + index + ']', out, depth + 1))
    return out
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'pinnedPublicKeyPem' || key === 'publicKeyPem' || key === 'trustSelfSigned') {
      out.push(path + '.' + key)
    }
    if (child !== null && typeof child === 'object') trustPaths(child, path + '.' + key, out, depth + 1)
  }
  return out
}
function trustRing(pem, kid) {
  return {
    ring_version: '1',
    keys: [{
      key_id: kid,
      signature_alg: 'ed25519',
      public_key_pem: pem,
      status: 'active',
      introduced_epoch: '1.4',
    }],
  }
}
function hashFile(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}
try {
  const req = JSON.parse(readFileSync(0, 'utf8'))
  let result
  if (req.mode === 'c2') {
    const pulled = req.pulled
    const verified = verifyAndParsePulledAccessPlan(pulled, {
      requestedPlanCode: req.requestedPlanCode,
      expectedAccountId: req.expectedAccountId,
      nowMs: Date.now(),
    })
    const rawPayload = pulled && pulled.envelope ? pulled.envelope.payload : null
    const parsedScope = validateStoreExecutionScope(rawPayload ? rawPayload.operating_scope : null)
    const recomputed = computeWirePayloadSha256(rawPayload)
    const rawItems = rawPayload && Array.isArray(rawPayload.items) ? rawPayload.items : []
    const mapping = rawPayload ? rawPayload.sanbao_resource_mapping : null
    result = {
      state: verified.state,
      code: verified.state === 'refused' ? verified.code : null,
      frozenPlanDigest: verified.state === 'read' ? (verified.data.frozenPlanDigest ?? verified.frozenPlanDigest ?? null) : null,
      scopeValid: parsedScope !== null,
      scopeKeys: parsedScope ? Object.keys(parsedScope) : [],
      scopeDimensionsPresent: ['brand', 'market', 'channel', 'product', 'period', 'campaign'].filter((k) => parsedScope && Object.prototype.hasOwnProperty.call(parsedScope, k)),
      wireChecks: {
        recomputed,
        envelopeWire: pulled && pulled.envelope ? pulled.envelope.wire_payload_sha256 ?? null : null,
        envelopePayloadSha: pulled && pulled.envelope ? pulled.envelope.payload_sha256 ?? null : null,
        hintExpectedWire: pulled && pulled.verification_hint ? pulled.verification_hint.expected_wire_payload_sha256 ?? null : null,
        hintExpectedPayload: pulled && pulled.verification_hint ? pulled.verification_hint.expected_payload_sha256 ?? null : null,
        matchesEnvelopeWire: recomputed !== null && pulled && pulled.envelope && recomputed === pulled.envelope.wire_payload_sha256,
        matchesEnvelopePayload: recomputed !== null && pulled && pulled.envelope && recomputed === pulled.envelope.payload_sha256,
        matchesHintExpectedWire: recomputed !== null && pulled && pulled.verification_hint && recomputed === pulled.verification_hint.expected_wire_payload_sha256,
        matchesHintExpectedPayload: recomputed !== null && pulled && pulled.verification_hint && recomputed === pulled.verification_hint.expected_payload_sha256,
      },
      mappingAutomation: mapping ? mapping['自动化'] : null,
      mappingBuckets: mapping ? Object.keys(mapping) : [],
      items: rawItems.map((it) => ({
        slug: it.slug,
        asset_kind: it.asset_kind,
        automation_slot_present: Object.prototype.hasOwnProperty.call(it, 'automation_slot'),
        automation_slot: it.automation_slot ?? null,
        dependency_tier: it.dependency_tier,
        required: it.required,
        delivery_mode: it.artifact_delivery ? it.artifact_delivery.delivery_mode : null,
        has_artifact_sha256: Boolean(it.artifact_delivery && typeof it.artifact_delivery.artifact_sha256 === 'string'),
      })),
      payloadItemCount: verified.state === 'read' ? verified.data.envelope.payload.items.length : 0,
      planState: pulled ? pulled.plan_state : null,
    }
  } else if (req.mode === 'c3') {
    const pulled = req.pulled
    const bundle = pulled && pulled.bundle ? pulled.bundle : {}
    const sp = bundle.sagepackBundle && typeof bundle.sagepackBundle === 'object' ? bundle.sagepackBundle : {}
    const manifest = sp.manifest && typeof sp.manifest === 'object' ? sp.manifest : {}
    const ring = trustRing(req.publicKeyPem, req.kid)
    const parsedArtifact = parseDesktopAccessPlanArtifactResponse(pulled, req.expectedPlanCode)
    const realOutcome = verifyDownloadedAccessPlanArtifact({
      expectedPlanCode: req.expectedPlanCode, item: req.item, pulled,
    })
    const slugBOutcome = verifyDownloadedAccessPlanArtifact({
      expectedPlanCode: req.expectedPlanCode, item: req.itemSlugB, pulled,
    })
    const realImport = importSagepack(sp, {
      trustRing: ring, expectedSlug: req.item.slug, expectedArtifactKind: 'knowledge_base',
    })
    const privateKeyPem = readFileSync(req.privateKeyPath, 'utf8')
    const exported = exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z',
      expert: { id: 'slug-a', name: 'H4 slug a', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      files: [{ path: 'readme.txt', content: 'h4 Security-001 signed fixture' }],
      bundleId: 'slug-a', artifactKind: 'knowledge_base',
    }, { privateKeyPem, kid: req.kid })
    let control = null
    let crossSlug = null
    let crossKind = null
    let remoteSynth = null
    if (exported.ok) {
      control = importSagepack(exported.bundle, {
        trustRing: ring, expectedSlug: 'slug-a', expectedArtifactKind: 'knowledge_base',
      })
      crossSlug = importSagepack(exported.bundle, {
        trustRing: ring, expectedSlug: 'slug-b', expectedArtifactKind: 'knowledge_base',
      })
      crossKind = importSagepack(exported.bundle, {
        trustRing: ring, expectedSlug: 'slug-a', expectedArtifactKind: 'extension_package',
      })
      const bundleSha = computeWirePayloadSha256(exported.bundle)
      const itemB = {
        ...req.itemSlugB,
        asset_kind: 'knowledge_base',
        artifact_delivery: {
          delivery_mode: 'signed_sagepack_archive',
          signature_alg: 'ed25519',
          artifact_sha256: bundleSha,
        },
      }
      const synthPulled = {
        plan_code: req.expectedPlanCode,
        artifact_delivery: itemB.artifact_delivery,
        bundle: {
          asset_kind: 'knowledge_base',
          ownershipScope: 'sage_pack',
          sagepackBundle: exported.bundle,
        },
      }
      remoteSynth = verifyDownloadedAccessPlanArtifact({
        expectedPlanCode: req.expectedPlanCode, item: itemB, pulled: synthPulled,
      })
    }
    const hasPinned = Boolean(bundle && Object.prototype.hasOwnProperty.call(bundle, 'pinnedPublicKeyPem'))
    const hasNestedPublicKey = Boolean(sp && Object.prototype.hasOwnProperty.call(sp, 'publicKeyPem'))
    const forbiddenPresent = containsForbiddenArtifactTrustField(pulled)
    const parseOk = parsedArtifact !== null
    const verifyOk = Boolean(realOutcome && realOutcome.ok === true)
    const importOk = Boolean(realImport && realImport.ok === true)
    const mountPrereqs = verifyOk && parseOk && !forbiddenPresent && !hasPinned && !hasNestedPublicKey && importOk
    let mount = { attempted: false, success: false, skippedReason: mountPrereqs ? null : 'preconditions-not-met' }
    if (mountPrereqs) {
      mount.attempted = true
      try {
        rmSync(req.mountRoot, { recursive: true, force: true })
        mkdirSync(req.mountRoot, { recursive: true })
        const paths = resolveSagePaths({ home: join(req.mountRoot, 'home'), root: join(req.mountRoot, 'sage'), platform: 'darwin' })
        ensureSageDirectoriesSync(paths)
        const playbookStore = createPlaybookStore({ now: () => '2026-12-24T00:00:00Z' })
        setSagepackTrustRingForTests([ring.keys[0]])
        const spec = { ownershipScope: 'sage_pack', sagepackBundle: sp }
        const mounted = await mountSingleAccessPlanItem(
          { paths, playbookStore },
          {
            planCode: req.expectedPlanCode, item: req.item, compatible: true, baseAuthorized: true,
            knowledgeBaseIdBySlug: new Map(), specs: { knowledgeBases: { [req.item.slug]: spec } },
          },
        )
        const entries = mounted.mountedKnowledgeBaseId ? readKnowledgeEntries(paths.root, mounted.mountedKnowledgeBaseId) : null
        mount.success = mounted.physicalMounted === true && mounted.rawState === 'succeeded' && entries !== null
        mount.rawState = mounted.rawState ?? null
        mount.physicalMounted = mounted.physicalMounted === true
        mount.reasonCode = mounted.reasonCode ?? null
        mount.entryCount = entries === null ? null : entries.length
      } catch (error) {
        mount.success = false
        mount.error = String(error && error.message ? error.message : error).slice(0, 300)
      }
    }
    result = {
      response: {
        topLevelKeys: Object.keys(pulled || {}),
        bundleKeys: Object.keys(bundle),
        sagepackBundleKeys: Object.keys(sp),
        manifestKeys: Object.keys(manifest),
        hasPinnedPublicKeyPem: Boolean(bundle && Object.prototype.hasOwnProperty.call(bundle, 'pinnedPublicKeyPem')),
        hasPublicKeyPem: Boolean(bundle && Object.prototype.hasOwnProperty.call(bundle, 'publicKeyPem')),
        hasSagepackPublicKeyPem: Boolean(sp && Object.prototype.hasOwnProperty.call(sp, 'publicKeyPem')),
        hasSagepackPayload: Boolean(sp && Object.prototype.hasOwnProperty.call(sp, 'payload')),
        hasSagepackTopLevelSignature: Boolean(sp && Object.prototype.hasOwnProperty.call(sp, 'signature')),
        containsForbiddenArtifactTrustField: containsForbiddenArtifactTrustField(pulled),
        trustFieldPaths: trustPaths(pulled),
      },
      clientParse: {
        parseDesktopAccessPlanArtifactResponse: parsedArtifact !== null,
      },
      realArtifactVerify: outcome(realOutcome),
      slugBRealArtifactVerify: outcome(slugBOutcome),
      realSagepackImport: outcome(realImport),
      security001: {
        exportedOk: Boolean(exported.ok),
        exportedCode: exported.ok ? null : exported.code,
        controlMatchedSlug: outcome(control),
        crossSlugMatchedSlugB: outcome(crossSlug),
        crossKindMatchedKind: outcome(crossKind),
        remoteManifestSlugBinding: outcome(remoteSynth),
      },
      mount,
    }
  } else if (req.mode === 'receipt') {
    if (req.request) {
      const normalized = validateAccessReceiptReportRequest(req.request, req.expectedPlanSha256 ? { expectedPlanSha256: req.expectedPlanSha256 } : undefined)
      result = { valid: normalized !== null, normalized }
    } else {
      const parsed = parseDesktopAccessReceiptReportResponse(req.response, req.expectedPlanSha256 ? { expectedPlanSha256: req.expectedPlanSha256 } : undefined)
      if (parsed === null) {
        result = { parsed: false }
      } else {
        result = {
          parsed: true,
          plan_code: parsed.plan_code,
          plan_state: parsed.plan_state,
          idempotent_replay: parsed.idempotent_replay,
          receipt: {
            receipt_id: parsed.receipt.receipt_id,
            overall_state: parsed.receipt.overall_state,
            host_key_id: parsed.receipt.host_key_id ?? null,
            rawHasHostSignatureVerificationState: parsed.receipt.host_signature_verification_state !== undefined,
            rawHostSignatureVerificationState: parsed.receipt.host_signature_verification_state ?? null,
            resolvedHostSignatureVerificationState: resolveHostSignatureVerificationState(parsed.receipt),
            itemCount: parsed.receipt.items.length,
            plan_sha256: parsed.receipt.plan_sha256,
          },
          items: parsed.receipt.items.map((it) => ({ slug: it.slug, state: it.state, required: it.required, reason_code: it.reason_code })),
        }
      }
    }
  } else if (req.mode === 'reason') {
    const entries = {}
    for (const item of req.items) {
      const code = item.code
      entries[code] = {
        described: describeReasonFamily(code),
        accessPlanCopy: Object.prototype.hasOwnProperty.call(ACCESS_PLAN_REFUSAL_COPY, code) ? ACCESS_PLAN_REFUSAL_COPY[code] : null,
        governanceCopy: Object.prototype.hasOwnProperty.call(GOVERNANCE_GATE_COPY, code) ? GOVERNANCE_GATE_COPY[code] : null,
        officialGate: code === 'OFFICIAL_REVIEW_PUBLISH_REQUIRED' ? OFFICIAL_REVIEW_PUBLISH_GATE : null,
        explained: explainRefusal(item.what || '操作被拒绝', code),
      }
    }
    result = entries
  } else if (req.mode === 'c8-purge') {
    const sageRoot = req.sageRoot
    rmSync(sageRoot, { recursive: true, force: true })
    mkdirSync(sageRoot, { recursive: true })
    const victimOwner = resolveCommerceOwner(() => req.victim)
    const survivorOwner = resolveCommerceOwner(() => req.owner)
    const residuePaths = {
      cache: join(sageRoot, 'cache', 'session-victim.bin'),
      scratch: join(sageRoot, 'scratch', 'kickoff-victim.txt'),
      pendingInputs: join(sageRoot, 'pending-inputs', 'input-victim.json'),
    }
    mkdirSync(join(sageRoot, 'cache'), { recursive: true })
    mkdirSync(join(sageRoot, 'scratch'), { recursive: true })
    mkdirSync(join(sageRoot, 'pending-inputs'), { recursive: true })
    mkdirSync(join(sageRoot, 'commerce'), { recursive: true })
    writeFileSync(residuePaths.cache, 'victim session residue')
    writeFileSync(residuePaths.scratch, 'victim scratch residue')
    writeFileSync(residuePaths.pendingInputs, '{"input":"victim"}')
    const ledgerPath = join(sageRoot, 'commerce', 'billing-account-state.v1.json')
    const inboxPath = join(sageRoot, 'commerce', 'inbox-state.v1.json')
    const victimLedger = { ledgerEntries: [{ id: 'v-1', amount: '5.00' }], updatedAt: '2026-12-24T00:00:00Z' }
    const survivorLedger = { ledgerEntries: [{ id: 'o-1', amount: '99.00' }, { id: 'o-2', amount: '1.00' }], updatedAt: '2026-12-24T00:00:00Z' }
    const victimInbox = { messages: [{ id: 'v-msg-1', text: 'victim inbox' }] }
    const survivorInbox = { messages: [{ id: 'o-msg-1', text: 'survivor inbox 1' }, { id: 'o-msg-2', text: 'survivor inbox 2' }] }
    const writeBoth = (filePath, schemaVersion, victimPayload, survivorPayload, updatedAt) => {
      writeOwnerSlot({ filePath, owner: victimOwner, schemaVersion, payload: victimPayload, updatedAt })
      writeOwnerSlot({ filePath, owner: survivorOwner, schemaVersion, payload: survivorPayload, updatedAt })
    }
    writeBoth(ledgerPath, 'sage.commerce.ledger.v1', victimLedger, survivorLedger, '2026-12-24T00:00:00Z')
    writeBoth(inboxPath, 'sage.commerce.inbox.v1', victimInbox, survivorInbox, '2026-12-24T00:00:00Z')
    const before = { ledger: hashFile(ledgerPath), inbox: hashFile(inboxPath) }
    const purgeResult = purgeSessionResidue({
      reason: 'token-revoked',
      sageRoot,
      cacheDirs: [...SESSION_RESIDUE_CACHE_DIRS],
      clearMemory: () => true,
    })
    const afterExists = { ledger: existsSync(ledgerPath), inbox: existsSync(inboxPath) }
    const afterHashes = {
      ledger: afterExists.ledger ? hashFile(ledgerPath) : null,
      inbox: afterExists.inbox ? hashFile(inboxPath) : null,
    }
    const survivorLedgerSlot = readOwnerSlot(ledgerPath, survivorOwner).slot
    const victimLedgerSlot = readOwnerSlot(ledgerPath, victimOwner).slot
    const survivorInboxSlot = readOwnerSlot(inboxPath, survivorOwner).slot
    const victimInboxSlot = readOwnerSlot(inboxPath, victimOwner).slot
    result = {
      reason: purgeResult.reason,
      complete: purgeResult.complete,
      memoryCleared: purgeResult.memoryCleared,
      removedCount: purgeResult.removedPaths.length,
      failedPaths: purgeResult.failedPaths,
      victimOwnerKey: victimOwner.ownerKey,
      survivorOwnerKey: survivorOwner.ownerKey,
      residueGone: {
        cache: !existsSync(residuePaths.cache),
        scratch: !existsSync(residuePaths.scratch),
        pendingInputs: !existsSync(residuePaths.pendingInputs),
      },
      durable: {
        ledgerExists: afterExists.ledger,
        inboxExists: afterExists.inbox,
        ledgerBytesUnchanged: before.ledger === afterHashes.ledger,
        inboxBytesUnchanged: before.inbox === afterHashes.inbox,
        survivorLedgerSlotEqual: JSON.stringify(survivorLedgerSlot ? survivorLedgerSlot.payload : null) === JSON.stringify(survivorLedger),
        victimLedgerSlotPreserved: JSON.stringify(victimLedgerSlot ? victimLedgerSlot.payload : null) === JSON.stringify(victimLedger),
        survivorInboxSlotEqual: JSON.stringify(survivorInboxSlot ? survivorInboxSlot.payload : null) === JSON.stringify(survivorInbox),
        victimInboxSlotPreserved: JSON.stringify(victimInboxSlot ? victimInboxSlot.payload : null) === JSON.stringify(victimInbox),
      },
    }
  } else {
    throw new Error('unknown client harness mode: ' + String(req.mode))
  }
  process.stdout.write(JSON.stringify(result))
} catch (error) {
  process.stdout.write(JSON.stringify({ __harnessError: String(error && error.stack ? error.stack : error).slice(0, 1200) }))
}
`
  return `${imports}\n${body}`
}

function buildClientHarnessBundle(destDir) {
  if (!existsSync(ESBUILD)) throw new Error(`esbuild not found: ${ESBUILD}`)
  const sourcePath = join(destDir, 'h4-client-harness.ts')
  const bundlePath = join(destDir, 'h4-client-harness.mjs')
  writeFileSync(sourcePath, buildClientHarness(), 'utf8')
  execFileSync(ESBUILD, [
    sourcePath, '--bundle', '--platform=node', '--format=esm', '--target=node22',
    `--outfile=${bundlePath}`, '--log-level=error',
  ], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })
  return { sourcePath, bundlePath }
}

function callClientHarness(bundlePath, payload) {
  const { command, env } = nodeCommand()
  const stdout = execFileSync(command, [bundlePath], {
    input: JSON.stringify(payload),
    env,
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 32 * 1024 * 1024,
  })
  const parsed = JSON.parse(stdout)
  if (parsed && typeof parsed.__harnessError === 'string') {
    throw new Error(`client harness error: ${parsed.__harnessError}`)
  }
  return parsed
}


export { buildClientHarnessBundle, callClientHarness }
