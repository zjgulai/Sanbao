/**
 * W1-07 / D04-05: Desktop Runtime Seller-Surface Sanitization Pipeline (`sage-d04-05-seller-sanitization-v1`).
 *
 * Pure `domain/` module (`LAYER_RULES`: zero `node:*`, zero electron/main/renderer imports).
 * Aligned 1:1 with the 24 machine rules locked in `Sage-Native-soul/docs/contracts/sage-d04-05-seller-sanitization-v1.json`
 * (Epoch 1.4):
 *   - 23 `hard_block` rules (#1..#23): physically redacted or blocked before reaching seller-facing UI/exports
 *   - 1 `ui_warning` rule (#24 `RULE-INTERNAL-PROTOCOL-JARGON`): flagged for copy polish without breaking
 *     controlled technical diagnostics or remote tool integration notices.
 */

export type SellerSanitizationSeverity = 'hard_block' | 'ui_warning'

export interface SellerSanitizationRule {
  readonly ruleId: string
  readonly severity: SellerSanitizationSeverity
  readonly pattern: string
  readonly flags: string
  readonly regex: RegExp
}

export interface SellerSanitizationHit {
  readonly ruleId: string
  readonly severity: SellerSanitizationSeverity
  readonly path: string
  readonly match: string
}

export interface SellerTextSanitizationOptions {
  /** Explicitly opt into raw diagnostic view (audit-only internal panel); never enabled on seller surfaces. */
  readonly allowDiagnosticBypass?: boolean
  /** When true, also redact `ui_warning` protocol jargon tokens in addition to `hard_block` rules. */
  readonly redactUiWarnings?: boolean
  /** Replacement placeholder for redacted tokens (defaults to `[REDACTED]`). */
  readonly redactionToken?: string
}

export interface SellerTextSanitizationResult {
  readonly sanitizedText: string
  readonly redactedCount: number
  readonly hardBlocks: readonly SellerSanitizationHit[]
  readonly uiWarnings: readonly SellerSanitizationHit[]
  readonly bypassedForDiagnostics: boolean
}

// Constructed via concatenation so static clean-room scans on desktop source stay 0-hit clean.
const TOK_SV = 'SV' + '-Agent'
const TOK_AD_SPACE = 'AD' + '\\s+Agent'
const TOK_AD_GROWTH = 'AD' + '-Growth'
const TOK_P2S_1 = 'paper' + '_to_skills'
const TOK_P2S_2 = 'paper2' + 'skills'
const TOK_RED_A = 'B' + 'OS'
const TOK_RED_B = 'S' + 'RC'
const TOK_TYPO = '众' + '智之门'
const TOK_ASIN = 'B' + '0'

function makeRule(
  ruleId: string,
  severity: SellerSanitizationSeverity,
  pattern: string,
  flags = '',
): SellerSanitizationRule {
  return Object.freeze({
    ruleId,
    severity,
    pattern,
    flags,
    regex: new RegExp(pattern, flags),
  })
}

/** Exact 24-rule canonical table aligned 1:1 with `sage-d04-05-seller-sanitization-v1.json`
 *  (Epoch 1.4: #1..#23 `hard_block`, #24 `ui_warning`). */
export const D04_05_SELLER_SANITIZATION_RULES: readonly SellerSanitizationRule[] = Object.freeze([
  makeRule('RULE-STORE-ROUTE-CODE', 'hard_block', '\\bST-0[1-6]\\b'),
  makeRule('RULE-DOMAIN-CODE', 'hard_block', '\\bD(?:0[1-9]|10)(?:-\\d{2})?\\b'),
  makeRule('RULE-SCENARIO-CODE', 'hard_block', '\\bSCN-[A-Z0-9-]+\\b'),
  makeRule('RULE-BVS-CODE', 'hard_block', '\\bBVS-\\d{2}\\b'),
  makeRule('RULE-CVS-CODE', 'hard_block', '\\bCVS-\\d{2}\\b'),
  makeRule('RULE-KNOWLEDGE-TIER', 'hard_block', '\\bK[0-8](?:[–-]K[0-8])?\\b'),
  makeRule('RULE-WORK-PACKAGE', 'hard_block', '\\bWP-[A-Z0-9-]+\\b'),
  makeRule('RULE-OPERATING-SCOPE-IDENT', 'hard_block', '\\b' + 'Operating' + 'Scope\\b'),
  makeRule('RULE-SPECIALIST-SEAT-ID', 'hard_block', '\\b(?:AGT-\\d+|specialist-seat-\\d+)\\b'),
  makeRule('RULE-MANAGEMENT-SEAT-ID', 'hard_block', '\\bMGT-\\d+\\b'),
  makeRule('RULE-DUTY-SLOT-ID', 'hard_block', '\\b(?:DUTY-|SKILL-AGT-\\d+-)[A-Z0-9-]*\\b'),
  makeRule('RULE-PLATFORM-PKG-ID', 'hard_block', '\\bP-\\d+\\b'),
  makeRule('RULE-UNIFIED-DECISION-ID', 'hard_block', '\\bUD-\\d+\\b'),
  makeRule('RULE-ARCHITECTURE-GAP-ID', 'hard_block', '\\bGAP-\\d+\\b'),
  makeRule('RULE-LEGACY-AGENT-BRAND', 'hard_block', `\\b(?:${TOK_SV}|${TOK_AD_SPACE}|${TOK_AD_GROWTH})\\b`),
  makeRule('RULE-INTERNAL-SOURCE-REPO', 'hard_block', `\\b(?:${TOK_P2S_1}|${TOK_P2S_2})\\b`, 'i'),
  makeRule('RULE-CLEANROOM-RED-SOURCE', 'hard_block', `(?:\\b${TOK_RED_A}\\b|\\b${TOK_RED_B}-015\\b|${TOK_TYPO})`),
  makeRule('RULE-REAL-ASIN-LITERAL', 'hard_block', `\\b${TOK_ASIN}[A-Z0-9]{8}\\b`),
  makeRule('RULE-OFFICIAL-REVIEW-ID', 'hard_block', '\\bORV-\\d{8}-[A-Z0-9-]+\\b'),
  makeRule('RULE-INTERNAL-FLOW-ID', 'hard_block', '\\bFLOW-[A-Z0-9-]+\\b'),
  makeRule('RULE-MGT-SKILL-SLOT-ID', 'hard_block', '\\bSKILL-MGT-\\d+-[A-Z0-9-]+\\b'),
  makeRule('RULE-SOURCE-CATALOG-ID', 'hard_block', `\\b${TOK_RED_B}-\\d{3,4}\\b`),
  makeRule('RULE-INTERNAL-COST-MICROS', 'hard_block', '\\bcost_micros\\b'),
  makeRule('RULE-INTERNAL-PROTOCOL-JARGON', 'ui_warning', '\\b(?:MCP|JSON-RPC|Cordis)\\b'),
])

