import assert from 'node:assert/strict'
import test from 'node:test'

import {
  EXPECTED_DRAFT_TEXT,
  describeWriteRequest,
  isAllowedPhaseWrite,
  matchesKnowledgeBaseCreate,
  matchesOnboardingSettingsWrite,
  matchesReadOnlyPost,
  matchesSignedOutSendProbe,
} from './desktop-live-check-write-policy.mjs'

const post = (pathname, body, sequence = 15) => ({
  method: 'POST',
  pathname,
  postData: JSON.stringify(body),
  sequence,
})

const onboardingStep2 = post('/.sage/settings', {
  family: 'onboarding',
  patch: { step: 2, markets: [], channels: [], categories: [] },
}, 14)

test('S002 onboarding settings write is accepted only inside the recorded S002 sequence window', () => {
  assert.equal(matchesOnboardingSettingsWrite(onboardingStep2), true)
  assert.equal(isAllowedPhaseWrite('baseline', onboardingStep2, { onboardingSequenceRange: { start: 12, end: 20 } }), true)
  assert.equal(isAllowedPhaseWrite('baseline', onboardingStep2, { onboardingSequenceRange: { start: 0, end: 10 } }), false)
  assert.equal(isAllowedPhaseWrite('baseline', onboardingStep2, {}), false)
  assert.equal(isAllowedPhaseWrite('knowledge', onboardingStep2, { onboardingSequenceRange: { start: 12, end: 20 } }), false)
})

test('unauthorized settings writes are rejected by exact family/patch matching', () => {
  const unauthorizedGeneral = post('/.sage/settings', {
    family: 'general',
    patch: { theme: 'dark' },
  })
  const unauthorizedOnboardingShape = post('/.sage/settings', {
    family: 'onboarding',
    patch: { step: 3, completed: true, injected: true },
  })
  const unauthorizedDraftKey = post('/.sage/settings', {
    family: 'uiSession',
    patch: { draftsByMatter: { other: EXPECTED_DRAFT_TEXT } },
  })
  const range = { start: 1, end: 100 }
  for (const request of [unauthorizedGeneral, unauthorizedOnboardingShape, unauthorizedDraftKey]) {
    assert.equal(isAllowedPhaseWrite('baseline', request, { onboardingSequenceRange: range }), false)
  }
  assert.equal(isAllowedPhaseWrite('knowledge', unauthorizedGeneral), false)
})

test('baseline exact draft uiSession write and exact search query are allowed; lookalikes are rejected', () => {
  const draftWrite = post('/.sage/settings', {
    family: 'uiSession',
    patch: { draftsByMatter: { __home__: EXPECTED_DRAFT_TEXT } },
  })
  assert.equal(isAllowedPhaseWrite('baseline', draftWrite, { onboardingSequenceRange: { start: 0, end: 0 } }), true)
  assert.equal(isAllowedPhaseWrite('knowledge', draftWrite), false)

  const search = post('/.sage/search', { query: '运行时状态' }, 35)
  assert.equal(isAllowedPhaseWrite('baseline', search, { onboardingSequenceRange: { start: 0, end: 0 } }), true)
  assert.equal(isAllowedPhaseWrite('baseline', post('/.sage/search', { query: 'any other query' }), { onboardingSequenceRange: { start: 0, end: 0 } }), false)
  assert.equal(isAllowedPhaseWrite('baseline', post('/.sage/search', { query: '运行时状态', extra: true }), { onboardingSequenceRange: { start: 0, end: 0 } }), false)
  assert.equal(isAllowedPhaseWrite('knowledge', search), false)
})

