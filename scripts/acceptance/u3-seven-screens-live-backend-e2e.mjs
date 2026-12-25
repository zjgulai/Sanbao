/**
 * Wave V1-Desktop (ADR-0718) U3 Seven-Screen Live Backend E2E Acceptance Script.
 *
 * Archives `../Sage-2.0` (preferring `fix/v1-closure-v034` if present, otherwise `HEAD`),
 * launches an isolated temporary PostgreSQL 16 cluster on 127.0.0.1:55433, migrates and
 * runs the real Django backend + local RS256 OIDC JWKS server, bundles real Sage client /
 * projection / parser / UI modules from `apps/sage-shell/src` via esbuild into a temporary
 * directory, and verifies all 7 commercial closure screens with zero mocks:
 *   1) A13b: multi-page `next_offset` pagination, `'not_offered'` renewal enum parse,
 *      approved appeal refund reflected in `refundedCredits` & `kind: 'refund'` row
 *      (distinct from `release`/`unfreeze`).
 *   2) DS2-A10d: real PNG upload (`purpose='appeal'`) -> server UUID `file_ids` ->
 *      `POST .../materials` 200, plus invalid input failure (no fake success).
 *   3) DS3-A07f: failed run `POST .../retry` -> 201 `{ quote }` parsed via `parseQuote`
 *      (zero re-upload), never calling `/cancel` on a failed run (verifying server 409).
 *   4) DS3-A08f: partial delivery vs qualified/failed units derives real partial flag,
 *      `chargedCredits`, `reservedCredits`, real unit price (non-hardcoded), and signed
 *      deliverable / CSV download URL returns HTTP 200 with real bytes.
 *   5) DS3-A10c: real `appeal_dict` (`approved`/`rejected`) parsed and rendered in the
 *      production `StoreAppealVerdictDualCard` component inside jsdom, clicking the
 *      ledger button dispatches `sage:open-usage-ledger`.
 *   6) DS3-A05d: expired quote detected (`expired: true`, start 409 `QUOTE_EXPIRED`) and
 *      re-quoted reusing original `file_ids` against the live backend.
 *   7) DS3-A05e: insufficient balance (`409 INSUFFICIENT_CREDITS`) -> real `grant_credits`
 *      top-up -> refreshed quote availability (`available >= required`) -> `start_run` 201.
 *
 * Always tears down Django, JWKS, PostgreSQL 16 (:55433), and every temporary directory
 * created by this process in `finally`. Never modifies sibling repos.
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  cleanupAll, seedDesktopIdentity, startDjango, startOidcJwks, startTempPg16,
} from './epoch14-xstack-harness.mjs'
import {
  XSTACK_DEFAULTS, assertSafeTempPath, buildDjangoEnv, execCapture,
  isPortListening, markOwnedDir, parseResultMarker, resolvePythonExecutable,
  resolveSage20Root,
} from './epoch14-xstack-support.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SAGE_ROOT = resolve(HERE, '../..')
const SAGE_SHELL_ROOT = join(SAGE_ROOT, 'apps/sage-shell')
const TMP_ROOT = '/private/tmp'
const PG_PORT = 55433
const PG_DB = 'sage_u3_e2e_55433'
const EXTRACT_DIR = join(TMP_ROOT, `sage20-u3-e2e-${process.pid}`)
const PG_DIR = join(TMP_ROOT, `sage_pg16_u3_e2e_${process.pid}`)
const STORE_ROOT = join(TMP_ROOT, `sage-u3-e2e-store-${process.pid}`)
const BUNDLE_DIR = join(TMP_ROOT, `sage-u3-e2e-bundle-${process.pid}`)
const TOKEN_SCOPE = 'desktop.commerce.read desktop.store'
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489'
  + '0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
)
const INVALID_PDF = Buffer.from('%PDF-1.4\n% invalid appeal image fixture\n', 'utf8')

const requireFromShell = createRequire(join(SAGE_SHELL_ROOT, 'package.json'))

function resolveSage20ArchiveRef(sage20Root) {
  try {
    const refSha = execCapture(
      ['git', '-C', sage20Root, 'rev-parse', '--verify', 'refs/heads/fix/v1-closure-v034'],
      { label: 'check Sage-2.0 fix/v1-closure-v034 ref', timeoutMs: 10_000 },
    ).trim()
    if (/^[0-9a-f]{40}$/u.test(refSha)) return { ref: 'fix/v1-closure-v034', sha: refSha }
  } catch { /* fallback to HEAD below */ }
  const headSha = execCapture(
    ['git', '-C', sage20Root, 'rev-parse', 'HEAD'],
    { label: 'resolve Sage-2.0 HEAD', timeoutMs: 10_000 },
  ).trim()
  if (!/^[0-9a-f]{40}$/u.test(headSha)) {
    throw new Error(`resolveSage20ArchiveRef: unexpected HEAD ${headSha}`)
  }
  return { ref: 'HEAD', sha: headSha }
}

function extractSage20Ref(dest) {
  const target = assertSafeTempPath(dest, 'extractSage20Ref.dest')
  const sage20Root = resolveSage20Root()
  const { ref, sha } = resolveSage20ArchiveRef(sage20Root)
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  const tarPath = `${target}.archive-${randomBytes(6).toString('hex')}.tar`
  try {
    execCapture(['git', '-C', sage20Root, 'archive', '--format=tar', '-o', tarPath, sha], {
      label: `git archive Sage-2.0 (${ref})`, timeoutMs: 180_000,
    })
    execCapture(['tar', '-xf', tarPath, '-C', target], {
      label: 'extract Sage-20 archive', timeoutMs: 240_000,
    })
  } catch (error) {
    rmSync(target, { recursive: true, force: true })
    throw error
  } finally {
    rmSync(tarPath, { force: true })
  }
  if (!existsSync(join(target, 'manage.py'))) {
    rmSync(target, { recursive: true, force: true })
    throw new Error(`extractSage20Ref: manage.py missing after extracting ${sha}`)
  }
  markOwnedDir(target, 'sage20 u3 e2e archive')
  return { dest: target, ref, sha }
}