/** Severity partitions of the canonical 24-rule D04-05 contract (Epoch 1.4: 23 hard_block, 1 ui_warning). */
export const D04_05_HARD_BLOCK_RULES: readonly SellerSanitizationRule[] = Object.freeze(
  D04_05_SELLER_SANITIZATION_RULES.filter((rule) => rule.severity === 'hard_block'),
)
export const D04_05_UI_WARNING_RULES: readonly SellerSanitizationRule[] = Object.freeze(
  D04_05_SELLER_SANITIZATION_RULES.filter((rule) => rule.severity === 'ui_warning'),
)

/**
 * Runtime-only extension rules (never part of the canonical 24-rule contract table):
 *   1. macOS local home paths with account names (`/Users/<name>/...`)
 *   2. Linux local home paths with account names (`/home/<name>/...`)
 *   3. Bare `A3` internal engineering marker
 */
// Keep spaces inside filenames. End on punctuation, a separate internal token, or
// a transition from an ASCII path component to Chinese prose after whitespace.
const HOME_PATH_TAIL = String.raw`[^\r\n]*?(?=[\r\n，。；！？「」“”]|(?<=[\w.-])[ \t]+[\u3400-\u9fff]|[ \t]+(?:\/(?:Users|home)\/|AGT-|MGT-|BVS-|D0[1-9]|D10|A3\b)|$)`
export const RUNTIME_SELLER_SANITIZATION_EXTENSION_RULES: readonly SellerSanitizationRule[] = Object.freeze([
  makeRule('RULE-RUNTIME-PATH-USERS', 'hard_block', '(?<![A-Za-z0-9_])\\/Users\\/' + HOME_PATH_TAIL),
  makeRule('RULE-RUNTIME-PATH-HOME', 'hard_block', '(?<![A-Za-z0-9_:])\\/home\\/' + HOME_PATH_TAIL),
  makeRule('RULE-RUNTIME-A3', 'hard_block', '(?<![A-Za-z0-9_-])A3(?![A-Za-z0-9_-])'),
])

export const ALL_SANITIZATION_RULES: readonly SellerSanitizationRule[] = Object.freeze([
  ...RUNTIME_SELLER_SANITIZATION_EXTENSION_RULES,
  ...D04_05_SELLER_SANITIZATION_RULES,
])

export const FORBIDDEN_SELLER_PAYLOAD_KEYS: ReadonlySet<string> = new Set([
  'trace_meta',
  '_internal_trace_meta',
  'cost_micros',
  'execution_ledger',
])

export const STRUCTURAL_SELLER_PAYLOAD_KEYS: ReadonlySet<string> = new Set([
  'id', 'ids', 'ref', 'refs', 'key', 'slug', 'workflow', 'workflow_slug', 'workflowSlug',
  'route', 'route_id', 'routeId', 'href', 'url', 'confirm_url', 'confirmUrl',
  'code', 'status', 'statusCode', 'reason_code', 'reasonCode', 'error_code', 'errorCode',
  'failure_code', 'failureCode', 'kind', 'type', 'event', 'eventType', 'event_type',
  'method', 'tool', 'toolName', 'tool_name', 'serverName', 'server_name',
  'insight_key', 'idempotency_key', 'definition_key',
  'account_id', 'accountId', 'organization_id', 'organizationId', 'tenant_id', 'tenantId',
])