test('read-only POSTs require exact action bodies and reject write actions', () => {
  assert.equal(matchesReadOnlyPost(post('/.sage/model-config', { action: 'catalog' })), true)
  assert.equal(matchesReadOnlyPost(post('/.sage/model-config', { action: 'save-route', route: 'x' })), false)
  assert.equal(matchesReadOnlyPost(post('/.sage/credentials', { action: 'describe', name: 'DEEPSEEK_API_KEY' })), true)
  assert.equal(matchesReadOnlyPost(post('/.sage/credentials', { action: 'set', name: 'DEEPSEEK_API_KEY', value: 'secret' })), false)
  assert.equal(matchesReadOnlyPost(post('/.sage/session/attempt-status', {})), true)
  assert.equal(matchesReadOnlyPost(post('/.sage/session/attempt-status', { active: true })), false)

  for (const request of [
    post('/.sage/model-config', { action: 'catalog' }),
    post('/.sage/credentials', { action: 'describe', name: 'DEEPSEEK_API_KEY' }),
    post('/.sage/session/attempt-status', {}),
  ]) {
    assert.equal(isAllowedPhaseWrite('baseline', request, { onboardingSequenceRange: { start: 0, end: 0 } }), true)
    assert.equal(isAllowedPhaseWrite('knowledge', request), true)
  }
})

test('signed-out send probe requires exact route and body in both phases', () => {
  const probe = post('/.sage/session/send', {
    matterRef: 'matter:signed-out-probe',
    workspaceRoot: '/nonexistent/sage-signed-out-probe',
    text: 'probe',
  })
  assert.equal(matchesSignedOutSendProbe(probe), true)
  assert.equal(isAllowedPhaseWrite('baseline', probe, { onboardingSequenceRange: { start: 0, end: 0 } }), true)
  assert.equal(isAllowedPhaseWrite('knowledge', probe), true)
  const altered = post('/.sage/session/send', {
    matterRef: 'matter:signed-out-probe',
    workspaceRoot: '/tmp/real-root',
    text: 'probe',
  })
  assert.equal(matchesSignedOutSendProbe(altered), false)
  assert.equal(isAllowedPhaseWrite('knowledge', altered), false)
})

test('knowledge phase allows only the exact base-create request and zero generic settings writes', () => {
  const create = post('/.sage/knowledge/bases', {
    name: 'acceptance-knowledge',
    scope: 'user',
    workspaceRefs: [],
  })
  assert.equal(matchesKnowledgeBaseCreate(create), true)
  assert.equal(isAllowedPhaseWrite('knowledge', create), true)
  assert.equal(isAllowedPhaseWrite('baseline', create, { onboardingSequenceRange: { start: 0, end: 0 } }), false)
  assert.equal(isAllowedPhaseWrite('knowledge', post('/.sage/knowledge/bases', {
    name: 'other-base',
    scope: 'user',
    workspaceRefs: [],
  })), false)
  assert.equal(isAllowedPhaseWrite('knowledge', post('/.sage/knowledge/bases', {
    kind: 'note-append',
    baseId: 'kb-1',
    title: 't',
    content: 'c',
  })), false)
  assert.equal(isAllowedPhaseWrite('knowledge', post('/.sage/settings', {
    family: 'onboarding',
    patch: { completed: true, step: 3, markets: [], channels: [], categories: [] },
  })), false)
})

test('unrelated non-GET requests are rejected while GET and HEAD are always allowed', () => {
  const range = { start: 0, end: 100 }
  for (const request of [
    { method: 'DELETE', pathname: '/.sage/settings', postData: '{}', sequence: 1 },
    { method: 'PUT', pathname: '/.sage/model-config', postData: '{"action":"catalog"}', sequence: 1 },
    post('/.sage/preferences', { theme: 'dark' }),
    { method: 'POST', pathname: '/.sage/model-config', postData: 'not-json', sequence: 1 },
  ]) {
    assert.equal(isAllowedPhaseWrite('baseline', request, { onboardingSequenceRange: range }), false)
    assert.equal(isAllowedPhaseWrite('knowledge', request), false)
  }
  assert.equal(isAllowedPhaseWrite('baseline', { method: 'GET', pathname: '/.sage/state', sequence: 1 }, { onboardingSequenceRange: range }), true)
  assert.equal(isAllowedPhaseWrite('knowledge', { method: 'HEAD', pathname: '/index.html', sequence: 1 }), true)
  assert.deepEqual(describeWriteRequest(onboardingStep2), {
    method: 'POST',
    pathname: '/.sage/settings',
    action: null,
    family: 'onboarding',
  })
})