function runDjangoPython(dest, dbName, dbPort, extraEnv, script, payload, label) {
  const python = resolvePythonExecutable()
  const env = buildDjangoEnv({ dest, dbName, dbPort, env: extraEnv })
  const stdout = execCapture([python, '-c', script, JSON.stringify(payload)], {
    label, cwd: dest, env, timeoutMs: 60_000, maxBuffer: 16 * 1024 * 1024,
  })
  return parseResultMarker(stdout, '__U3_RESULT__=', label)
}

function httpRequest({
  baseUrl, path, method = 'GET', headers = {}, body = null, timeoutMs = 10_000,
}) {
  const base = new URL(baseUrl)
  const target = new URL(path, baseUrl)
  const payload = body === null
    ? null
    : Buffer.isBuffer(body)
      ? body
      : Buffer.from(JSON.stringify(body), 'utf8')
  return new Promise((resolvePromise, rejectPromise) => {
    const reqHeaders = { Accept: 'application/json', Connection: 'close', ...headers }
    if (payload !== null && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-type')) {
      reqHeaders['Content-Type'] = 'application/json'
    }
    if (payload !== null) reqHeaders['Content-Length'] = String(payload.byteLength)
    const req = http.request({
      hostname: base.hostname,
      port: Number(base.port),
      path: `${target.pathname}${target.search}`,
      method,
      headers: reqHeaders,
      agent: false,
    }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const buffer = Buffer.concat(chunks)
        const text = buffer.toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch { /* binary or CSV/markdown response */ }
        resolvePromise({ status: res.statusCode ?? 0, headers: res.headers, buffer, text, json })
      })
      res.on('error', rejectPromise)
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`HTTP timeout: ${method} ${path}`)))
    req.on('error', rejectPromise)
    if (payload !== null) req.write(payload)
    req.end()
  })
}

function buildMultipart(fields, fileField) {
  const boundary = `----SageU3E2E${randomBytes(8).toString('hex')}`
  const parts = []
  for (const [key, value] of Object.entries(fields)) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
      'utf8',
    ))
  }
  parts.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fileField.field}"; filename="${fileField.filename}"\r\n`
    + `Content-Type: ${fileField.contentType}\r\n\r\n`,
    'utf8',
  ))
  parts.push(fileField.content)
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'))
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(parts),
  }
}

async function bundleSageModules(outDir) {
  const esbuild = requireFromShell('esbuild')
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  symlinkSync(join(SAGE_SHELL_ROOT, 'node_modules'), join(outDir, 'node_modules'), 'dir')
  const srcRoot = join(SAGE_SHELL_ROOT, 'src')
  const entryDefs = [
    ['cloud-commerce-client.mjs', join(srcRoot, 'main/commerce/cloud-commerce-client.ts'), 'node'],
    ['usage-ledger-projection.mjs', join(srcRoot, 'main/commerce/usage-ledger-projection.ts'), 'node'],
    ['store-run-contract.mjs', join(srcRoot, 'product/app/desktop/extensions/store-run-contract.ts'), 'node'],
    ['store-run-client.mjs', join(srcRoot, 'product/app/desktop/extensions/store-run-client.ts'), 'node'],
    ['commerce-closure-parsers.mjs', join(srcRoot, 'product/app/desktop/client/commerce-closure-parsers.ts'), 'node'],
    ['store-run-closure-cards.mjs', join(srcRoot, 'product/app/desktop/extensions/store-run-closure-cards.tsx'), 'node'],
  ]
  const loaded = {}
  for (const [outName, entryPoint, platform] of entryDefs) {
    const outfile = join(outDir, outName)
    await esbuild.build({
      entryPoints: [entryPoint],
      bundle: true,
      format: 'esm',
      platform,
      target: 'node22',
      outfile,
      external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'node:*'],
      logLevel: 'silent',
    })
    loaded[outName.replace(/\.mjs$/u, '')] = await import(pathToFileURL(outfile).href)
  }
  return loaded
}