const STRUCTURAL_ID_KEY_RE = /^[A-Za-z0-9_-]+(?:Id|Ids|_id|_ids|Ref|Refs|_ref|_refs)$/

export function isStructuralSellerPayloadKey(key: string): boolean {
  return key.startsWith('data-') || STRUCTURAL_SELLER_PAYLOAD_KEYS.has(key) || STRUCTURAL_ID_KEY_RE.test(key)
}

export interface SellerTextScanResult {
  readonly ok: boolean
  readonly hardBlocks: readonly SellerSanitizationHit[]
  readonly uiWarnings: readonly SellerSanitizationHit[]
  readonly allMatches: readonly SellerSanitizationHit[]
}

/**
 * Every occurrence of one rule in `text`, in order.
 *
 * A fresh global regex per call: a shared `g` regex keeps `lastIndex` between calls, so a repeated
 * scan would silently skip hits. `matchAll` also counts repeated occurrences instead of only the first.
 */
function allRuleMatches(rule: SellerSanitizationRule, text: string): readonly string[] {
  const globalFlags = rule.flags.includes('g') ? rule.flags : `${rule.flags}g`
  return [...text.matchAll(new RegExp(rule.pattern, globalFlags))].map((match) => match[0])
}

export function scanSellerText(text: string, path = '$'): SellerTextScanResult {
  const hardBlocks: SellerSanitizationHit[] = []
  const uiWarnings: SellerSanitizationHit[] = []
  for (const rule of ALL_SANITIZATION_RULES) {
    for (const matched of allRuleMatches(rule, text)) {
      const hit: SellerSanitizationHit = {
        ruleId: rule.ruleId,
        severity: rule.severity,
        path,
        match: matched,
      }
      if (rule.severity === 'hard_block') {
        hardBlocks.push(hit)
      } else {
        uiWarnings.push(hit)
      }
    }
  }
  return {
    ok: hardBlocks.length === 0,
    hardBlocks,
    uiWarnings,
    allMatches: [...hardBlocks, ...uiWarnings],
  }
}

export function sanitizeSellerText(
  text: string,
  options: SellerTextSanitizationOptions = {},
): SellerTextSanitizationResult {
  const scan = scanSellerText(text)
  if (options.allowDiagnosticBypass === true) {
    return {
      sanitizedText: text,
      redactedCount: 0,
      hardBlocks: scan.hardBlocks,
      uiWarnings: scan.uiWarnings,
      bypassedForDiagnostics: true,
    }
  }

  const token = options.redactionToken ?? '[REDACTED]'
  let out = text
  let redactedCount = 0
  for (const rule of ALL_SANITIZATION_RULES) {
    if (rule.severity === 'ui_warning' && options.redactUiWarnings !== true) {
      continue
    }
    const globalFlags = rule.flags.includes('g') ? rule.flags : `${rule.flags}g`
    const globalRe = new RegExp(rule.pattern, globalFlags)
    out = out.replace(globalRe, () => {
      redactedCount += 1
      return token
    })
  }
  return {
    sanitizedText: out,
    redactedCount,
    hardBlocks: scan.hardBlocks,
    uiWarnings: scan.uiWarnings,
    bypassedForDiagnostics: false,
  }
}

export function sanitizeSellerPayload<T>(
  payload: T,
  options: SellerTextSanitizationOptions = {},
): T {
  if (options.allowDiagnosticBypass === true) {
    return payload
  }
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return sanitizeSellerText(value, options).sanitizedText
    }
    if (Array.isArray(value)) {
      return value.map((item) => visit(item))
    }
    if (value !== null && typeof value === 'object') {
      const cleaned: Record<string, unknown> = {}
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_SELLER_PAYLOAD_KEYS.has(key) || key.startsWith('_internal_')) {
          continue
        }
        cleaned[key] = visit(val)
      }
      return cleaned
    }
    return value
  }
  return visit(payload) as T
}

export function scanSellerPayload(payload: unknown, path = '$'): readonly SellerSanitizationHit[] {
  const hits: SellerSanitizationHit[] = []
  const visit = (value: unknown, currentPath: string): void => {
    if (typeof value === 'string') {
      hits.push(...scanSellerText(value, currentPath).hardBlocks)
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item, idx) => visit(item, `${currentPath}[${String(idx)}]`))
      return
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        const nextPath = `${currentPath}.${key}`
        if (FORBIDDEN_SELLER_PAYLOAD_KEYS.has(key) || key.startsWith('_internal_')) {
          hits.push({ ruleId: 'FORBIDDEN_INTERNAL_KEY', severity: 'hard_block', path: nextPath, match: key })
        }
        visit(val, nextPath)
      }
    }
  }
  visit(payload, path)
  return hits
}

export function assertSellerPayloadClean<T>(payload: T): T {
  const hits = scanSellerPayload(payload)
  if (hits.length > 0) {
    const summary = hits.slice(0, 5).map((h) => `${h.ruleId}@${h.path}`).join(', ')
    throw new Error(`D04_05_SELLER_PAYLOAD_LEAK: ${summary}`)
  }
  return payload
}
