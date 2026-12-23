/**
 * Exact non-GET request policy for `desktop-live-check.mjs`.
 *
 * Pathname-only allowlists used to tolerate any POST to `/.sage/settings`,
 * `/.sage/model-config` or `/.sage/credentials` across whole phases. This module
 * narrows every exception to exact `method + pathname + body discriminator`
 * (action / family / patch / query) and splits the S002 onboarding segment from
 * read-only inspection:
 *  - S002 onboarding: exact `family=onboarding` settings patches, only inside
 *    the recorded S002 sequence window.
 *  - Read-only POSTs: `model-config` action=catalog, `credentials`
 *    action=describe, `session/attempt-status` `{}`.
 *  - Baseline interaction: exact search query, exact draft `uiSession` save,
 *    exact signed-out `session/send` probe.
 *  - Knowledge phase: zero generic settings/onboarding/draft write whitelist;
 *    only the exact CreateKnowledgeDialog `base-create` request is allowed.
 */

export const EXPECTED_DRAFT_TEXT = '请保留这份未发送的草稿'
export const EXPECTED_SEARCH_QUERY = '运行时状态'
export const EXPECTED_KNOWLEDGE_NAME = 'acceptance-knowledge'

const ONBOARDING_PATCHES = Object.freeze([
  Object.freeze({ step: 2, markets: [], channels: [], categories: [] }),
  Object.freeze({ step: 3, markets: [], channels: [], categories: [] }),
  Object.freeze({ completed: true, step: 3, markets: [], channels: [], categories: [] }),
])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, keys) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function deepEqualJson(left, right) {
  if (left === right) return true
  if (Array.isArray(left)) {
    return Array.isArray(right)
      && left.length === right.length
      && left.every((item, index) => deepEqualJson(item, right[index]))
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left).sort()
    const rightKeys = Object.keys(right).sort()
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key, index) => key === rightKeys[index] && deepEqualJson(left[key], right[key]))
  }
  return false
}

export function parseRequestBody(request) {
  if (request === null || typeof request !== 'object' || typeof request.postData !== 'string') return undefined
  try {
    return JSON.parse(request.postData)
  } catch {
    return undefined
  }
}

export function matchesSignedOutSendProbe(request) {
  if (request?.method !== 'POST' || request?.pathname !== '/.sage/session/send') return false
  const body = parseRequestBody(request)
  if (!exactKeys(body, ['matterRef', 'workspaceRoot', 'text'])) return false
  return body.matterRef === 'matter:signed-out-probe'
    && body.workspaceRoot === '/nonexistent/sage-signed-out-probe'
    && body.text === 'probe'
}

export function matchesReadOnlyPost(request) {
  if (request?.method !== 'POST') return false
  const body = parseRequestBody(request)
  switch (request.pathname) {
    case '/.sage/model-config':
      return exactKeys(body, ['action']) && body.action === 'catalog'
    case '/.sage/credentials':
      return exactKeys(body, ['action', 'name'])
        && body.action === 'describe'
        && typeof body.name === 'string'
        && body.name.length > 0
    case '/.sage/session/attempt-status':
      return exactKeys(body, [])
    default:
      return false
  }
}

export function matchesOnboardingSettingsWrite(request) {
  if (request?.method !== 'POST' || request?.pathname !== '/.sage/settings') return false
  const body = parseRequestBody(request)
  if (!exactKeys(body, ['family', 'patch']) || body.family !== 'onboarding') return false
  return ONBOARDING_PATCHES.some((patch) => deepEqualJson(body.patch, patch))
}

export function matchesBaselineDraftWrite(request) {
  if (request?.method !== 'POST' || request?.pathname !== '/.sage/settings') return false
  const body = parseRequestBody(request)
  if (!exactKeys(body, ['family', 'patch']) || body.family !== 'uiSession') return false
  if (!exactKeys(body.patch, ['draftsByMatter'])) return false
  const drafts = body.patch.draftsByMatter
  return exactKeys(drafts, ['__home__']) && drafts.__home__ === EXPECTED_DRAFT_TEXT
}

export function matchesBaselineSearch(request) {
  if (request?.method !== 'POST' || request?.pathname !== '/.sage/search') return false
  const body = parseRequestBody(request)
  return exactKeys(body, ['query']) && body.query === EXPECTED_SEARCH_QUERY
}

export function matchesKnowledgeBaseCreate(request) {
  if (request?.method !== 'POST' || request?.pathname !== '/.sage/knowledge/bases') return false
  const body = parseRequestBody(request)
  if (!isPlainObject(body)) return false
  const withKind = body.kind === 'base-create'
  const allowedKeys = withKind ? ['kind', 'name', 'scope', 'workspaceRefs'] : ['name', 'scope', 'workspaceRefs']
  if (!exactKeys(body, allowedKeys)) return false
  if (body.name !== EXPECTED_KNOWLEDGE_NAME || body.scope !== 'user') return false
  return Array.isArray(body.workspaceRefs) && body.workspaceRefs.length === 0
}

function withinOnboardingWindow(sequence, range) {
  if (range === undefined || range === null) return false
  if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.end < range.start) return false
  return Number.isInteger(sequence) && sequence >= range.start && sequence <= range.end
}

export function isAllowedPhaseWrite(phase, request, options = {}) {
  if (request === null || typeof request !== 'object') return false
  if (request.method === 'GET' || request.method === 'HEAD') return true
  if (matchesSignedOutSendProbe(request)) return true
  if (phase === 'baseline') {
    if (matchesReadOnlyPost(request)) return true
    if (matchesBaselineSearch(request)) return true
    if (matchesBaselineDraftWrite(request)) return true
    if (matchesOnboardingSettingsWrite(request)) {
      return withinOnboardingWindow(request.sequence, options.onboardingSequenceRange)
    }
    return false
  }
  if (phase === 'knowledge') {
    if (matchesReadOnlyPost(request)) return true
    if (matchesKnowledgeBaseCreate(request)) return true
    return false
  }
  return false
}

export function describeWriteRequest(request) {
  const body = parseRequestBody(request)
  return {
    method: request?.method ?? null,
    pathname: request?.pathname ?? null,
    action: typeof body?.action === 'string' ? body.action : null,
    family: typeof body?.family === 'string' ? body.family : null,
  }
}