const SEED_FIXTURES_SCRIPT = `
import hashlib
import json
import os
import sys
import uuid
from datetime import timedelta

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
import django
django.setup()

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from backend import store_runs
from backend.commerce.billing import grant_credits
from backend.commerce.models import CreditBatch, CreditEntry, Order, ProductVersion, Quote, Subscription, SubscriptionPeriod
from backend.models import BillingAccount, StoreAppeal, StoreDeliverable, StoreFile, StoreQuote, StoreRun, StoreRunUnit, StoreTrialUse, StoreWorkflow

params = json.loads(sys.argv[1])
now = timezone.now()
account = BillingAccount.objects.get(pk=params['accountId'])
user = get_user_model().objects.get(pk=int(params['userId']))
png_bytes = bytes.fromhex(params['pngHex'])

with transaction.atomic():
    wf_review, _ = StoreWorkflow.objects.get_or_create(
        slug='content-review',
        defaults={'status': 'listed', 'name_zh': '内容合规审核', 'name_en': 'Content review'},
    )
    if wf_review.status != 'listed':
        wf_review.status = 'listed'
        wf_review.save(update_fields=['status'])
    wf_voc, _ = StoreWorkflow.objects.get_or_create(
        slug='voc-opportunity-insight',
        defaults={'status': 'listed', 'name_zh': 'VOC 机会洞察', 'name_en': 'VOC Opportunity Insight'},
    )
    if wf_voc.status != 'listed':
        wf_voc.status = 'listed'
        wf_voc.save(update_fields=['status'])

    # Create a subscription with renewal_setup_failure='not_offered' for A13b.
    pv = ProductVersion.objects.create(
        code='personal-pro-v1', version=1, kind='subscription', audience='personal',
        billing_cycle='monthly', currency='CNY', unit_amount_minor=19900,
        credits_quantity='500', state='active', effective_at=now - timedelta(days=30),
    )
    sub_quote = Quote.objects.create(
        account=account, product=pv,
        amount_minor=19900, currency='CNY', snapshot={'code': pv.code},
        expires_at=now + timedelta(days=1),
    )
    sub_order = Order.objects.create(
        account=account, created_by=user, quote=sub_quote,
        idempotency_key='u3-e2e-sub-order', request_hash=hashlib.sha256(b'u3-sub').hexdigest(),
        snapshot={'code': pv.code}, amount_minor=19900, currency='CNY',
        status='fulfilled', paid_at=now - timedelta(days=10),
    )
    sub = Subscription.objects.create(
        account=account, initial_order=sub_order, original_anchor=now - timedelta(days=10),
        billing_timezone='Asia/Shanghai', calendar_rule_version='v1', billing_cycle='monthly',
        mandate={'renewal_setup_failure': {'status': 'not_offered', 'evidence_hash': 'a' * 64}},
        auto_renew=False, cancellation_state='none',
    )
    SubscriptionPeriod.objects.create(
        subscription=sub, order=sub_order, cycle_index=0,
        starts_at=now - timedelta(days=10), ends_at=now + timedelta(days=20),
        snapshot={'code': pv.code, 'credits_quantity': '500', 'seat_quantity': 1, 'entitlements': {}},
    )

    # Seed balanced ledger entries (>50 rows) so _balances() double-entry invariant holds.
    base_batch = grant_credits(account, 'subscription', 'u3-e2e-base-sub', '100', now + timedelta(days=60))
    batch_obj = CreditBatch.objects.get(pk=base_batch['id'])
    entries = [
        CreditEntry(batch=batch_obj, kind='reserve', quantity='2', event_key='u3-e2e-rel-rsv'),
        CreditEntry(batch=batch_obj, kind='release', quantity='2', event_key='u3-e2e-rel-out'),
    ]
    for idx in range(26):
        entries.append(CreditEntry(batch=batch_obj, kind='reserve', quantity='1', event_key=f'u3-e2e-rsv-{idx}'))
        entries.append(CreditEntry(batch=batch_obj, kind='settle', quantity='1', event_key=f'u3-e2e-stl-{idx}'))
    CreditEntry.objects.bulk_create(entries)

    def make_input_file(name):
        return store_runs.save_file(account, 'input', name, png_bytes, user=user)

    def make_quote(wf, code, *, category='护肤', file_ids=None, units=1, unit_price=15, input_json=None):
        return StoreQuote.objects.create(
            code=code, account=account, workflow=wf, source='app', created_by=user,
            category=category, file_ids=file_ids or [], input_json=input_json or {},
            units=units, unit_price=unit_price, price_placeholder=False, trial_units=0,
            beta=False, list_max=units * unit_price, max_credits=units * unit_price,
            expires_at=now + timedelta(minutes=30),
        )

    # 1) Failed run for DS3-A07f (retry reuses locked file, no cancel allowed).
    retry_file = make_input_file('retry-source.png')
    failed_quote = make_quote(wf_review, 'U3F001', file_ids=[str(retry_file.pk)], units=1, unit_price=15)
    failed_run = StoreRun.objects.create(
        number='RU3FAIL001', account=account, workflow=wf_review, quote=failed_quote,
        source='app', started_by=user, category='护肤', beta=False, trial_units=0,
        unit_price=15, units=1, reserved=15, charged=0, list_charge=0, refunded=0,
        billable_units=0, free_units=0, state='failed', failure_code='ENGINE_UNAVAILABLE',
        finished_at=now - timedelta(hours=1), retain_until=now + timedelta(days=29),
    )
    StoreRunUnit.objects.create(
        run=failed_run, position=1, file=retry_file, filename=retry_file.filename,
        state='failed', billable=False, free=False,
    )
    retry_file.run = failed_run
    retry_file.expires_at = failed_run.retain_until
    retry_file.save(update_fields=['run', 'expires_at'])

    # 2) Partial delivery run for DS3-A08f + open appeal for DS2-A10d.
    part_f1 = make_input_file('qualified-main.png')
    part_f2 = make_input_file('failed-detail.png')
    part_quote = make_quote(wf_review, 'U3P001', file_ids=[str(part_f1.pk), str(part_f2.pk)], units=2, unit_price=15)
    part_run = StoreRun.objects.create(
        number='RU3PART001', account=account, workflow=wf_review, quote=part_quote,
        source='app', started_by=user, category='护肤', beta=False, trial_units=0,
        unit_price=15, units=2, reserved=30, charged=15, list_charge=15, refunded=0,
        billable_units=1, free_units=0, state='delivered',
        finished_at=now - timedelta(hours=2), appeal_deadline=now + timedelta(days=2),
        retain_until=now + timedelta(days=28),
    )
    StoreRunUnit.objects.create(
        run=part_run, position=1, file=part_f1, filename=part_f1.filename,
        state='reviewed', billable=True, free=False, fetched=True,
        counts={'not_compliant': 1, 'cannot_judge': 0},
        items=[{'category': 'claim', 'verdict': 'not_compliant', 'rule': 'R1',
                'explanation': {'zh': '夸大功效表述', 'en': 'Overstated claim'},
                'suggestion': {'zh': '替换为可验证参数', 'en': 'Use verifiable specs'}}],
        coverage={'coverage_state': 'complete', 'uncovered_categories': []},
    )
    StoreRunUnit.objects.create(
        run=part_run, position=2, file=part_f2, filename=part_f2.filename,
        state='failed', billable=False, free=False, fetched=False,
    )
    for pf in (part_f1, part_f2):
        pf.run = part_run
        pf.expires_at = part_run.retain_until
        pf.save(update_fields=['run', 'expires_at'])
    # Mark content-review free trial used so subsequent quotes price honestly at unit_price.
    StoreTrialUse.objects.get_or_create(account=account, workflow=wf_review, defaults={'run': part_run})
    open_appeal = StoreAppeal.objects.create(
        number='AU3OPEN01', run=part_run, account=account, created_by=user,
        units=['1'], item='R1', reason='需要补充产品检测证明。', state='open',
    )

    # 3) Approved decided appeal run (feeds A13b refund + DS3-A10c approved).
    app_f1 = make_input_file('approved-unit.png')
    app_quote = make_quote(wf_review, 'U3A001', file_ids=[str(app_f1.pk)], units=1, unit_price=15)
    app_run = StoreRun.objects.create(
        number='RU3APPR001', account=account, workflow=wf_review, quote=app_quote,
        source='app', started_by=user, category='护肤', beta=False, trial_units=0,
        unit_price=15, units=1, reserved=15, charged=15, list_charge=15, refunded=0,
        billable_units=1, free_units=0, state='delivered',
        finished_at=now - timedelta(hours=3), appeal_deadline=now + timedelta(days=2),
        retain_until=now + timedelta(days=27),
    )
    StoreRunUnit.objects.create(
        run=app_run, position=1, file=app_f1, filename=app_f1.filename,
        state='reviewed', billable=True, free=False, fetched=True,
    )
    app_f1.run = app_run
    app_f1.expires_at = app_run.retain_until
    app_f1.save(update_fields=['run', 'expires_at'])
    app_appeal = StoreAppeal.objects.create(
        number='AU3APPR01', run=app_run, account=account, created_by=user,
        units=['1'], item='R2', reason='误判为未标成分。', state='open',
    )
    store_runs.decide_appeal(app_appeal, {'1': 'upheld'}, '复核确认成分表完整，申诉成立并退回 15 credits。', 'u3-reviewer')

    # 4) Rejected decided appeal run (feeds DS3-A10c rejected).
    rej_f1 = make_input_file('rejected-unit.png')
    rej_quote = make_quote(wf_review, 'U3R001', file_ids=[str(rej_f1.pk)], units=1, unit_price=15)
    rej_run = StoreRun.objects.create(
        number='RU3REJT001', account=account, workflow=wf_review, quote=rej_quote,
        source='app', started_by=user, category='护肤', beta=False, trial_units=0,
        unit_price=15, units=1, reserved=15, charged=15, list_charge=15, refunded=0,
        billable_units=1, free_units=0, state='delivered',
        finished_at=now - timedelta(hours=4), appeal_deadline=now + timedelta(days=2),
        retain_until=now + timedelta(days=26),
    )
    StoreRunUnit.objects.create(
        run=rej_run, position=1, file=rej_f1, filename=rej_f1.filename,
        state='reviewed', billable=True, free=False, fetched=True,
    )
    rej_f1.run = rej_run
    rej_f1.expires_at = rej_run.retain_until
    rej_f1.save(update_fields=['run', 'expires_at'])
    rej_appeal = StoreAppeal.objects.create(
        number='AU3REJT01', run=rej_run, account=account, created_by=user,
        units=['1'], item='R3', reason='主张维持原判对比。', state='open',
    )
    store_runs.decide_appeal(rej_appeal, {'1': 'rejected'}, '复核核对画面比例与条款，维持原判不予退费。', 'u3-reviewer')

    # 5) Delivered VOC run with real signed deliverable file for DS3-A08f download check.
    voc_quote = make_quote(wf_voc, 'U3V001', category='', unit_price=200,
                           input_json={'product_ref': '', 'asin': '', 'category_scope': '护肤', 'review_window_days': 90, 'competitor_refs': []})
    voc_run = StoreRun.objects.create(
        number='RU3DLVR001', account=account, workflow=wf_voc, quote=voc_quote,
        source='app', started_by=user, category='', beta=False, trial_units=0,
        unit_price=200, units=1, reserved=200, charged=200, list_charge=200, refunded=0,
        billable_units=1, free_units=0, state='delivered',
        finished_at=now - timedelta(hours=5), appeal_deadline=now + timedelta(days=2),
        retain_until=now + timedelta(days=25),
    )
    StoreRunUnit.objects.create(run=voc_run, position=1, filename='voc-report.md', state='reviewed', billable=True, free=False)
    report_bytes = b'# VOC Report\\nVerified deliverable download.\\n'
    report_name = f'{account.pk.hex}/{voc_run.pk.hex}-report.md'
    store_runs._write(report_name, report_bytes)
    StoreDeliverable.objects.create(
        run=voc_run, kind='report', filename='voc-opportunity-report.md',
        content_type='text/markdown; charset=utf-8', size=len(report_bytes),
        sha256=hashlib.sha256(report_bytes).hexdigest(), storage_name=report_name,
    )

print('__U3_RESULT__=' + json.dumps({
    'failedRunId': failed_run.number,
    'retryFileId': str(retry_file.pk),
    'partialRunId': part_run.number,
    'openAppealNumber': open_appeal.number,
    'approvedRunId': app_run.number,
    'approvedAppealNumber': app_appeal.number,
    'rejectedRunId': rej_run.number,
    'rejectedAppealNumber': rej_appeal.number,
    'deliverableRunId': voc_run.number,
}))
`.trim()

const EXPIRE_QUOTE_SCRIPT = `
import json, os, sys
from datetime import timedelta
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
import django
django.setup()
from django.utils import timezone
from backend.models import StoreQuote
code = json.loads(sys.argv[1])['code']
quote = StoreQuote.objects.get(code=code)
quote.expires_at = timezone.now() - timedelta(minutes=5)
quote.save(update_fields=['expires_at'])
print('__U3_RESULT__=' + json.dumps({'expired': True, 'code': code}))
`.trim()

const TOPUP_CREDITS_SCRIPT = `
import json, os, sys
from datetime import timedelta
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
import django
django.setup()
from django.utils import timezone
from backend.commerce.billing import grant_credits
from backend.models import BillingAccount
params = json.loads(sys.argv[1])
account = BillingAccount.objects.get(pk=params['accountId'])
batch = grant_credits(account, 'purchased', params['sourceKey'], str(params['amount']), timezone.now() + timedelta(days=365))
print('__U3_RESULT__=' + json.dumps({'batchId': batch['id'], 'amount': params['amount']}))
`.trim()

async function run() {
  const results = []
  const record = (id, detail) => {
    results.push({ id, ok: true, detail })
    console.log(`[PASS] ${id}: ${detail}`)
  }

  let pg = null
  let jwks = null
  let django = null

  try {
    assertSafeTempPath(EXTRACT_DIR, 'EXTRACT_DIR')
    assertSafeTempPath(PG_DIR, 'PG_DIR')
    assertSafeTempPath(STORE_ROOT, 'STORE_ROOT')
    assertSafeTempPath(BUNDLE_DIR, 'BUNDLE_DIR')

    mkdirSync(STORE_ROOT, { recursive: true, mode: 0o700 })
    const sage20 = extractSage20Ref(EXTRACT_DIR)
    console.log(`[INFO] Archived Sage-2.0 ref=${sage20.ref} sha=${sage20.sha.slice(0, 12)}`)

    pg = await startTempPg16({ port: PG_PORT, dir: PG_DIR, dbName: PG_DB, reset: true })
    jwks = await startOidcJwks({
      issuer: XSTACK_DEFAULTS.oidcIssuer,
      audience: XSTACK_DEFAULTS.audience,
      clientId: XSTACK_DEFAULTS.clientId,
    })
    const djangoExtraEnv = {
      SAGE_DESKTOP_OIDC_ISSUER: jwks.issuer,
      SAGE_DESKTOP_OIDC_JWKS_URI: jwks.jwksUri,
      SAGE_DESKTOP_OIDC_AUDIENCE: jwks.audience,
      SAGE_DESKTOP_OIDC_CLIENT_ID: jwks.clientId,
      SAGE_DESKTOP_OIDC_SCOPE: 'desktop.commerce.read',
      SAGE_DESKTOP_STORE_SCOPE: 'desktop.store',
      SAGE_STORE_FILE_ROOT: STORE_ROOT,
      SAGE_STORE_PUBLIC_URL: 'http://127.0.0.1:1',
    }
    django = await startDjango({
      dest: sage20.dest,
      dbName: PG_DB,
      dbPort: pg.port,
      env: djangoExtraEnv,
    })

    const seeded = await seedDesktopIdentity({
      dest: sage20.dest,
      dbName: PG_DB,
      port: pg.port,
      issuer: jwks.issuer,
      subject: 'u3-e2e-seller',
      email: 'u3-e2e@example.test',
      emailVerified: true,
    })
    const fixtures = runDjangoPython(
      sage20.dest,
      PG_DB,
      pg.port,
      djangoExtraEnv,
      SEED_FIXTURES_SCRIPT,
      { accountId: seeded.billingAccountId, userId: seeded.userId, pngHex: VALID_PNG.toString('hex') },
      'seed U3 E2E fixtures',
    )

    const token = jwks.mintToken({
      sub: 'u3-e2e-seller',
      scope: TOKEN_SCOPE,
      email: 'u3-e2e@example.test',
      email_verified: true,
    })
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'X-Billing-Account': seeded.billingAccountId,
    }

    const mods = await bundleSageModules(BUNDLE_DIR)
    const { createCloudCommerceClient } = mods['cloud-commerce-client']
    const { readCloudUsageLedger } = mods['usage-ledger-projection']
    const { parseQuote, parseRun } = mods['store-run-contract']
    const { StoreAppealVerdictDualCard } = mods['store-run-closure-cards']
    const { parseAppealVerdict, validateAppealImageFile } = mods['commerce-closure-parsers']

    // ---- 1) A13b: multi-page pagination, 'not_offered', appeal refund != release ----
    const cloudClient = createCloudCommerceClient({
      baseUrl: django.baseUrl,
      accessToken: () => token,
      billingAccountId: () => seeded.billingAccountId,
      rootGeneration: () => 1,
    })
    const visitedOffsets = []
    let billingData = null
    const ledgerResult = await readCloudUsageLedger(async (req) => {
      if (req.resource === 'billing') {
        const res = await cloudClient.billing()
        assert.equal(res.state, 'read', `A13b cloudClient.billing refused: ${JSON.stringify(res)}`)
        billingData = res.data
        return res
      }
      visitedOffsets.push(req.offset)
      const res = await cloudClient.usage(req.offset)
      assert.equal(res.state, 'read', `A13b cloudClient.usage(${req.offset}) refused: ${JSON.stringify(res)}`)
      return res
    })
    assert.equal(ledgerResult.state, 'read', `A13b ledger refused: ${JSON.stringify(ledgerResult)}`)
    assert.deepEqual(visitedOffsets, [0, 50], `A13b expected pagination [0, 50], got ${JSON.stringify(visitedOffsets)}`)
    const renewalStatus = billingData?.subscriptions?.[0]?.renewalSetup?.status
    assert.equal(renewalStatus, 'not_offered', `A13b parsed renewalSetup.status=${renewalStatus}`)
    const refundEntries = ledgerResult.data.entries.filter((e) => e.kind === 'refund')
    const releaseEntries = ledgerResult.data.entries.filter((e) => e.kind === 'release')
    assert.ok(refundEntries.length >= 1, `A13b expected >=1 refund entry, got ${refundEntries.length}`)
    assert.ok(releaseEntries.length >= 1, `A13b expected >=1 release entry, got ${releaseEntries.length}`)
    assert.ok(refundEntries.every((e) => e.statusLabel === '已退回'), 'A13b refund entry statusLabel mismatch')
    assert.ok(releaseEntries.every((e) => e.statusLabel === '预留解冻'), 'A13b release entry statusLabel mismatch')
    assert.ok(
      (ledgerResult.data.summary.refundedCredits ?? 0) >= 15,
      `A13b refundedCredits=${ledgerResult.data.summary.refundedCredits} expected >= 15`,
    )
    assert.equal(ledgerResult.data.summary.syncComplete, true, 'A13b syncComplete must be true after 2 pages')
    assert.equal(ledgerResult.data.nextOffset, null, 'A13b nextOffset must be null after final page')
    record('A13b', `offsets=${JSON.stringify(visitedOffsets)} renewalSetup=not_offered refunds=${refundEntries.length} releases=${releaseEntries.length} refundedCredits=${ledgerResult.data.summary.refundedCredits}`)

    // ---- 2) DS2-A10d: real PNG upload (purpose=appeal) -> /materials 200 + invalid 422 ----
    assert.equal(validateAppealImageFile('evidence.png', VALID_PNG.byteLength, VALID_PNG).ok, true, 'DS2-A10d valid PNG rejected by client validator')
    assert.equal(validateAppealImageFile('fake.pdf', INVALID_PDF.byteLength, INVALID_PDF).ok, false, 'DS2-A10d fake PDF accepted by client validator')
    const validUpload = buildMultipart(
      { purpose: 'appeal' },
      { field: 'file', filename: 'evidence.png', contentType: 'image/png', content: VALID_PNG },
    )
    const uploadRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/files',
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': validUpload.contentType },
      body: validUpload.body,
    })
    assert.equal(uploadRes.status, 201, `DS2-A10d upload status=${uploadRes.status} body=${uploadRes.text}`)
    const appealFileId = uploadRes.json?.file?.id
    assert.match(String(appealFileId), /^[0-9a-f-]{36}$/iu, 'DS2-A10d expected UUID file id')

    const badUpload = buildMultipart(
      { purpose: 'appeal' },
      { field: 'file', filename: 'fake.pdf', contentType: 'application/pdf', content: INVALID_PDF },
    )
    const badUploadRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/files',
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': badUpload.contentType },
      body: badUpload.body,
    })
    assert.equal(badUploadRes.status, 422, `DS2-A10d invalid PDF expected 422, got ${badUploadRes.status}`)

    const badMatRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: `/api/desktop/store/runs/${fixtures.partialRunId}/materials`,
      method: 'POST',
      headers: authHeaders,
      body: { note: '', file_ids: [] },
    })
    assert.equal(badMatRes.status, 422, `DS2-A10d empty material expected 422, got ${badMatRes.status}`)

    const matRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: `/api/desktop/store/runs/${fixtures.partialRunId}/materials`,
      method: 'POST',
      headers: authHeaders,
      body: { note: '补充质检报告原图', file_ids: [appealFileId] },
    })
    assert.equal(matRes.status, 200, `DS2-A10d materials status=${matRes.status} body=${matRes.text}`)
    assert.equal(matRes.json?.run?.appeal?.materials?.length, 1, 'DS2-A10d expected 1 persisted material')
    assert.equal(matRes.json?.run?.appeal?.materials?.[0]?.files, 1, 'DS2-A10d expected 1 attached file')
    record('DS2-A10d', `appealFileId=${appealFileId} materials=200 invalidPdf=422 emptyMat=422`)

    // ---- 3) DS3-A07f: failed run -> retry 201 { quote } via parseQuote, zero cancel ----
    const retryRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: `/api/desktop/store/runs/${fixtures.failedRunId}/retry`,
      method: 'POST',
      headers: authHeaders,
      body: {},
    })
    assert.equal(retryRes.status, 201, `DS3-A07f retry status=${retryRes.status} body=${retryRes.text}`)
    const parsedRetryQuote = parseQuote(retryRes.json?.quote ?? retryRes.json)
    assert.ok(parsedRetryQuote !== null, 'DS3-A07f parseQuote failed on live retry 201 payload')
    assert.equal(parsedRetryQuote.workflow, 'content-review')
    assert.equal(retryRes.json.quote.files.length, 1, 'DS3-A07f retry quote must reuse original uploaded file')
    assert.equal(retryRes.json.quote.files[0].id, fixtures.retryFileId, 'DS3-A07f file_id must match original locked file')
    const cancelFailedRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: `/api/desktop/store/runs/${fixtures.failedRunId}/cancel`,
      method: 'POST',
      headers: authHeaders,
      body: {},
    })
    assert.equal(cancelFailedRes.status, 409, `DS3-A07f backend must reject cancel on failed run (got ${cancelFailedRes.status})`)
    record('DS3-A07f', `retry=201 quote=${parsedRetryQuote.quoteId} reusedFile=${fixtures.retryFileId} failedCancelCheck=409`)

    // ---- 4) DS3-A08f: partial delivery credits, unit price & real signed downloads ----
    const partRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: `/api/desktop/store/runs/${fixtures.partialRunId}`,
      headers: authHeaders,
    })
    assert.equal(partRes.status, 200, `DS3-A08f partial run status=${partRes.status}`)
    const parsedPartRun = parseRun(partRes.json?.run ?? partRes.json)
    assert.ok(parsedPartRun !== null, 'DS3-A08f parseRun failed on partial run')
    assert.equal(partRes.json.run.unit_price, 15, 'DS3-A08f expected real unit_price=15')
    assert.equal(partRes.json.run.charged, 15, 'DS3-A08f expected charged=15')
    assert.equal(partRes.json.run.max_credits, 30, 'DS3-A08f expected max_credits/reserved=30')
    assert.equal(parsedPartRun.unitPrice, 15, 'DS3-A08f parseRun unitPrice mismatch')
    assert.equal(parsedPartRun.charged, 15, 'DS3-A08f parseRun charged mismatch')
    assert.equal(parsedPartRun.maxCredits, 30, 'DS3-A08f parseRun maxCredits mismatch')
    const unitStates = partRes.json.run.unit_rows.map((u) => u.state)
    assert.deepEqual(unitStates, ['reviewed', 'failed'], `DS3-A08f unexpected unit_rows states=${JSON.stringify(unitStates)}`)
    const summaryCsvPath = partRes.json.run.summary_csv?.zh
    assert.ok(typeof summaryCsvPath === 'string' && summaryCsvPath.length > 0, 'DS3-A08f missing signed summary_csv.zh')
    const csvRes = await httpRequest({ baseUrl: django.baseUrl, path: summaryCsvPath })
    assert.equal(csvRes.status, 200, `DS3-A08f signed CSV status=${csvRes.status}`)
    assert.ok(csvRes.text.includes('qualified-main.png'), 'DS3-A08f CSV missing unit filename')

    const dlvrRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: `/api/desktop/store/runs/${fixtures.deliverableRunId}`,
      headers: authHeaders,
    })
    assert.equal(dlvrRes.status, 200, `DS3-A08f deliverable run status=${dlvrRes.status}`)
    const dlvrUrl = dlvrRes.json.run.deliverables?.[0]?.url
    assert.ok(typeof dlvrUrl === 'string' && dlvrUrl.length > 0, 'DS3-A08f missing signed deliverable url')
    const dlvrFileRes = await httpRequest({ baseUrl: django.baseUrl, path: dlvrUrl })
    assert.equal(dlvrFileRes.status, 200, `DS3-A08f signed deliverable status=${dlvrFileRes.status}`)
    assert.ok(dlvrFileRes.text.includes('Verified deliverable download'), 'DS3-A08f deliverable bytes mismatch')
    record('DS3-A08f', `unitPrice=15 charged=15 maxCredits=30 states=reviewed+failed csv=200 deliverable=200`)

    // ---- 5) DS3-A10c: real decided appeal_dict rendered in StoreAppealVerdictDualCard + CustomEvent ----
    const apprRunRes = await httpRequest({ baseUrl: django.baseUrl, path: `/api/desktop/store/runs/${fixtures.approvedRunId}`, headers: authHeaders })
    const rejRunRes = await httpRequest({ baseUrl: django.baseUrl, path: `/api/desktop/store/runs/${fixtures.rejectedRunId}`, headers: authHeaders })
    assert.equal(apprRunRes.status, 200)
    assert.equal(rejRunRes.status, 200)
    const apprAppeal = apprRunRes.json.run.appeal
    const rejAppeal = rejRunRes.json.run.appeal
    assert.equal(apprAppeal?.state, 'decided')
    assert.equal(apprAppeal?.refund_credits, 15)
    assert.equal(rejAppeal?.state, 'decided')
    assert.equal(rejAppeal?.refund_credits, 0)

    assert.equal(typeof parseAppealVerdict, 'function', 'DS3-A10c parseAppealVerdict export missing')
    const approvedVerdict = parseAppealVerdict(apprAppeal)
    const rejectedVerdict = parseAppealVerdict(rejAppeal)
    assert.equal(approvedVerdict?.outcome, 'appeal_approved', 'DS3-A10c approved verdict outcome mismatch')
    assert.equal(rejectedVerdict?.outcome, 'appeal_rejected', 'DS3-A10c rejected verdict outcome mismatch')
    const { JSDOM } = requireFromShell('jsdom')
    const React = requireFromShell('react')
    const ReactDOMClient = requireFromShell('react-dom/client')
    const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://127.0.0.1/' })
    const prevGlobals = {
      window: globalThis.window,
      document: globalThis.document,
      CustomEvent: globalThis.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
    }
    globalThis.window = dom.window
    globalThis.document = dom.window.document
    globalThis.CustomEvent = dom.window.CustomEvent
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    let ledgerEventFired = false
    dom.window.addEventListener('sage:open-usage-ledger', () => { ledgerEventFired = true })
    const root = ReactDOMClient.createRoot(dom.window.document.getElementById('root'))
    try {
      await React.act(async () => {
        root.render(React.createElement(StoreAppealVerdictDualCard, {
          key: apprAppeal.number,
          appealNumber: apprAppeal.number,
          verdict: approvedVerdict,
        }))
      })
      const text = dom.window.document.body.textContent ?? ''
      assert.ok(text.includes(apprAppeal.number), 'DS3-A10c rendered card missing approved appeal number')
      assert.ok(text.includes('15 credits'), 'DS3-A10c rendered card missing approved refund credits')
      const buttons = [...dom.window.document.querySelectorAll('button')]
      const ledgerBtn = buttons.find((b) => (b.textContent ?? '').includes('查看退款流水（A13b）'))
      assert.ok(ledgerBtn, 'DS3-A10c missing [查看退款流水（A13b）] button')
      await React.act(async () => { ledgerBtn.click() })
      assert.equal(ledgerEventFired, true, 'DS3-A10c clicking ledger button did not dispatch sage:open-usage-ledger')
      await React.act(async () => {
        root.render(React.createElement(StoreAppealVerdictDualCard, {
          key: rejAppeal.number,
          appealNumber: rejAppeal.number,
          verdict: rejectedVerdict,
        }))
      })
      const rejText = dom.window.document.body.textContent ?? ''
      assert.ok(rejText.includes(rejAppeal.number), 'DS3-A10c rendered card missing rejected appeal number')
      assert.ok(rejText.includes('不予退费'), 'DS3-A10c rendered rejected card missing 不予退费')
    } finally {
      await React.act(async () => { root.unmount() })
      dom.window.close()
      globalThis.window = prevGlobals.window
      globalThis.document = prevGlobals.document
      globalThis.CustomEvent = prevGlobals.CustomEvent
      globalThis.IS_REACT_ACT_ENVIRONMENT = prevGlobals.IS_REACT_ACT_ENVIRONMENT
    }
    record('DS3-A10c', `approved=${apprAppeal.number}(+15) rejected=${rejAppeal.number}(0) event=sage:open-usage-ledger`)

    // ---- 6) DS3-A05d: expired quote re-quotes reusing original file_ids ----
    const freshPng = buildMultipart(
      { purpose: 'input' },
      { field: 'file', filename: 'requote-src.png', contentType: 'image/png', content: VALID_PNG },
    )
    const freshUpload = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/files',
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': freshUploadContentType(freshPng) },
      body: freshPng.body,
    })
    assert.equal(freshUpload.status, 201, `DS3-A05d input upload status=${freshUpload.status}`)
    const origFileId = freshUpload.json.file.id

    const q1Res = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/quotes',
      method: 'POST',
      headers: authHeaders,
      body: { workflow: 'content-review', category: '护肤', file_ids: [origFileId] },
    })
    assert.equal(q1Res.status, 201, `DS3-A05d initial quote status=${q1Res.status} body=${q1Res.text}`)
    const q1Code = q1Res.json.quote.quote_id
    runDjangoPython(sage20.dest, PG_DB, pg.port, djangoExtraEnv, EXPIRE_QUOTE_SCRIPT, { code: q1Code }, 'expire quote')

    const q1Check = await httpRequest({ baseUrl: django.baseUrl, path: `/api/desktop/store/quotes/${q1Code}`, headers: authHeaders })
    assert.equal(q1Check.status, 200)
    assert.equal(q1Check.json.quote.expired, true, 'DS3-A05d expired quote must report expired=true')
    const startExpired = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/runs',
      method: 'POST',
      headers: authHeaders,
      body: { quote_id: q1Code },
    })
    assert.equal(startExpired.status, 409, `DS3-A05d starting expired quote expected 409, got ${startExpired.status}`)

    const q2Res = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/quotes',
      method: 'POST',
      headers: authHeaders,
      body: { workflow: 'content-review', category: '护肤', file_ids: [origFileId] },
    })
    assert.equal(q2Res.status, 201, `DS3-A05d re-quote status=${q2Res.status}`)
    const q2Parsed = parseQuote(q2Res.json.quote)
    assert.ok(q2Parsed !== null && q2Parsed.expired === false, 'DS3-A05d re-quote must parse and be unexpired')
    assert.equal(q2Res.json.quote.files[0]?.id, origFileId, 'DS3-A05d re-quote must retain original file_id')
    record('DS3-A05d', `expired=${q1Code}(409) requoted=${q2Parsed.quoteId} retainedFile=${origFileId}`)

    // ---- 7) DS3-A05e: insufficient balance -> top-up -> available >= required -> start 201 ----
    // Use voc-opportunity-insight (200 credits) while seeded available balance is < 200.
    const lowQuoteRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/quotes',
      method: 'POST',
      headers: authHeaders,
      body: { workflow: 'voc-opportunity-insight', category_scope: '护肤', review_window_days: 90 },
    })
    assert.equal(lowQuoteRes.status, 201, `DS3-A05e quote status=${lowQuoteRes.status} body=${lowQuoteRes.text}`)
    const lowCode = lowQuoteRes.json.quote.quote_id
    assert.equal(lowQuoteRes.json.quote.blocked, 'INSUFFICIENT_CREDITS', `DS3-A05e expected blocked=INSUFFICIENT_CREDITS, got ${lowQuoteRes.json.quote.blocked}`)
    const startBlocked = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/runs',
      method: 'POST',
      headers: authHeaders,
      body: { quote_id: lowCode },
    })
    assert.equal(startBlocked.status, 409, `DS3-A05e blocked start expected 409, got ${startBlocked.status}`)

    runDjangoPython(
      sage20.dest, PG_DB, pg.port, djangoExtraEnv,
      TOPUP_CREDITS_SCRIPT,
      { accountId: seeded.billingAccountId, sourceKey: `u3-topup-${randomBytes(4).toString('hex')}`, amount: 250 },
      'top-up credits for DS3-A05e',
    )
    const refreshedQuoteRes = await httpRequest({ baseUrl: django.baseUrl, path: `/api/desktop/store/quotes/${lowCode}`, headers: authHeaders })
    assert.equal(refreshedQuoteRes.status, 200)
    assert.equal(refreshedQuoteRes.json.quote.blocked, null, `DS3-A05e expected blocked=null after top-up, got ${refreshedQuoteRes.json.quote.blocked}`)
    assert.ok(Number(refreshedQuoteRes.json.quote.funding.available) >= refreshedQuoteRes.json.quote.max_credits)

    const startRes = await httpRequest({
      baseUrl: django.baseUrl,
      path: '/api/desktop/store/runs',
      method: 'POST',
      headers: authHeaders,
      body: { quote_id: lowCode },
    })
    assert.equal(startRes.status, 201, `DS3-A05e start after top-up expected 201, got ${startRes.status} body=${startRes.text}`)
    const startedRun = parseRun(startRes.json?.run ?? startRes.json)
    assert.ok(startedRun !== null, 'DS3-A05e parseRun failed on started run')
    record('DS3-A05e', `blocked=409 topup=+250 available=${refreshedQuoteRes.json.quote.funding.available} startedRun=${startedRun.runId}`)

    console.log(`\n${results.length} / 7 REAL-BACKEND-WIRED PASS`)
    return { passed: results.length, total: 7, sage20Ref: sage20.ref, sage20Sha: sage20.sha, results }
  } finally {
    await cleanupAll().catch((err) => {
      console.error(`[WARN] cleanupAll error: ${err.message}`)
    })
    for (const dir of [STORE_ROOT, BUNDLE_DIR, EXTRACT_DIR, PG_DIR]) {
      try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ }
    }
    try { rmSync(`${PG_DIR}.server.log`, { force: true }) } catch { /* best-effort */ }
    const stillListening = await isPortListening('127.0.0.1', PG_PORT).catch(() => false)
    if (stillListening) {
      throw new Error(`Teardown failed: PostgreSQL port ${PG_PORT} is still listening`)
    }
  }
}

function freshUploadContentType(multipart) {
  return multipart.contentType
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  run().catch((error) => {
    console.error(`[FAIL] ${error.stack ?? error.message}`)
    process.exitCode = 1
  })
}
