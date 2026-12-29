import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  describeWriteRequest,
  isAllowedPhaseWrite,
  matchesBaselineSearch,
  matchesSignedOutSendProbe,
} from './desktop-live-check-write-policy.mjs'

const arguments_ = process.argv.slice(2)
const out = arguments_.shift()
const port = arguments_[0]?.startsWith('--') === false ? arguments_.shift() : '9232'
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url))
const productVersion = (() => {
  try {
    const product = JSON.parse(readFileSync(join(repoRoot, 'packaging-sage', 'product.json'), 'utf8'))
    const version = typeof product?.version === 'string' ? product.version.trim() : ''
    return /^\d+\.\d+\.\d+$/u.test(version) ? version : null
  } catch {
    return null
  }
})()
const SAGE_DATA_LOCALITY_CLAIM = '数据只保存在这台电脑上，不会上传。'
let phase = 'baseline'
let expectedPath
while (arguments_.length > 0) {
  const argument = arguments_.shift()
  if (argument === '--phase') phase = arguments_.shift()
  else if (argument === '--expected') expectedPath = arguments_.shift()
  else throw new Error(`Unknown argument: ${argument}`)
}
if (!out || !['baseline', 'first-save', 'restart', 'knowledge'].includes(phase)) {
  throw new Error('Usage: node desktop-live-check.mjs <evidence-dir> [cdp-port] [--phase baseline|first-save|restart|knowledge] [--expected <first-save-result.json>]')
}
/** Which phases read `--expected` (the first-launch result): `restart` compares the
 *  post-restart GET against the authoritative preferences captured before the restart.
 *
 *  The guard used to allow the flag for `restart` only, while the voice phase both reads it and
 *  asserts on it — so every DMG-06 run died at the voice step with `--expected is only valid for
 *  restart`, after the earlier phases had already passed (measured 2026-10-24). A guard narrower
 *  than its own consumers is a guard that fails on a correct run. ADR-0474 deleted the voice
 *  settings pane, so the voice phase left with it; `restart` is the only consumer now. */
const EXPECTED_PHASES = new Set(['restart'])
if (phase === 'restart' && expectedPath === undefined) throw new Error('--expected is required for restart')
if (!EXPECTED_PHASES.has(phase) && expectedPath !== undefined) throw new Error(`--expected is only valid for ${[...EXPECTED_PHASES].join(' / ')}`)
const expectedResult = expectedPath === undefined ? undefined : JSON.parse(readFileSync(expectedPath, 'utf8'))
const settingsSelectIds = {
  language: 'device-preferences-language',
  fontStyle: 'device-preferences-font-style',
  contentWidth: 'device-preferences-content-width',
  terminalTheme: 'device-preferences-terminal-theme',
  fileIcons: 'device-preferences-file-icons',
  iconAppearance: 'device-preferences-icon-appearance',
}
const settingsChoiceLabels = {
  theme: { system: '跟随系统', light: '浅色', dark: '深色' },
  density: { follow: '跟随风格', comfortable: '舒适', compact: '紧凑' },
}
// Non-GET request allowlisting lives in desktop-live-check-write-policy.mjs and matches exact
// method + pathname + body discriminator. S002 onboarding settings writes are valid only inside
// the S002 sequence window; knowledge has zero generic settings write whitelist (only its explicit
// CreateKnowledgeDialog base-create request plus action-matched read-only POSTs are allowed).
mkdirSync(out, { recursive: true })
const pages = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) }).then(response => response.json())
const productPages = pages.filter(page => page.type === 'page' && !page.url.startsWith('devtools:'))
assert.equal(productPages.length, 1, 'exactly one product window')
assert.equal(productPages[0].url, 'dsh-app://app/index.html')
const socket = new WebSocket(productPages[0].webSocketDebuggerUrl)
const pending = new Map()
const requests = []
const requestsById = new Map()
const exceptions = []
const consoleErrors = []
let nextId = 0
let requestSequence = 0
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data)
  if (message.method === 'Network.requestWillBeSent') {
    const request = {
      requestId: message.params.requestId,
      sequence: ++requestSequence,
      url: message.params.request.url,
      pathname: new URL(message.params.request.url).pathname,
      method: message.params.request.method,
      ...(message.params.request.postData === undefined ? {} : { postData: message.params.request.postData }),
      status: null,
      finished: false,
    }
    requests.push(request)
    requestsById.set(message.params.requestId, request)
  }
  if (message.method === 'Network.responseReceived') {
    const request = requestsById.get(message.params.requestId)
    if (request !== undefined) request.status = message.params.response.status
  }
  if (message.method === 'Network.loadingFinished') {
    const request = requestsById.get(message.params.requestId)
    if (request !== undefined) request.finished = true
  }
  if (message.method === 'Network.loadingFailed') {
    const request = requestsById.get(message.params.requestId)
    if (request !== undefined) {
      request.finished = true
      request.failure = message.params.errorText
    }
  }
  if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text)
  if (message.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(message.params.type)) {
    consoleErrors.push(message.params.args.map(argument => argument.value ?? argument.description ?? '').join(' '))
  }
  const waiter = pending.get(message.id)
  if (!waiter) return
  pending.delete(message.id)
  clearTimeout(waiter.timer)
  if (message.error) waiter.reject(new Error(message.error.message))
  else waiter.resolve(message.result)
})
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('CDP connection timeout')), 5000)
  socket.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
  socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP connection failed')) }, { once: true })
})
function send(method, params = {}) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 10000)
    pending.set(id, { resolve, reject, timer })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text)
  return response.result.value
}
async function waitFor(expression) {
  const end = Date.now() + 8000
  while (Date.now() < end) {
    if (await evaluate(expression)) return
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  throw new Error(`Condition not reached: ${expression}`)
}
async function waitUntil(predicate, label) {
  const end = Date.now() + 8000
  while (Date.now() < end) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  throw new Error(`Condition not reached: ${label}`)
}
async function click(selector) {
  const point = await evaluate(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) throw new Error('Missing control'); n.scrollIntoView({block:'nearest'}); const r = n.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2} })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
}
async function key(keyValue, virtualKey, modifiers = 0) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyValue, windowsVirtualKeyCode: virtualKey, modifiers })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyValue, windowsVirtualKeyCode: virtualKey, modifiers })
}
async function viewport(width, theme = 'light') {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
}
async function screenshot(name, fullPage = false) {
  const parameters = { format: 'png', captureBeyondViewport: fullPage }
  if (fullPage) {
    const { cssContentSize } = await send('Page.getLayoutMetrics')
    parameters.clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 }
  }
  const { data } = await send('Page.captureScreenshot', parameters)
  const buffer = Buffer.from(data, 'base64')
  writeFileSync(join(out, name), buffer)
  return { name, width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), bytes: buffer.length }
}
function assertDynamicVersion(documentVersion) {
  assert.ok(typeof documentVersion === 'string' && /^\d+\.\d+\.\d+$/u.test(documentVersion), 'document must carry a SemVer meta[name="sage-app-version"]')
  if (productVersion !== null) {
    assert.equal(documentVersion, productVersion, 'document version must match packaging-sage/product.json')
  }
  return documentVersion
}
function assertIdentityGateRefusal(result, label) {
  assert.equal(result?.status, 200, `${label} status`)
  assert.match(result?.body?.code ?? '', /^identity-/u, `${label} must refuse with identity-*`)
  assert.equal(result?.body?.stage, 'identity', `${label} stage must stay at identity`)
  assert.equal(result?.body?.retryable, false, `${label} refusal must be non-retryable`)
  return { status: result.status, code: result.body.code, stage: result.body.stage, retryable: result.body.retryable }
}
async function captureOfflineFonts() {
  const fontFaces = await evaluate(`Promise.all([
    document.fonts.load('600 28px "Noto Sans SC"', '跨境卖家的经营助手'),
    document.fonts.load('600 28px Manrope', 'Sage AI'),
  ]).then(groups => groups.map((faces, index) => ({
    requested: index === 0 ? 'Noto Sans SC' : 'Manrope',
    present: faces.length > 0,
    families: [...new Set(faces.map(face => face.family.replace(/^["']|["']$/gu, '')))],
    statuses: faces.map(face => face.status),
  })))`)
  const localAssets = await evaluate(`Promise.all([
    '/assets/fonts/manrope-var.woff2',
    '/assets/fonts/noto-sans-sc-600.woff2',
  ].map(async path => {
    const response = await fetch(path, { cache: 'no-store' })
    const bytes = (await response.arrayBuffer()).byteLength
    return { path, status: response.status, contentType: response.headers.get('content-type'), bytes }
  }))`)
  const resourceUrls = await evaluate(`performance.getEntriesByType('resource').map(entry => entry.name).filter(name => /\.woff2(?:$|\\?)/u.test(name) || name.includes('/assets/fonts/'))`)
  return { fontFaces, localAssets, resourceUrls }
}
function assertOfflineFonts(fonts) {
  assert.equal(fonts.fontFaces.length, 2, 'two brand font families must be probed')
  for (const face of fonts.fontFaces) {
    assert.equal(face.present, true, `${face.requested} must resolve an @font-face`)
    assert.ok(face.statuses.length > 0 && face.statuses.every(status => status === 'loaded'), `${face.requested} must load offline: ${JSON.stringify(face)}`)
    assert.ok(face.families.includes(face.requested), `${face.requested} family must be exposed: ${JSON.stringify(face.families)}`)
  }
  assert.deepEqual(fonts.localAssets.map(asset => asset.path).sort(), [
    '/assets/fonts/manrope-var.woff2',
    '/assets/fonts/noto-sans-sc-600.woff2',
  ].sort())
  for (const asset of fonts.localAssets) {
    assert.equal(asset.status, 200, `${asset.path} must be served from the local build`)
    assert.match(asset.contentType ?? '', /font\/woff2/u, `${asset.path} must keep the woff2 content type`)
    assert.ok(asset.bytes > 0, `${asset.path} must carry bytes`)
  }
  assert.equal(fonts.resourceUrls.some(url => /^https?:/iu.test(url)), false, `offline fonts must not come from the network: ${JSON.stringify(fonts.resourceUrls)}`)
}
async function chooseNativeSelect(selector, value) {
  // macOS Chromium ignores arrow keys on a CLOSED native select (probe, 2026-10-10: Home and
  // ArrowDown left the value unchanged in both plain and code/native-keyCode event shapes), and
  // its OS popup cannot be driven by CDP input at all. The portable mechanism — the same one
  // Playwright's selectOption uses — is the native value setter plus bubbling input/change
  // events, which is what a real selection ultimately delivers to the product handler.
  await evaluate(`(() => {
    const control = document.querySelector(${JSON.stringify(selector)})
    if (!(control instanceof HTMLSelectElement)) throw new Error('Missing native select')
    if (![...control.options].some(option => option.value === ${JSON.stringify(value)})) {
      throw new Error('Missing target option')
    }
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value').set
    setter.call(control, ${JSON.stringify(value)})
    control.dispatchEvent(new Event('input', { bubbles: true }))
    control.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await waitFor(`document.querySelector(${JSON.stringify(selector)})?.value === ${JSON.stringify(value)}`)
}
function assertDevicePreferences(value) {
  assert.deepEqual(Object.keys(value).sort(), ['effectiveTheme', 'requested', 'savedAt'])
  assert.deepEqual(Object.keys(value.requested).sort(), ['contentWidth', 'density', 'fileIcons', 'fontStyle', 'iconAppearance', 'language', 'style', 'terminalTheme', 'theme'])
  assert.ok(['light', 'dark', 'system'].includes(value.requested.theme))
  assert.ok(['zh', 'en'].includes(value.requested.language))
  assert.ok(['follow', 'comfortable', 'compact'].includes(value.requested.density))
  assert.ok(['sans', 'serif'].includes(value.requested.fontStyle))
  assert.ok(['standard', 'wide'].includes(value.requested.contentWidth))
  assert.ok(['follow', 'manual'].includes(value.requested.terminalTheme))
  assert.ok(['product', 'material'].includes(value.requested.fileIcons))
  assert.ok(['system', 'light', 'dark'].includes(value.requested.iconAppearance))
  assert.ok(['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus', 'dark'].includes(value.requested.style))
  assert.ok(value.savedAt === null || (typeof value.savedAt === 'string' && new Date(value.savedAt).toISOString() === value.savedAt))
  assert.ok(value.effectiveTheme === null || value.effectiveTheme === 'light' || value.effectiveTheme === 'dark')
  assert.equal('systemDark' in value, false)
  assert.equal('applies' in value, false)
}
async function settingsValues() {
  return evaluate(`(() => {
    const values = Object.fromEntries([...document.querySelectorAll('.settings-appearance select')].map(control => [control.name, control.value]))
    const checked = (group) => document.querySelector('[aria-label="' + group + '"] [role="radio"][aria-checked="true"]')
    const themeLabel = checked('外观模式')?.textContent?.trim()
    values.theme = themeLabel === '跟随系统' ? 'system' : themeLabel === '浅色' ? 'light' : themeLabel === '深色' ? 'dark' : undefined
    const densityLabel = checked('界面密度')?.textContent?.trim()
    values.density = densityLabel === '跟随风格' ? 'follow' : densityLabel === '舒适' ? 'comfortable' : densityLabel === '紧凑' ? 'compact' : undefined
    values.style = checked('主题风格')?.querySelector('[data-preview-style]')?.getAttribute('data-preview-style') ?? undefined
    return values
  })()`)
}
async function choosePreference(name, value) {
  if (name === 'style') {
    await chooseStyle(value)
    return
  }
  if (settingsSelectIds[name] !== undefined) {
    await chooseNativeSelect('#' + settingsSelectIds[name], value)
    return
  }
  const labels = settingsChoiceLabels[name] ?? {}
  const label = labels[value]
  if (label === undefined) throw new Error('Missing choice label for ' + name + '=' + value)
  await evaluate(`(() => {
    const group = document.querySelector('[aria-label="' + ${JSON.stringify(name === 'theme' ? '外观模式' : '界面密度')} + '"]')
    const button = [...(group?.querySelectorAll('[role="radio"]') ?? [])].find(node => node.textContent.trim() === ${JSON.stringify(label)})
    if (!(button instanceof HTMLButtonElement)) throw new Error('Missing choice ' + ${JSON.stringify(label)})
    button.click()
  })()`)
}
async function chooseStyle(value) {
  await evaluate(`(() => {
    const preview = document.querySelector('[aria-label="主题风格"] [data-preview-style="' + ${JSON.stringify(value)} + '"]')
    const button = preview?.closest('button')
    if (!(button instanceof HTMLButtonElement)) throw new Error('Missing style ' + ${JSON.stringify(value)})
    button.click()
  })()`)
}
async function captureFocusOrder(sectionSelector, focusSpec) {
  const sentinelId = 'va-focus-negative-control'
  // Start inside the pane, not at document.body: the settings nav precedes the pane in DOM order,
  // so a body walk would spend most of its budget on the shell and never reach the pane controls.
  await evaluate(`(() => {
    const section = document.querySelector(${JSON.stringify(sectionSelector)})
    if (section === null) throw new Error('Missing VA section')
    const first = section.querySelector('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')
    if (first === null) throw new Error('Missing focusable control in VA section')
    const sentinel = document.createElement('button')
    sentinel.id = ${JSON.stringify(sentinelId)}
    sentinel.type = 'button'
    sentinel.disabled = true
    sentinel.textContent = 'va focus negative control'
    sentinel.setAttribute('aria-label', 'va-focus-negative-control')
    first.insertAdjacentElement('afterend', sentinel)
    first.focus()
  })()`)
  const readActive = () => evaluate(`(() => {
    const node = document.activeElement
    const section = document.querySelector(${JSON.stringify(sectionSelector)})
    return {
      inSection: node !== null && section !== null && section.contains(node),
      id: node?.id ?? null,
      tag: node?.tagName ?? null,
      aria: node?.getAttribute('aria-label') ?? null,
      name: node?.getAttribute('name') ?? null,
      type: node?.getAttribute('type') ?? null,
      text: (node?.textContent ?? '').trim().slice(0, 60),
      disabled: node?.disabled ?? null,
    }
  })()`)
  const order = [await readActive()]
  assert.equal(order[0].inSection, true, 'the focus walk must start inside the VA section')
  for (let step = 0; step < 60; step += 1) {
    await key('Tab', 9)
    const active = await readActive()
    if (!active.inSection) break
    order.push(active)
  }
  await evaluate(`document.getElementById(${JSON.stringify(sentinelId)})?.remove()`)
  assert.equal(order.some(node => node.id === sentinelId || node.aria === 'va-focus-negative-control'), false,
    'a disabled sentinel must never enter the Tab order')
  assert.ok(order.length >= (focusSpec.minControls ?? 2), 'the focus walk must reach more than the first control')
  if (focusSpec.selectCount !== undefined) {
    assert.equal(order.filter(node => node.tag === 'SELECT').length, focusSpec.selectCount, 'every expected select must be tab-reachable')
  }
  if (focusSpec.submit === true) {
    assert.equal(order.some(node => node.tag === 'BUTTON' && node.type === 'submit'), true, 'the save button must be tab-reachable')
  }
  for (const aria of focusSpec.present ?? []) {
    assert.equal(order.some(node => node.aria === aria), true, `${aria} must be tab-reachable`)
  }
  for (const aria of focusSpec.absent ?? []) {
    assert.equal(order.some(node => node.aria === aria), false, `${aria} must stay out of the Tab order`)
  }
  return {
    order,
    sentinelReachable: false,
    coverage: 'partial',
    coverageNote: 'Tab order only; macOS native <select> popup, OS-global shortcuts and IME composition are not CDP-observable',
  }
}

async function captureAccessibility() {
  const sentinelName = 'va-ax-negative-control'
  // The sentinel is one live button on both sides of the collection: present when the tree is
  // read, absent after removal. That is the instrument control the AX distribution otherwise lacks.
  await evaluate(`(() => {
    document.querySelector('[data-va-ax-sentinel]')?.remove()
    const sentinel = document.createElement('button')
    sentinel.type = 'button'
    sentinel.textContent = 'va ax negative control'
    sentinel.setAttribute('aria-label', ${JSON.stringify(sentinelName)})
    sentinel.setAttribute('data-va-ax-sentinel', '')
    sentinel.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;width:120px;height:24px'
    document.body.appendChild(sentinel)
  })()`)
  await send('Accessibility.enable')
  const withSentinel = await send('Accessibility.getFullAXTree', {})
  const present = withSentinel.nodes.some(node => node.name?.value === sentinelName)
  assert.equal(present, true, 'the AX collector must observe a live sentinel button')
  await evaluate(`document.querySelector('[data-va-ax-sentinel]')?.remove()`)
  const clean = await send('Accessibility.getFullAXTree', {})
  assert.equal(clean.nodes.some(node => node.name?.value === sentinelName), false, 'the AX collector must not keep a removed sentinel')
  const roles = {}
  for (const node of clean.nodes) {
    const role = node.role?.value ?? 'unknown'
    roles[role] = (roles[role] ?? 0) + 1
  }
  assert.ok(clean.nodes.length > 0, 'the AX tree must not be empty')
  assert.ok((roles.button ?? 0) > 0, 'the AX tree must expose buttons')
  // The appearance pane's selects surface as combobox and the settings search is searchbox.
  // Require at least one text-entry/select role, not one exact role name.
  assert.ok((roles.textbox ?? 0) + (roles.searchbox ?? 0) + (roles.combobox ?? 0) > 0, 'the AX tree must expose a text-entry or select control')
  return { nodes: clean.nodes.length, roles, sentinel: { present, absent: true } }
}

async function captureSettingsVisual(prefix, spec, rows) {
  const {
    section: sectionSelector = '.settings-appearance',
    expectedTheme,
    expectedDensity,
    theme = 'dark',
    systemDark,
    systemDarkSource = 'renderer matchMedia (prefers-color-scheme: dark) before this phase applied emulation',
    expectSystemEffective = false,
    focus = {},
  } = spec
  const root = await evaluate(`(() => {
    const dataset = document.documentElement.dataset
    return {
      requestedTheme: dataset.sageThemeRequested ?? null,
      effectiveTheme: dataset.sageThemeEffective ?? null,
      density: dataset.sageDensity ?? null,
      wrongThemeKey: dataset.sageTheme ?? null,
      dpr: devicePixelRatio,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      noPreference: matchMedia('(prefers-reduced-motion: no-preference)').matches,
      mediaDark: matchMedia('(prefers-color-scheme: dark)').matches,
    }
  })()`)
  assert.ok(['light', 'dark'].includes(root.effectiveTheme), 'sageThemeEffective must be a measured light/dark value')
  assert.ok(['comfortable', 'compact'].includes(root.density), 'sageDensity must be a measured density value')
  assert.equal(root.wrongThemeKey, null, 'the VA reader must key on sageThemeEffective, not a guessed dataset key')
  if (expectedTheme !== undefined) {
    assert.equal(root.effectiveTheme, expectedTheme, 'effective theme must match the authoritative preferences')
    assert.notEqual(root.effectiveTheme, expectedTheme === 'dark' ? 'light' : 'dark', 'the other theme must not be read')
  }
  if (expectedDensity !== undefined) {
    assert.equal(root.density, expectedDensity, 'density must match the authoritative preferences')
    assert.notEqual(root.density, expectedDensity === 'compact' ? 'comfortable' : 'compact', 'the other density must not be read')
  }
  assert.equal(root.mediaDark, theme === 'dark', 'the VA harness must apply the requested media emulation')
  assert.equal(root.reducedMotion, true, 'the VA harness must apply reduced motion')
  assert.equal(root.noPreference, false, 'no-preference must not be reported while reduce is applied')
  assert.equal(typeof systemDark, 'boolean', 'systemDark must be read before the media emulation and carried into the evidence')
  if (expectSystemEffective === true) {
    assert.equal(root.effectiveTheme, systemDark ? 'dark' : 'light', 'the fresh-root effective theme must follow the observed systemDark')
  }
  const screenshots = rows.map(row => ({
    file: row.screenshot?.name ?? `desktop-settings-${prefix}-${row.width}-${theme}-${expectedDensity ?? 'unknown'}.png`,
    cssWidth: row.width,
    dpr: row.dpr,
    pngWidth: row.screenshot?.width ?? null,
    pngHeight: row.screenshot?.height ?? null,
    synthetic: row.synthetic,
    syntheticLabel: row.syntheticLabel,
  }))
  assert.equal(new Set(screenshots.map(shot => shot.pngWidth)).size, screenshots.length, 'each width must produce a distinct screenshot width')
  for (const shot of screenshots) {
    assert.equal(shot.dpr, 1, 'the VA harness must pin devicePixelRatio to 1')
    assert.equal(shot.pngWidth, Math.round(shot.cssWidth * shot.dpr), 'screenshot width must match css width * dpr')
    assert.ok(shot.pngHeight > 0, 'screenshot must have a measured height')
    assert.notEqual(shot.pngWidth, shot.cssWidth * 2, 'a dpr=1 capture must not be doubled')
  }
  const accessibility = await captureAccessibility()
  const focusResult = await captureFocusOrder(sectionSelector, focus)
  return {
    schema: 'sage.va.settings.v1',
    prefix,
    geometry: rows,
    theme: {
      requested: root.requestedTheme,
      effective: root.effectiveTheme,
      expected: expectedTheme ?? null,
      emulated: theme,
      mediaDark: root.mediaDark,
      systemDark,
      systemDarkSource,
      systemEffective: expectSystemEffective,
      wrongKeyAbsent: root.wrongThemeKey === null,
    },
    density: { observed: root.density, expected: expectedDensity ?? null },
    focus: focusResult,
    accessibility,
    screenshots,
    reducedMotion: { reduce: root.reducedMotion, noPreference: root.noPreference },
    viewportNote: 'The real window minWidth is 800 (main/shell/window.ts:81); widths below 800 are synthetic viewports',
    stateFallback: {
      stateDependent: false,
      label: null,
      note: 'Settings VA reads identity-exempt /.sage/device-preferences and /.sage/settings; no unauthenticated /.sage/state fallback is involved',
    },
  }
}

async function captureSettingsGeometry(prefix, spec) {
  const {
    section: sectionSelector = '.settings-appearance',
    fieldset: fieldsetSelector = 'fieldset',
    control: controlSelector = 'select',
    // Default is the appearance pane, so it tracks the same control map as the wait above.
    expectedControlCount = 6,
    expectedValues,
    saveButton = 'button[type="submit"]',
    status = '[role="status"]',
    theme = 'dark',
    visual = true,
    // The screenshot filename and the geometry row both record the density this capture was taken
    // under. Every caller already passes it; this destructuring did not take it, so the reference
    // below threw `expectedDensity is not defined` and took the whole DMG-06 acceptance run with
    // it (measured 2026-10-24: `first-save` phase failed with that message, so no acceptance
    // evidence could be produced from any rebuild).
    expectedDensity,
  } = spec
  const rows = []
  for (const width of [1440, 660, 320]) {
    await viewport(width, theme)
    const geometry = await evaluate(`(() => {
      const section = document.querySelector(${JSON.stringify(sectionSelector)})
      const fieldset = ${fieldsetSelector === null ? 'null' : `section?.querySelector(${JSON.stringify(fieldsetSelector)})`}
      const button = ${saveButton === null ? 'null' : `section?.querySelector(${JSON.stringify(saveButton)})`}
      const statusNode = ${status === null ? 'null' : `section?.querySelector(${JSON.stringify(status)})`}
      const rect = node => { const value = node?.getBoundingClientRect(); return value === undefined ? null : { left:value.left, right:value.right, top:value.top, bottom:value.bottom, width:value.width, height:value.height } }
      return {
        width: innerWidth,
        htmlScroll: document.documentElement.scrollWidth,
        bodyScroll: document.body.scrollWidth,
        section: rect(section),
        fieldset: rect(fieldset),
        controls: [...(section?.querySelectorAll(${JSON.stringify(controlSelector)}) ?? [])].map(control => ({ name:control.name ?? control.getAttribute('aria-label'), value:control.value, disabled:control.disabled, visible:control.getClientRects().length > 0, rect:rect(control) })),
        button: ${saveButton === null ? 'null' : '{ disabled:button?.disabled, visible:button?.getClientRects().length > 0, rect:rect(button) }'},
        status: ${status === null ? 'null' : '{ visible:statusNode?.getClientRects().length > 0, rect:rect(statusNode) }'},
      }
    })()`)
    const dpr = await evaluate('devicePixelRatio')
    geometry.synthetic = width < 800
    geometry.syntheticLabel = width < 800 ? `合成视口 @${width}` : `窗口兼容视口 @${width}`
    const shot = await screenshot(`desktop-settings-${prefix}-${width}-${theme}-${expectedDensity ?? 'unknown'}.png`, true)
    geometry.dpr = dpr
    geometry.screenshot = shot
    rows.push(geometry)
    assert.equal(geometry.width, width, `settings viewport width at ${width}`)
    assert.ok(geometry.htmlScroll <= width + 1, `settings html horizontal reflow at ${width}`)
    assert.ok(geometry.bodyScroll <= width + 1, `settings body horizontal reflow at ${width}`)
    assert.ok(geometry.section.left >= -1 && geometry.section.right <= width + 1, `settings section remains inside viewport at ${width}`)
    if (fieldsetSelector !== null) assert.ok(geometry.fieldset.width > 120, `settings fieldset remains readable at ${width}`)
    assert.equal(geometry.controls.length, expectedControlCount, `settings control count at ${width}`)
    if (expectedValues !== undefined) {
      assert.ok(geometry.controls.every(control => control.visible && (control.name === 'language' ? control.disabled === true : !control.disabled) && control.rect.width > 80 && control.rect.left >= -1 && control.rect.right <= width + 1), `settings controls remain usable at ${width}`)
      const observedValues = Object.fromEntries(geometry.controls.map(control => [control.name, control.value]))
      // Only the controls the pane renders are comparable; the preference document may keep retired keys.
      const comparedKeys = Object.keys(observedValues).filter((key) => expectedValues[key] !== undefined)
      assert.deepEqual(Object.fromEntries(comparedKeys.map((key) => [key, observedValues[key]])), Object.fromEntries(comparedKeys.map((key) => [key, expectedValues[key]])), `settings values remain authoritative at ${width}`)
    }
    if (saveButton !== null) assert.ok(geometry.button.visible && !geometry.button.disabled && geometry.button.rect.left >= -1 && geometry.button.rect.right <= width + 1, `settings save remains usable at ${width}`)
    if (status !== null) assert.ok(geometry.status.visible && geometry.status.rect.left >= -1 && geometry.status.rect.right <= width + 1, `settings status remains visible at ${width}`)
  }
  return { rows, visual: visual ? await captureSettingsVisual(prefix, spec, rows) : null }
}
const evidence = { phase, productWindows: productPages.map(({ url, title }) => ({ url, title })), reads: {}, requests, exceptions, consoleErrors }
try {
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Network.enable')
  await waitFor("document.querySelector('#sage-desktop-root')?.dataset.sageDesktopMounted === 'true'")
  // S001 (Figma 01 登录 / Stitch 2.7 login gate): a packaged non-trial root boots signed-out, so
  // the login surface replaces the whole shell and neither S002 nor [data-desktop-read] can
  // mount — the wait below would time out on a correct release build. Verify the V2 gate, the
  // dynamic version footer and signed-out business-route refusal before entering through the real
  // trial/local entry. Packaged trialBuild auto-signs-in and never shows S001, so this branch is
  // a no-op for trial batches.
  await waitFor(`['S001', 'S002'].some(screen => document.querySelector('[data-sage-screen="' + screen + '"]') !== null) || ['blocked', 'read'].includes(document.querySelector('[data-desktop-read]')?.dataset.desktopRead)`)
  if (await evaluate(`document.querySelector('[data-sage-screen="S001"]') !== null`)) {
    await waitFor("document.querySelector('[data-sage-screen=\"S001\"] button.login-primary') !== null")
    await viewport(1440, 'light')
    const loginGate = await evaluate(`(() => {
      const screen = document.querySelector('[data-sage-screen="S001"]')
      const local = screen?.querySelector('button.login-local-byok') ?? null
      const trial = [...(screen?.querySelectorAll('button.login-trial') ?? [])].find(button => !button.classList.contains('login-local-byok')) ?? null
      const footer = screen?.querySelector('.first-run-version') ?? null
      const footerRect = footer === null ? null : (() => { const r = footer.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } })()
      return {
        screen: screen?.getAttribute('data-sage-screen') ?? null,
        isLoginPage: screen?.classList.contains('login-page') ?? false,
        heading: screen?.querySelector('h1')?.textContent?.trim() ?? null,
        primaryLabel: screen?.querySelector('button.login-primary')?.getAttribute('aria-label') ?? null,
        localByokLabel: local?.getAttribute('aria-label') ?? null,
        trialLabel: trial?.getAttribute('aria-label') ?? null,
        entrySelector: local !== null ? 'button.login-local-byok' : (trial !== null ? 'button.login-trial:not(.login-local-byok)' : null),
        footer: footer?.textContent?.trim() ?? null,
        footerRect,
        documentVersion: document.querySelector('meta[name="sage-app-version"]')?.getAttribute('content')?.trim() ?? null,
        viewport: { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth },
        sidebarPresent: document.querySelector('aside') !== null,
      }
    })()`)
    assert.equal(loginGate.screen, 'S001')
    assert.equal(loginGate.isLoginPage, true, '01 login gate must render the login-page surface')
    assert.equal(loginGate.sidebarPresent, false, '01 login gate must not render the shell sidebar')
    assert.ok(loginGate.heading === '登录 Sage' || loginGate.heading === 'Sign in to Sage', `unexpected login heading: ${loginGate.heading}`)
    assert.ok(loginGate.primaryLabel === '使用账号登录' || loginGate.primaryLabel === 'Sign in with Account', `unexpected login primary label: ${loginGate.primaryLabel}`)
    assert.ok(loginGate.entrySelector !== null, '01 login gate must expose a trial or local entry')
    const loginVersion = assertDynamicVersion(loginGate.documentVersion)
    assert.equal(loginGate.footer, `Sage v${loginVersion} · ${SAGE_DATA_LOCALITY_CLAIM}`, '01 footer must render the dynamic product version and data locality claim')
    assert.equal(loginGate.viewport.width, 1440, '01 login gate viewport width must be 1440')
    assert.equal(loginGate.viewport.height, 900, '01 login gate viewport height must be 900')
    assert.ok(loginGate.viewport.scrollWidth <= 1441, `01 login gate must not scroll horizontally: ${loginGate.viewport.scrollWidth}`)
    assert.ok(loginGate.footerRect !== null && loginGate.footerRect.width > 0 && loginGate.footerRect.height > 0
      && loginGate.footerRect.left >= -1 && loginGate.footerRect.right <= 1441 && loginGate.footerRect.bottom <= 901,
      `01 footer must be visible in the 1440x900 gate: ${JSON.stringify(loginGate.footerRect)}`)
    await screenshot('desktop-login-1440-light.png')
    const signedOutGate = await evaluate(`(async () => {
      const grab = async (path, init) => {
        const response = await fetch(path, init)
        let body = null
        try { body = await response.json() } catch {}
        return { status: response.status, body }
      }
      return {
        bootstrap: await grab('/.sage/bootstrap', { cache: 'no-store' }),
        state: await grab('/.sage/state', { cache: 'no-store' }),
        sessionSend: await grab('/.sage/session/send', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ matterRef: 'matter:signed-out-probe', workspaceRoot: '/nonexistent/sage-signed-out-probe', text: 'probe' }),
          cache: 'no-store',
        }),
      }
    })()`)
    assert.equal(signedOutGate.bootstrap.status, 200)
    assert.equal(signedOutGate.bootstrap.body?.auth?.status, 'signed-out', '01 login gate must boot signed-out')
    evidence.reads.signedOutGate = {
      bootstrap: { status: signedOutGate.bootstrap.status, auth: signedOutGate.bootstrap.body.auth.status, runtime: signedOutGate.bootstrap.body.runtime?.status ?? null },
      state: assertIdentityGateRefusal(signedOutGate.state, 'signed-out /.sage/state'),
      sessionSend: assertIdentityGateRefusal(signedOutGate.sessionSend, 'signed-out /.sage/session/send'),
    }
    evidence.reads.login = {
      ...loginGate,
      version: loginVersion,
      entry: loginGate.entrySelector === 'button.login-local-byok' ? 'local-byok' : 'trial',
    }
    await click(loginGate.entrySelector)
    await waitFor(`document.querySelector('[data-sage-screen="S001"]') === null`)
  }
  // S002 (Figma 02 首次引导, 83c82346): a fresh root lands on the three-step wizard once the
  // state poll resolves, and the wizard has no [data-desktop-read] node. The gate renders the
  // shell while 'loading', so a one-shot S002 probe races the swap — wait for either terminal
  // surface instead, then walk the wizard honestly （下一步 → 下一步 → 跳过） when it is the
  // one that won — W6 (ADR-0507) made the steps 欢迎 → 接通模型 → 业务, and 跳过 lives only
  // on the final picks step. On roots where onboarding is already completed the screen never
  // mounts and this is a no-op.
  await waitFor(`document.querySelector('[data-sage-screen="S002"]') !== null || ['blocked', 'read'].includes(document.querySelector('[data-desktop-read]')?.dataset.desktopRead)`)
  // The gate swaps shell→wizard in the commit after state.kind flips to 'read'; give that
  // pending swap a beat to land before deciding which surface won.
  await new Promise(resolve => setTimeout(resolve, 300))
  let onboardingSequenceRange = { start: requestSequence, end: requestSequence }
  if (await evaluate("document.querySelector('[data-sage-screen=\"S002\"]') !== null")) {
    const onboardingStart = requestSequence
    const clickWizardButton = async (label) => {
      await waitFor(`[...document.querySelectorAll('.onboarding-actions button')].some(n => n.textContent.trim() === ${JSON.stringify(label)})`)
      const point = await evaluate(`(() => { const b = [...document.querySelectorAll('.onboarding-actions button')].find(n => n.textContent.trim() === ${JSON.stringify(label)}); b.scrollIntoView({block:'nearest'}); const r = b.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2} })()`)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
    }
    await clickWizardButton('下一步')
    await waitFor("document.querySelector('.onboarding-progress')?.textContent?.includes('第 2 步') === true")
    await clickWizardButton('下一步')
    await waitFor("document.querySelector('.onboarding-progress')?.textContent?.includes('第 3 步') === true")
    await clickWizardButton('跳过')
    await waitFor("document.querySelector('[data-sage-screen=\"S002\"]') === null")
    onboardingSequenceRange = { start: onboardingStart, end: requestSequence }
  }
  await waitFor("['blocked', 'read'].includes(document.querySelector('[data-desktop-read]')?.dataset.desktopRead)")
  evidence.reads.initial = await evaluate(`({
    title: document.title,
    hero: document.querySelector('.welcome-heading .home-hero-title')?.textContent?.trim() ?? null,
    catalog: !!document.querySelector('.state-directory,.review-bar'),
    sidebar: document.querySelector('aside[aria-label="桌面侧栏"]')?.innerText ?? null,
    input: !!document.querySelector('textarea[aria-label="任务输入"]'),
    state: document.querySelector('[data-desktop-read]')?.dataset.desktopRead ?? null,
  })`)
  assert.ok(evidence.reads.initial.hero !== null && evidence.reads.initial.hero.length > 0, 'V2 home hero title must render')
  assert.equal(evidence.reads.initial.catalog, false)
  assert.equal(evidence.reads.initial.input, true)
  const documentVersion = assertDynamicVersion(await evaluate(`document.querySelector('meta[name="sage-app-version"]')?.getAttribute('content')?.trim() ?? null`))
  evidence.reads.version = { documentVersion, productVersion }
  const fonts = await captureOfflineFonts()
  assertOfflineFonts(fonts)
  evidence.reads.fonts = fonts
  evidence.reads.service = await evaluate(`fetch('/.sage/state',{cache:'no-store'}).then(async r=>({status:r.status,body:await r.json()}))`)
  assert.equal(evidence.reads.service.status, 200)
  // Fresh root + signed out: the A3 identity freshness gate (`main/index.ts:1568-1577`) runs
  // ahead of the route handler for every `/.sage/*` path except login/logout/bootstrap/
  // device-preferences (`identity-route-gate.ts`). So the FIRST named refusal on an
  // unauthenticated read is `identity-refresh-unavailable` at stage `identity` — not
  // `projection-read-unavailable`, which the route handler only reaches once identity is fresh.
  // The old assertion pinned that signed-in reading, so it could never pass on the acceptance
  // path (fresh root, no login) and `accept-dmg` would go red for the wrong reason.
  evidence.reads.csp = await evaluate("fetch('/index.html',{method:'HEAD'}).then(r=>r.headers.get('content-security-policy'))")
  assert.match(evidence.reads.csp, /frame-src 'none'/)
  evidence.reads.bootstrap = await evaluate(`fetch('/.sage/bootstrap',{cache:'no-store'}).then(async r=>({status:r.status,body:await r.json()}))`)
  assert.equal(evidence.reads.bootstrap.status, 200)
  assert.deepEqual(Object.keys(evidence.reads.bootstrap.body).sort(), ['auth', 'display', 'identityFailure', 'runtime', 'trialActive'])
  assert.ok([null, 'identity-refresh-unavailable', 'identity-refresh-rejected'].includes(evidence.reads.bootstrap.body.identityFailure))
  assert.equal(typeof evidence.reads.bootstrap.body.trialActive, 'boolean')
  assert.ok(['ready', 'recovering', 'unavailable'].includes(evidence.reads.bootstrap.body.runtime?.status))
  assert.ok(['signed-in', 'signed-out', 'pending'].includes(evidence.reads.bootstrap.body.auth?.status))
  assert.equal('displayName' in evidence.reads.bootstrap.body.auth, false)
  assert.ok(['light', 'dark', 'system'].includes(evidence.reads.bootstrap.body.display?.theme))
  assert.ok(['comfortable', 'compact'].includes(evidence.reads.bootstrap.body.display?.density))
  if (evidence.reads.bootstrap.body.auth?.status === 'signed-in') {
    // ADR-0429 D1: packaged trialBuild activates trial mode automatically without env vars.
    assert.equal(evidence.reads.service.body.service?.auth?.status, 'signed-in')
    assert.ok(['已登录', '本机密钥直连'].includes(await evaluate("document.querySelector('.account-row small')?.textContent")), 'signed-in or local-byok account row must render 已登录 or 本机密钥直连')
    evidence.reads.attemptStatus = await evaluate("fetch('/.sage/session/attempt-status',{method:'POST',headers:{'content-type':'application/json'},body:'{}',cache:'no-store'}).then(async r=>({status:r.status,body:await r.json()}))")
    assert.equal(evidence.reads.attemptStatus.status, 200)
    assert.equal(evidence.reads.attemptStatus.body?.active ?? null, null, 'packaged launch must not hold a stuck active attempt')
  } else {
    assert.equal(evidence.reads.service.body.code, 'identity-refresh-unavailable')
    assert.equal(evidence.reads.service.body.stage, 'identity')
    assert.equal(await evaluate("document.querySelector('.account-row small')?.textContent"), '未登录')
  }
  evidence.reads.devicePreferences = await evaluate(`fetch('/.sage/device-preferences',{cache:'no-store'}).then(async r=>({status:r.status,body:await r.json()}))`)
  assert.equal(evidence.reads.devicePreferences.status, 200)
  assertDevicePreferences(evidence.reads.devicePreferences.body)
  const requestedPreferences = evidence.reads.devicePreferences.body.requested
  const effectiveDensity = evidence.reads.bootstrap.body.display.density
  assert.equal(effectiveDensity, requestedPreferences.density === 'follow' ? 'comfortable' : requestedPreferences.density)
  await waitFor(`document.documentElement.dataset.sageThemeRequested === ${JSON.stringify(requestedPreferences.theme)}`)
  await waitFor(`document.documentElement.dataset.sageDensity === ${JSON.stringify(effectiveDensity)}`)
  assert.equal(await evaluate('document.documentElement.dataset.sageThemeEffective'), evidence.reads.devicePreferences.body.effectiveTheme ?? 'unknown')
  await viewport(1440)
  await screenshot('desktop-home-1440-light.png')
  await click('button[aria-label="账号与设置"]')
  await waitFor("!!document.querySelector('#sage-account-menu button[aria-label=\"账号与设置页\"]')")
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
  await click('button[aria-label="账号与设置页"]')
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await evaluate("document.querySelectorAll('.settings-appearance select').length === 6")) break
    await new Promise(resolve => setTimeout(resolve, 250))
    if (await evaluate("document.querySelectorAll('.settings-appearance select').length === 6")) break
    if (!(await evaluate("!!document.querySelector('#sage-account-menu button[aria-label=\"账号与设置页\"]')"))) {
      await click('button[aria-label="账号与设置"]')
      await waitFor("!!document.querySelector('#sage-account-menu button[aria-label=\"账号与设置页\"]')")
    }
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    await click('button[aria-label="账号与设置页"]')
  }
  // BR-40: style is five cards, theme/density are radio groups; six advanced fields stay native
  // selects. The values are read through the same DOM paths the product renders.
  await waitFor("document.querySelectorAll('.settings-appearance select').length === 6")
  await waitFor("document.querySelectorAll('[aria-label=\"主题风格\"] [role=\"radio\"]').length === 5")
  await waitUntil(async () => {
    const values = await settingsValues()
    return Object.keys(requestedPreferences).every((key) => values[key] === requestedPreferences[key])
  }, 'settings controls reflect the requested preference values')
  evidence.reads.settings = await evaluate(`({
    heading: document.querySelector('.settings-appearance h2')?.textContent,
    selects: [...document.querySelectorAll('.settings-appearance select')].map(control => ({ id: control.id, name: control.name, value: control.value, disabled: control.disabled })),
    copy: document.querySelector('.settings-appearance header p')?.textContent,
  })`)
  assert.equal(evidence.reads.settings.heading, requestedPreferences.language === 'en' ? 'Appearance & Display' : '外观与显示')
  assert.deepEqual(evidence.reads.settings.selects.map(({ name }) => name).sort(), ['contentWidth', 'fileIcons', 'fontStyle', 'iconAppearance', 'language', 'terminalTheme'])
  assert.ok(evidence.reads.settings.selects.every(({ name, disabled }) => name === 'language' ? disabled === true : !disabled), 'five active advanced controls must be enabled and deferred language select disabled')
  // The pane exposes six controls; the preference document may carry retired keys.
  const uiValues = await settingsValues()
  const uiKeys = Object.keys(uiValues).filter((key) => requestedPreferences[key] !== undefined)
  assert.deepEqual(Object.fromEntries(uiKeys.map((key) => [key, uiValues[key]])), Object.fromEntries(uiKeys.map((key) => [key, requestedPreferences[key]])))
  assert.match(evidence.reads.settings.copy, requestedPreferences.language === 'en' ? /Pick a theme style, color mode, and density/ : /选择主题风格、明暗和界面松紧/)

  if (phase === 'first-save') {
    const freshDefaults = {
      // ADR-0732 (Wave D9.5): DEFAULT_DISPLAY_PREFERENCE_VALUES.theme is 'light'.
      theme: 'light',
      language: 'zh',
      density: 'follow',
      fontStyle: 'sans',
      contentWidth: 'standard',
      terminalTheme: 'follow',
      fileIcons: 'product',
      iconAppearance: 'system',
      // ADR-0730: a fresh root defaults to the business `sage` style (商务 · 稳重 · 14px).
      style: 'sage',
    }
    const savedValues = {
      theme: 'dark',
      // i18n.english-pack is deferred (feature-gate.ts): the V2 appearance pane locks
      // #device-preferences-language to zh and disables the en option, so 'en' is unreachable.
      language: 'zh',
      density: 'compact',
      fontStyle: 'serif',
      contentWidth: 'wide',
      terminalTheme: 'manual',
      fileIcons: 'material',
      iconAppearance: 'dark',
      // Keep the saved style equal to the fresh default: switching styles mounts the
      // `.settings-switch-toast` live region ahead of the save status (both role=status).
      style: 'sage',
    }
    const expectedFreshKeys = Object.keys(freshDefaults)
    assert.deepEqual(Object.fromEntries(Object.keys(evidence.reads.devicePreferences.body.requested).filter((key) => expectedFreshKeys.includes(key)).map((key) => [key, evidence.reads.devicePreferences.body.requested[key]])), Object.fromEntries(expectedFreshKeys.map((key) => [key, freshDefaults[key]])))
    assert.equal(evidence.reads.devicePreferences.body.savedAt, null)
    // V2 language gate: i18n.english-pack stays deferred, so the select is locked to zh and the
    // en option remains visible but disabled. Pin that lock instead of asserting an unreachable save.
    const languageGate = await evaluate(`(() => {
      const select = document.querySelector('#device-preferences-language')
      const en = select?.querySelector('option[value="en"]') ?? null
      return {
        present: select !== null,
        value: select?.value ?? null,
        disabled: select?.disabled ?? null,
        enOptionPresent: en !== null,
        enOptionDisabled: en instanceof HTMLOptionElement ? en.disabled : null,
        optionValues: [...(select?.options ?? [])].map(option => option.value),
      }
    })()`)
    assert.equal(languageGate.present, true, 'first-save must render #device-preferences-language')
    assert.equal(languageGate.value, 'zh', 'i18n.english-pack is deferred; the language select must lock to zh')
    assert.equal(languageGate.disabled, true, 'i18n.english-pack deferred must disable #device-preferences-language')
    assert.equal(languageGate.enOptionPresent, true, 'language select must keep the en option visible')
    assert.equal(languageGate.enOptionDisabled, true, 'i18n.english-pack deferred must disable the en option')
    assert.ok(languageGate.optionValues.includes('zh'), 'language select must offer zh')
    evidence.reads.languageGate = languageGate
    // Read the OS appearance before this phase applies any media emulation. Earlier S001/home
    // captures call viewport(1440, 'light'), so clear any active CDP media emulation first.
    await send('Emulation.setEmulatedMedia', { features: [] })
    await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve()))')
    const systemDark = await evaluate(`matchMedia('(prefers-color-scheme: dark)').matches`)
    assert.equal(typeof systemDark, 'boolean')
    // Pre-save capture: the same pane under the opposite media emulation and the fresh effective
    // comfortable density (ADR-0619: requested=follow resolves to comfortable). The post-save
    // capture below is dark/compact, so the pair shows the persist transition.
    const beforeSave = await captureSettingsGeometry('first-save-before', {
      expectedDensity: effectiveDensity,
      expectedValues: freshDefaults,
      expectedTheme: 'light',
      theme: 'light',
      systemDark,
      systemDarkSource: 'renderer matchMedia (prefers-color-scheme: dark) on the fresh root before this phase applied emulation; fresh-root requested theme is light (ADR-0732)',
      expectSystemEffective: false,
      focus: { selectCount: 5, submit: true },
    })
    await evaluate(`(() => {
      window.__sagePreferenceAcceptance = []
      const form = document.querySelector('.settings-appearance form')
      const status = document.querySelector('.settings-appearance [role="status"]')
      const record = () => window.__sagePreferenceAcceptance.push({ busy:form?.getAttribute('aria-busy'), status:status?.textContent })
      new MutationObserver(record).observe(form, { attributes:true, childList:true, subtree:true, characterData:true })
      record()
    })()`)
    for (const [name, value] of Object.entries(savedValues)) {
      if (name === 'language') continue
      await choosePreference(name, value)
    }
    const savedUiValues = await settingsValues()
    const savedKeys = Object.keys(savedUiValues).filter((key) => savedValues[key] !== undefined)
    assert.deepEqual(Object.fromEntries(savedKeys.map((key) => [key, savedUiValues[key]])), Object.fromEntries(savedKeys.map((key) => [key, savedValues[key]])))
    const transactionMarker = requestSequence
    await click('.settings-appearance button[type="submit"]')
    await waitFor("document.querySelector('.settings-appearance [role=status]')?.textContent.includes('上次保存：')")
    await waitUntil(() => {
      const transaction = requests.filter(request => request.sequence > transactionMarker
        && (request.pathname === '/.sage/preferences' || request.pathname === '/.sage/device-preferences'))
      return transaction.length >= 2 && transaction.every(request => request.finished)
    }, 'preferences POST followed by authoritative GET')
    const transaction = requests.filter(request => request.sequence > transactionMarker
      && (request.pathname === '/.sage/preferences' || request.pathname === '/.sage/device-preferences'))
    assert.equal(transaction.length, 2, 'save must issue exactly one POST and one authoritative GET')
    const [post, read] = transaction
    assert.equal(post.method, 'POST')
    assert.equal(post.pathname, '/.sage/preferences')
    assert.equal(post.status, 200)
    assert.deepEqual(JSON.parse(post.postData), savedValues)
    assert.equal(read.method, 'GET')
    assert.equal(read.pathname, '/.sage/device-preferences')
    assert.equal(read.status, 200)
    assert.ok(read.sequence > post.sequence, 'authoritative GET must follow preference POST')
    const response = await send('Network.getResponseBody', { requestId: read.requestId })
    assert.equal(response.base64Encoded, false, 'device preferences response must be JSON text')
    const authoritative = JSON.parse(response.body)
    read.responseBody = authoritative
    assertDevicePreferences(authoritative)
    assert.deepEqual(Object.fromEntries(Object.keys(savedValues).map((key) => [key, authoritative.requested[key]])), savedValues)
    assert.equal(typeof authoritative.savedAt, 'string')
    assert.equal(authoritative.effectiveTheme, 'dark')
    const authoritativeUi = Object.fromEntries(Object.keys(savedValues).map((key) => [key, authoritative.requested[key]]))
    const afterSaveUi = await settingsValues()
    assert.deepEqual(Object.fromEntries(Object.keys(savedValues).map((key) => [key, afterSaveUi[key]])), authoritativeUi)
    assert.match(await evaluate("document.querySelector('.settings-appearance [role=status]')?.textContent"), new RegExp(authoritative.savedAt.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')))
    const history = await evaluate('window.__sagePreferenceAcceptance')
    assert.ok(history.some(item => item.busy === 'true' || item.status?.includes('正在保存')), 'settings must expose an observed saving state')
    evidence.reads.preferenceTransaction = { marker: transactionMarker, postSequence: post.sequence, getSequence: read.sequence }
    evidence.reads.authoritativeDevicePreferences = authoritative
    const firstCapture = await captureSettingsGeometry('first-save', {
      expectedDensity: authoritative.requested.density,
      expectedValues: authoritative.requested,
      expectedTheme: authoritative.effectiveTheme,
      theme: 'dark',
      systemDark,
      systemDarkSource: 'carried from the pre-save fresh-root capture; the requested theme is now dark, so renderer matchMedia no longer carries the OS fact',
      focus: { selectCount: 5, submit: true },
    })
    evidence.reads.settingsGeometry = firstCapture.rows
    evidence.reads.visual = { schema: 'sage.va.settings-pair.v1', beforeSave: beforeSave.visual, afterSave: firstCapture.visual }
  } else if (phase === 'restart') {
    const expected = expectedResult?.reads?.authoritativeDevicePreferences
    assertDevicePreferences(expected)
    assert.deepEqual(evidence.reads.devicePreferences.body, expected, 'restart GET must preserve requested values and savedAt')
    const restartUi = await settingsValues()
    assert.deepEqual(Object.fromEntries(Object.keys(restartUi).map((key) => [key, expected.requested[key]])), Object.fromEntries(Object.keys(restartUi).map((key) => [key, restartUi[key]])))
    evidence.reads.authoritativeDevicePreferences = evidence.reads.devicePreferences.body
    const systemDark = expectedResult?.reads?.visual?.beforeSave?.theme?.systemDark
    assert.equal(typeof systemDark, 'boolean', 'restart VA requires the fresh-root systemDark from the first-save capture')
    const restartCapture = await captureSettingsGeometry('restart', {
      expectedDensity: expected.requested.density,
      expectedValues: expected.requested,
      expectedTheme: expected.effectiveTheme ?? undefined,
      theme: 'dark',
      systemDark,
      systemDarkSource: 'carried from the fresh-root first-save capture (native appearance before the requested theme was applied)',
      focus: { selectCount: 5, submit: true },
    })
    evidence.reads.settingsGeometry = restartCapture.rows
    evidence.reads.visual = restartCapture.visual
    assert.equal(requests.filter(request => request.method === 'POST' && request.pathname === '/.sage/preferences').length, 0, 'restart must not POST device preferences')
  }

  if (phase === 'baseline') {
  evidence.reads.settingsGeometry = []
  for (const width of [1440, 660, 320]) {
    await viewport(width)
    const geometry = await evaluate(`({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      fieldsetWidth: document.querySelector('.settings-appearance fieldset')?.getBoundingClientRect().width,
      selectWidths: [...document.querySelectorAll('.settings-appearance select')].map(control => control.getBoundingClientRect().width),
    })`)
    evidence.reads.settingsGeometry.push(geometry)
    assert.ok(geometry.scroll <= geometry.width + 1, `settings horizontal reflow at ${width}`)
    assert.ok(geometry.fieldsetWidth > 120, `settings fieldset remains readable at ${width}`)
    assert.ok(geometry.selectWidths.every(value => value > 80), `settings controls remain readable at ${width}`)
    await screenshot(`desktop-settings-${width}.png`)
  }
  await viewport(1440, 'light')
  await click('button[aria-label="新任务"]')
  await waitFor("!!document.querySelector('textarea[aria-label=\"任务输入\"]')")
  await waitFor("document.querySelector('.welcome-heading .home-hero-title')?.textContent?.trim().length > 0")
  const homeGeometry1440 = await evaluate(`(() => {
    const rect = node => {
      if (!node) return null
      const r = node.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }
    }
    return {
      width: innerWidth,
      height: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      sidebar: rect(document.querySelector('aside.product-sidebar')),
      surface: rect(document.querySelector('main.product-surface')),
      composer: rect(document.querySelector('.home-composer')),
      hero: document.querySelector('.welcome-heading .home-hero-title')?.textContent?.trim() ?? null,
    }
  })()`)
  assert.equal(homeGeometry1440.width, 1440, 'V2 window width must be 1440')
  assert.equal(homeGeometry1440.height, 900, 'V2 window height must be 900')
  assert.ok(homeGeometry1440.scrollWidth <= 1441, `V2 home must not scroll horizontally: ${homeGeometry1440.scrollWidth}`)
  assert.ok(homeGeometry1440.sidebar !== null && Math.abs(homeGeometry1440.sidebar.width - 256) <= 1, `V2 sidebar must keep 256px rail at 1440: ${JSON.stringify(homeGeometry1440.sidebar)}`)
  assert.ok(homeGeometry1440.sidebar.height !== null && Math.abs(homeGeometry1440.sidebar.height - 900) <= 1, `V2 sidebar must span the 900px window: ${JSON.stringify(homeGeometry1440.sidebar)}`)
  assert.ok(homeGeometry1440.surface !== null && homeGeometry1440.surface.width > 0 && homeGeometry1440.surface.right <= 1441, `V2 main surface must fit the 1440px window: ${JSON.stringify(homeGeometry1440.surface)}`)
  assert.ok(homeGeometry1440.composer !== null && homeGeometry1440.composer.width > 80, `V2 home composer must be readable at 1440x900: ${JSON.stringify(homeGeometry1440.composer)}`)
  evidence.reads.v2HomeGeometry = homeGeometry1440
  // Deterministic precondition: the tool may re-run against the same live page, so the draft
  // flow starts from an explicitly emptied composer instead of assuming a fresh window.
  await evaluate(`(() => { const t = document.querySelector('textarea[aria-label="任务输入"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await click('textarea[aria-label="任务输入"]')
  await evaluate(`document.querySelector('textarea[aria-label="任务输入"]')?.focus({ preventScroll: true })`)
  await send('Input.insertText', { text: '请保留这份未发送的草稿' })
  await waitFor("document.querySelector('textarea[aria-label=\"任务输入\"]').value === '请保留这份未发送的草稿'")
  const composerReady = await evaluate(`(() => {
    const composer = document.querySelector('.home-composer')
    const send = document.querySelector('button[aria-label="发送任务"]')
    const status = document.querySelector('.composer-status-line')
    return {
      exists: composer !== null,
      state: composer?.getAttribute('data-composer-state') ?? null,
      readiness: composer?.getAttribute('data-send-readiness') ?? null,
      sendDisabled: send?.disabled ?? null,
      statusLine: status?.textContent?.trim() ?? null,
      draft: document.querySelector('textarea[aria-label="任务输入"]')?.value ?? null,
    }
  })()`)
  assert.equal(composerReady.exists, true, 'V2 home composer must render')
  assert.equal(composerReady.draft, '请保留这份未发送的草稿')
  assert.equal(composerReady.state, 'editing', 'V2 home composer enters editing state with a draft')
  assert.equal(composerReady.readiness, null, 'V2 home composer has no retired V1 send-readiness gate')
  assert.equal(composerReady.sendDisabled, false, 'V2 home send action is enabled for a drafted new task')
  assert.match(composerReady.statusLine ?? '', /发送后会先生成开工确认卡/u, 'V2 home composer explains the kickoff confirmation')
  evidence.reads.composerReady = composerReady
  await click('button[aria-label="资料"]')
  await waitFor("!!document.querySelector('#composer-materials-menu[role=\"menu\"]')")
  const materialsMenu = await evaluate(`(() => {
    const menu = document.querySelector('#composer-materials-menu')
    return {
      label: menu?.getAttribute('aria-label') ?? null,
      uploadItem: menu?.querySelector('button[aria-label="上传附件"]') !== null,
      addFolderItem: menu?.querySelector('button[aria-label="添加文件夹"]') !== null,
      workspaceFilesUnavailable: menu?.querySelector('button[aria-label="工作区文件：暂不可用"]') !== null,
      filesNotes: [...(menu?.querySelectorAll('.context-files-note') ?? [])].map(node => node.textContent.trim()),
    }
  })()`)
  assert.equal(materialsMenu.label, '资料')
  assert.equal(materialsMenu.uploadItem, true, 'V2 materials menu exposes 上传附件')
  assert.equal(materialsMenu.addFolderItem, true, 'V2 materials menu exposes 添加文件夹')
  assert.equal(materialsMenu.workspaceFilesUnavailable, true, 'V2 unbound new task exposes 工作区文件：暂不可用')
  assert.ok(materialsMenu.filesNotes.some(text => text.includes('先开始或打开一个任务')), 'V2 materials menu explains the file attachment prerequisite')
  await click('button[aria-label="工作区文件：暂不可用"]')
  await waitFor("!document.querySelector('#composer-materials-menu')")
  await waitFor("document.querySelector('.composer-local-note')?.textContent.includes('请先绑定文件夹后再引用文件，草稿已保留。')")
  assert.equal(await evaluate("document.querySelector('textarea[aria-label=\"任务输入\"]').value"), '请保留这份未发送的草稿')
  evidence.reads.materialsMenu = materialsMenu
  await click('button[aria-label="资料"]')
  await waitFor("!!document.querySelector('#composer-materials-menu')")
  await key('ArrowDown', 40)
  await key('Escape', 27)
  await waitFor("!document.querySelector('#composer-materials-menu')")
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), '资料')
  await click('button[aria-label="搜索"]')
  // Atelier 3.0: the 搜索 row opens the ⌘K command palette first; its footer action
  // 打开完整搜索页 routes to the full SearchPage that this phase verifies.
  await waitFor(`!!document.querySelector('[data-cmdk-palette="true"]') || !!document.querySelector('section.search-page[aria-label="搜索"]')`)
  if (await evaluate(`!!document.querySelector('[data-cmdk-palette="true"]')`)) {
    await click('[data-cmdk-palette="true"] button[aria-label="打开完整搜索页"]')
    await waitFor(`!document.querySelector('[data-cmdk-palette="true"]')`)
  }
  await waitFor("!!document.querySelector('section.search-page[aria-label=\"搜索\"]')")
  assert.equal(await evaluate("document.querySelector('section.search-page h1')?.textContent?.trim()"), '搜索')
  await waitFor(`!!document.querySelector('textarea[aria-label="搜索查询"]')`)
  await evaluate(`(() => { const t = document.querySelector('textarea[aria-label="搜索查询"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  const searchMarker = requestSequence
  await click('textarea[aria-label="搜索查询"]')
  await send('Input.insertText', { text: '运行时状态' })
  await waitFor(`document.querySelector('textarea[aria-label="搜索查询"]').value === '运行时状态'`)
  // The page debounces a backend search 320 ms after typing; an explicit 执行搜索 click either
  // wins the race (clearing the pending debounce) or is a no-op while that request is busy.
  // Give the debounce first refusal, then click only when no POST was issued, so this step
  // always observes exactly one POST /.sage/search.
  const findSearchPost = () => requests.find(request => request.sequence > searchMarker && request.method === 'POST' && request.pathname === '/.sage/search')
  await new Promise(resolve => setTimeout(resolve, 400))
  let searchTrigger = 'debounce'
  if (findSearchPost() === undefined) {
    searchTrigger = 'button'
    await click('button[aria-label="执行搜索"]')
    await waitUntil(() => findSearchPost() !== undefined, 'V2 search POST issued')
  }
  await waitUntil(() => findSearchPost()?.finished === true, 'V2 search POST completes')
  const searchPost = findSearchPost()
  assert.equal(searchPost.status, 200, 'V2 search route must answer 200')
  const searchResponse = await send('Network.getResponseBody', { requestId: searchPost.requestId })
  assert.equal(searchResponse.base64Encoded, false, 'search response must be JSON text')
  const searchBody = JSON.parse(searchResponse.body)
  await waitFor("document.querySelector('button[aria-label=\"执行搜索\"]')?.disabled === false")
  await new Promise(resolve => setTimeout(resolve, 80))
  const searchUi = await evaluate(`(() => {
    const page = document.querySelector('section.search-page')
    return {
      heading: page?.querySelector('h1')?.textContent?.trim() ?? null,
      query: page?.querySelector('textarea[aria-label="搜索查询"]')?.value ?? null,
      sections: page?.querySelectorAll('.search-section').length ?? 0,
      backendSections: page?.querySelectorAll('section.search-section[aria-label="相关任务"], section.search-section[aria-label="会话"]').length ?? 0,
      matterHits: page?.querySelectorAll('[aria-label="事项命中列表"] .search-hit').length ?? 0,
      matterEmptyNote: page?.querySelector('section.search-section[aria-label="相关任务"] .search-note')?.textContent?.trim() ?? null,
      notes: [...(page?.querySelectorAll('.search-note') ?? [])].map(note => ({ text: note.textContent?.trim() ?? '', reason: note.getAttribute('data-reason') })),
      note: page?.querySelector('.search-note')?.textContent?.trim() ?? null,
      noteReason: page?.querySelector('.search-note')?.getAttribute('data-reason') ?? null,
    }
  })()`)
  assert.equal(searchUi.heading, '搜索')
  assert.equal(searchUi.query, '运行时状态')
  if (searchBody?.state === 'read') {
    assert.ok(Array.isArray(searchBody.matters), 'V2 search read response must carry matters')
    assert.ok(searchUi.backendSections >= 2, 'V2 search read response must render matter and session sections')
    assert.equal(searchUi.matterHits, searchBody.matters.length, 'rendered matter hits must match the authoritative response')
    if (searchBody.matters.length === 0) assert.match(searchUi.matterEmptyNote ?? '', /没有找到匹配的任务/u)
    evidence.reads.searchOutcome = 'read'
  } else {
    const refusedState = ['refused', 'unavailable', 'denied', 'stale'].includes(searchBody?.state)
    const expectedReason = refusedState && typeof searchBody?.code === 'string' && searchBody.code.length > 0
      ? searchBody.code
      : 'search-result-unrecognised'
    assert.equal(searchUi.backendSections, 0, 'non-read search outcome must not render backend result sections')
    assert.equal(searchUi.matterHits, 0, 'non-read search outcome must not fabricate hits')
    assert.ok(searchUi.notes.some(note => note.reason === expectedReason && note.text.length > 0), `non-read search outcome must render an honest notice with data-reason=${expectedReason}: ${JSON.stringify(searchUi.notes)}`)
    evidence.reads.searchOutcome = 'refused'
  }
  evidence.reads.search = { status: searchPost.status, responseState: searchBody?.state ?? null, trigger: searchTrigger, ui: searchUi }
  await click('button[aria-label="关闭搜索"]')
  await waitFor("!document.querySelector('section.search-page[aria-label=\"搜索\"]')")
  assert.equal(await evaluate("document.querySelector('textarea[aria-label=\"任务输入\"]')?.value ?? null"), '请保留这份未发送的草稿')
  // V2 sidebar: two semantic groups (工作 4 + 资源 4) plus the ungrouped 搜索 row.
  if (await evaluate("document.querySelector('nav#desktop-sidebar-content')?.hidden === true")) {
    await click('button[aria-label="展开侧栏"]')
    await waitFor("document.querySelector('nav#desktop-sidebar-content')?.hidden === false")
  }
  const sidebar = await evaluate(`(() => {
    const aside = document.querySelector('aside.product-sidebar[aria-label="桌面侧栏"]')
    const nav = aside?.querySelector('nav#desktop-sidebar-content[aria-label="主导航"]') ?? null
    const groups = [...(nav?.querySelectorAll('.sidebar-nav-section[role="group"]') ?? [])].map(group => ({
      label: group.getAttribute('aria-label') ?? null,
      items: [...group.querySelectorAll('button.sidebar-row[aria-label]')].map(button => button.getAttribute('aria-label')),
    }))
    const ungrouped = [...(nav?.querySelectorAll('button.sidebar-row[aria-label]') ?? [])]
      .filter(button => button.closest('.sidebar-nav-section') === null)
      .map(button => button.getAttribute('aria-label'))
    return { present: aside !== null, navPresent: nav !== null, groups, ungrouped }
  })()`)
  assert.equal(sidebar.present, true, 'V2 shell must render aside.product-sidebar')
  assert.equal(sidebar.navPresent, true, 'V2 shell must render nav#desktop-sidebar-content')
  assert.equal(sidebar.groups.length, 2, 'V2 sidebar must keep 工作 and 资源 groups')
  assert.ok(sidebar.groups[0].label === '工作' || sidebar.groups[0].label === 'Work', `unexpected 工作 group label: ${sidebar.groups[0].label}`)
  assert.ok(sidebar.groups[1].label === '资源' || sidebar.groups[1].label === 'Resources', `unexpected 资源 group label: ${sidebar.groups[1].label}`)
  assert.deepEqual(sidebar.groups.map(group => group.items), [
    ['工作流', '进行中', '收件', '成果'],
    ['专家', '知识中心', '扩展', '自动化'],
  ])
  assert.ok(sidebar.ungrouped.includes('搜索'), 'V2 sidebar must keep ungrouped 搜索 above the groups')
  const navigationItems = sidebar.groups.flatMap(group => group.items)
  const pageLandmarks = {
    '工作流': 'section.workflows-pane[aria-label="工作流"]',
    '进行中': 'section.partition-page[aria-label="进行中"]',
    '收件': 'section.partition-page[aria-label="收件"]',
    '成果': 'section.partition-page[aria-label="成果"]',
    '专家': 'section.experts-page[aria-label="专家"]',
    '知识中心': 'section.knowledge-page[aria-label="知识中心"]',
    '扩展': 'section.extensions-page',
    '自动化': 'section.automation-page[aria-label="自动化"]',
  }
  const visitedNavigation = []
  for (const label of navigationItems) {
    const landmark = pageLandmarks[label]
    assert.ok(landmark !== undefined, `missing V2 page landmark for ${label}`)
    await click(`aside.product-sidebar button.sidebar-row[aria-label="${label}"]`)
    await waitFor(`!!document.querySelector(${JSON.stringify(landmark)})`)
    const active = await evaluate(`document.querySelector('aside.product-sidebar button.sidebar-row[aria-label="${label}"]')?.getAttribute('aria-current') ?? null`)
    assert.equal(active, 'page', `${label} sidebar row must become current`)
    visitedNavigation.push(label)
    if (label === '专家') {
      await waitFor("document.querySelectorAll('.experts-page .expert-card').length === 53")
      await waitFor("[...document.querySelectorAll('.experts-page img.expert-avatar')].length === 53 && [...document.querySelectorAll('.experts-page img.expert-avatar')].every(img => img.complete && img.naturalWidth === 256 && img.naturalHeight === 256)")
      const avatars = await evaluate(`[...document.querySelectorAll('.experts-page img.expert-avatar')].map(img => ({ src: img.currentSrc || img.src, width: img.naturalWidth, height: img.naturalHeight, complete: img.complete }))`)
      assert.equal(avatars.length, 53, 'V2 experts page must render 53 avatars')
      assert.ok(avatars.every(img => img.complete && img.width === 256 && img.height === 256), 'all 53 expert avatars must decode to 256x256')
      assert.ok(avatars.every(img => img.src.startsWith('dsh-app://app/assets/experts/') && img.src.endsWith('.webp')), 'all 53 expert avatars must come from local .webp assets')
      assert.equal(avatars.filter(img => img.src.endsWith('.webp')).length, 53, '53/53 expert avatars must be .webp')
      evidence.reads.expertsAvatars = { count: avatars.length, webpCount: 53, size: { width: 256, height: 256 }, sample: avatars[0]?.src ?? null }
    }
  }
  assert.equal(visitedNavigation.length, 8, 'V2 sidebar navigation must traverse 8/8 entries')
  evidence.reads.sidebarNavigation = { groups: sidebar.groups, ungrouped: sidebar.ungrouped, visited: visitedNavigation, count: `${String(visitedNavigation.length)}/8` }
  await click('aside.product-sidebar button.sidebar-row[aria-label="新任务"]')
  await waitFor(`!!document.querySelector('textarea[aria-label="任务输入"]')`)
  assert.equal(await evaluate("document.querySelector('textarea[aria-label=\"任务输入\"]').value"), '请保留这份未发送的草稿')
  await waitFor("document.querySelector('.composer-local-note')?.textContent.includes('草稿已保留')")
  assert.ok(evidence.reads.login !== undefined, 'baseline requires a fresh signed-out root to verify 01 login gate')
  assert.ok(evidence.reads.signedOutGate !== undefined, 'baseline must verify signed-out business route refusal')
  const searchPosts = requests.filter(matchesBaselineSearch)
  assert.equal(searchPosts.length, 1, 'V2 search page must issue exactly one POST /.sage/search')
  const signedOutSendProbes = requests.filter(matchesSignedOutSendProbe)
  assert.equal(signedOutSendProbes.length, 1, 'signed-out gate must exercise exactly one /.sage/session/send refusal')
  const unexpectedWrites = requests.filter(request => !isAllowedPhaseWrite('baseline', request, { onboardingSequenceRange }))
  assert.equal(unexpectedWrites.length, 0, `unexpected non-GET requests in baseline: ${JSON.stringify(unexpectedWrites.map(describeWriteRequest))}`)
  evidence.reads.interactions = {
    settingsMounted: true,
    draftRetained: true,
    navigationRetained: true,
    escapeReturnedFocus: true,
    materialsUnavailableNotice: true,
    searchHandled: true,
    searchPosts: searchPosts.length,
    signedOutRouteRefused: true,
  }
  evidence.reads.geometry = []
  for (const [width, theme] of [[1440, 'dark'], [660, 'light'], [320, 'light']]) {
    await viewport(width, theme)
    const geometry = await evaluate(`(() => {
      const sidebarRect = document.querySelector('aside.product-sidebar')?.getBoundingClientRect() ?? null
      return {
        width: innerWidth,
        height: innerHeight,
        scroll: document.documentElement.scrollWidth,
        inputWidth: document.querySelector('textarea[aria-label="任务输入"]')?.getBoundingClientRect().width ?? 0,
        ink: getComputedStyle(document.body).color,
        theme: document.documentElement.dataset.sageThemeEffective,
        sidebarWidth: sidebarRect?.width ?? null,
        sidebarHeight: sidebarRect?.height ?? null,
      }
    })()`)
    evidence.reads.geometry.push({ ...geometry, themeSimulation: theme })
    assert.equal(geometry.width, width, `geometry width at ${width}`)
    assert.equal(geometry.height, 900, `geometry height at ${width}`)
    assert.ok(geometry.scroll <= geometry.width + 1, `horizontal reflow at ${width}`)
    assert.ok(geometry.inputWidth > 80, `readable input width at ${width}`)
    if (width === 1440) {
      assert.ok(geometry.sidebarWidth !== null && Math.abs(geometry.sidebarWidth - 256) <= 1, `V2 sidebar rail at 1440: ${geometry.sidebarWidth}`)
      assert.ok(geometry.sidebarHeight !== null && Math.abs(geometry.sidebarHeight - 900) <= 1, `V2 sidebar height at 1440: ${geometry.sidebarHeight}`)
    }
    await screenshot(`desktop-${width}-${theme}.png`)
  }
  }

  if (phase === 'knowledge') {
    // The shared prefix already opened 账号与设置. The product sidebar is still present; the
    // knowledge centre is its own page. Do NOT wait for `[data-desktop-read]` here: that node is
    // composer-only (page.tsx gates it on composerSurface), so it never appears inside settings.
    await click('button[aria-label="知识中心"]')
    await waitFor("!!document.querySelector('section[aria-label=\"知识中心\"]')")
    await waitFor("document.querySelector('section[aria-label=\"知识中心\"] h1')?.textContent === '知识中心'")

    // The four QDR.OBS02 row controls below are local UI state; none of them needs the state
    // read. Collect them before `/.sage/state` is touched, so the signed-out acceptance root can
    // still produce their evidence.
    const shell = await evaluate(`(() => {
      const page = document.querySelector('section[aria-label="知识中心"]')
      return {
        heading: page.querySelector('h1')?.textContent ?? null,
        tablist: !!page.querySelector('[role=tablist][aria-label="知识视图"]'),
        tabs: [...page.querySelectorAll('[role=tab][aria-label]')].map(tab => tab.getAttribute('aria-label')),
        refresh: !!page.querySelector('button[aria-label="刷新"]'),
        feedback: !!page.querySelector('button[aria-label="问题反馈"]'),
        search: !!page.querySelector('input[aria-label="搜索知识库"]'),
        tools: !!page.querySelector('.page-tools[aria-label="知识库工具"]'),
        createButton: !!page.querySelector('button[aria-label="创建知识库"]'),
        filterButton: !!page.querySelector('button[aria-label="全部工作区"]'),
      }
    })()`)
    assert.equal(shell.heading, '知识中心')
    assert.equal(shell.tablist, true)
    // B4-03 (ADR-0442 Q3-09) removed the Repo Wiki tab; G8/S042 added 知识图谱 and Stitch 2.7
    // `app_42` added 授权范围, so the tablist is exactly these three — order pinned.
    assert.deepEqual(shell.tabs, ['知识库', '知识图谱', '授权范围'])
    assert.equal(shell.refresh, true)
    assert.equal(shell.feedback, true)
    assert.equal(shell.search, true)
    assert.equal(shell.tools, true)
    assert.equal(shell.createButton, true)
    assert.equal(shell.filterButton, true)
    evidence.reads.knowledgeShell = shell

    // knowledge.create.open: the button is always present; it opens a local dialog.
    await click('button[aria-label="创建知识库"]')
    await waitFor("!!document.querySelector('[role=dialog][aria-label=\"创建知识库\"]')")
    const createShell = await evaluate(`(() => {
      const dialog = document.querySelector('[role=dialog][aria-label="创建知识库"]')
      return {
        heading: dialog.querySelector('header strong')?.textContent ?? null,
        nameInput: !!dialog.querySelector('input[aria-label="知识库名称"]'),
        scopes: [...dialog.querySelectorAll('input[type=radio]')].map(input => input.getAttribute('aria-label')),
        close: !!dialog.querySelector('button[aria-label="关闭"]'),
        cancel: !!dialog.querySelector('button[aria-label="取消"]'),
        create: !!dialog.querySelector('button[aria-label="创建"]'),
        createDisabled: dialog.querySelector('button[aria-label="创建"]')?.disabled ?? null,
      }
    })()`)
    assert.equal(createShell.heading, '创建知识库')
    assert.equal(createShell.nameInput, true)
    assert.deepEqual(createShell.scopes, ['用户', '工作区'])
    assert.equal(createShell.close, true)
    assert.equal(createShell.cancel, true)
    assert.equal(createShell.create, true)
    assert.equal(createShell.createDisabled, true)

    // knowledge.create.workspace: the workspace scope opens a local menu. On the signed-out
    // acceptance root the workspaces prop is `[]` (it rides the same state read), so the named
    // empty note is the observable branch; a read state must instead list every workspace.
    await click('[role=dialog][aria-label="创建知识库"] input[aria-label="工作区"]')
    await waitFor("document.querySelector('[role=dialog][aria-label=\"创建知识库\"] button[aria-label=\"选择工作区\"]') !== null")
    await click('[role=dialog][aria-label="创建知识库"] button[aria-label="选择工作区"]')
    await waitFor("!!document.querySelector('[role=dialog][aria-label=\"创建知识库\"] [role=menu][aria-label=\"工作区列表\"]')")
    const workspaceMenu = await evaluate(`(() => {
      const dialog = document.querySelector('[role=dialog][aria-label="创建知识库"]')
      const menu = dialog.querySelector('[role=menu][aria-label="工作区列表"]')
      return {
        scopeWorkspace: dialog.querySelector('input[aria-label="工作区"]')?.checked ?? null,
        menuOpen: !!menu,
        empty: menu?.textContent.includes('暂无工作区') ?? null,
        options: menu ? [...menu.querySelectorAll('[role=menuitemcheckbox]')].map(item => item.getAttribute('aria-label')) : [],
        createDisabled: dialog.querySelector('button[aria-label="创建"]')?.disabled ?? null,
      }
    })()`)
    assert.equal(workspaceMenu.scopeWorkspace, true)
    assert.equal(workspaceMenu.menuOpen, true)
    assert.equal(workspaceMenu.createDisabled, true, 'workspace scope without a selection must keep 创建 disabled')
    assert.equal(workspaceMenu.empty === true ? workspaceMenu.options.length === 0 : workspaceMenu.options.length > 0, true)

    // knowledge.create.ready: a name in user scope turns the local create button on; the click
    // stops at the named not-wired notice (no store provider, no network write).
    await click('[role=dialog][aria-label="创建知识库"] input[aria-label="用户"]')
    await waitFor("!document.querySelector('[role=dialog][aria-label=\"创建知识库\"] [role=menu][aria-label=\"工作区列表\"]')")
    await click('[role=dialog][aria-label="创建知识库"] input[aria-label="知识库名称"]')
    const knowledgeName = 'acceptance-knowledge'
    await send('Input.insertText', { text: knowledgeName })
    await waitFor(`document.querySelector('[role=dialog][aria-label="创建知识库"] input[aria-label="知识库名称"]').value === ${JSON.stringify(knowledgeName)}`)
    const ready = await evaluate(`(() => {
      const dialog = document.querySelector('[role=dialog][aria-label="创建知识库"]')
      return {
        userScope: dialog.querySelector('input[aria-label="用户"]')?.checked ?? null,
        name: dialog.querySelector('input[aria-label="知识库名称"]')?.value ?? null,
        createDisabled: dialog.querySelector('button[aria-label="创建"]')?.disabled ?? null,
      }
    })()`)
    assert.equal(ready.userScope, true)
    assert.equal(ready.name, knowledgeName)
    assert.equal(ready.createDisabled, false)
    await click('[role=dialog][aria-label="创建知识库"] button[aria-label="创建"]')
    await waitFor("(() => { const dlg = document.querySelector('[role=dialog][aria-label=\"创建知识库\"]'); if (!dlg) return true; const t = dlg.querySelector('p[role=status].knowledge-dialog-notice')?.textContent ?? ''; return t.includes('创建未生效') || t.includes('创建尚未接通'); })()")
    const createNotice = await evaluate("(() => { const dlg = document.querySelector('[role=dialog][aria-label=\"创建知识库\"]'); if (!dlg) return 'created-and-closed'; return dlg.querySelector('p[role=status].knowledge-dialog-notice')?.textContent ?? null; })()")
    assert.match(createNotice, /created-and-closed|创建未生效|创建尚未接通/)
    evidence.reads.knowledgeRows = {
      'knowledge.create.open': createShell,
      'knowledge.create.workspace': workspaceMenu,
      'knowledge.create.ready': { ...ready, notice: createNotice },
    }
    const stillOpen = await evaluate("!!document.querySelector('[role=dialog][aria-label=\"创建知识库\"]')")
    if (stillOpen) {
      await click('[role=dialog][aria-label="创建知识库"] button[aria-label="关闭"]')
      await waitFor("!document.querySelector('[role=dialog][aria-label=\"创建知识库\"]')")
    }

    // knowledge.workspace-filter.open: the page-level filter menu is local; it opens with the
    // default option and closes on selection.
    await click('button[aria-label="全部工作区"]')
    await waitFor("!!document.querySelector('[role=menu][aria-label=\"工作区筛选\"]')")
    const filterMenu = await evaluate(`(() => {
      const menu = document.querySelector('[role=menu][aria-label="工作区筛选"]')
      return {
        menuOpen: !!menu,
        options: menu ? [...menu.querySelectorAll('[role=menuitemradio]')].map(item => item.textContent) : [],
        selected: menu ? [...menu.querySelectorAll('[role=menuitemradio]')].filter(item => item.getAttribute('aria-checked') === 'true').map(item => item.textContent) : [],
      }
    })()`)
    assert.equal(filterMenu.menuOpen, true)
    assert.equal(filterMenu.options[0], '全部工作区')
    assert.deepEqual(filterMenu.selected, ['全部工作区'])
    await click('[role=menu][aria-label="工作区筛选"] [role=menuitemradio]')
    await waitFor("!document.querySelector('[role=menu][aria-label=\"工作区筛选\"]')")
    evidence.reads.knowledgeRows['knowledge.workspace-filter.open'] = { ...filterMenu, closed: true }

    // Last: the authoritative state read. The knowledge readout rides `/.sage/state`; on the
    // signed-out acceptance root that route is identity-gated (`index.ts` exempts only login/
    // logout/bootstrap/device-preferences; ADR-0384 added preferences). A denial is recorded as
    // a known condition, not a phase failure: the four rows above do not need it.
    const fetched = await evaluate(`fetch('/.sage/state',{cache:'no-store'}).then(async r=>({status:r.status,body:await r.json()}))`)
    assert.equal(fetched.status, 200)
    const body = fetched.body
    const denial = body !== null && typeof body === 'object'
      && typeof body.code === 'string' && body.stage === 'identity'
    const knowledgeSlot = body !== null && typeof body === 'object'
      && body.readout !== null && typeof body.readout === 'object'
      && body.readout.knowledge !== undefined
      ? body.readout.knowledge
      : undefined
    const readout = knowledgeSlot !== null && typeof knowledgeSlot === 'object'
      && (knowledgeSlot.state === 'read' || knowledgeSlot.state === 'unavailable')
      ? knowledgeSlot
      : undefined
    const knowledgeMalformed = knowledgeSlot !== undefined && readout === undefined
    const stateWorkspaces = body !== null && typeof body === 'object'
      && body.workspaces !== null && typeof body.workspaces === 'object'
      && body.workspaces.state === 'read'
      ? body.workspaces.entries.map(entry => entry.title)
      : null
    evidence.reads.knowledgeState = knowledgeSlot === undefined
      ? {
        status: fetched.status,
        identityBlocked: denial,
        noKnowledgeSlot: !denial,
        code: typeof body?.code === 'string' ? body.code : null,
        stage: typeof body?.stage === 'string' ? body.stage : null,
      }
      : knowledgeMalformed
        ? { status: fetched.status, identityBlocked: denial, malformed: true, value: knowledgeSlot }
        : { status: fetched.status, identityBlocked: denial, knowledge: readout }
    if (knowledgeMalformed) throw new Error('state read carried a malformed knowledge slot')

    // Only the four state-independent rows belong to this EA batch. `entry` and `empty` need a
    // readable `readout.knowledge`; record them as pending with the actual blocker instead of
    // letting a green phase imply they were verified.
    const readoutReadable = readout !== undefined && readout.state === 'read'
    if (!readoutReadable) {
      const why = denial
        ? '需要 /.sage/state 可读；验收链无登录步骤。'
        : `需要 knowledge readout 为 read；当前为 ${readout === undefined ? 'absent' : readout.state}${readout?.reason ? `（${readout.reason}）` : ''}。`
      evidence.reads.knowledgePending = ['knowledge.entry', 'knowledge.empty']
      evidence.reads.knowledgeBlockers = {
        'knowledge.entry': why,
        'knowledge.empty': why,
      }
    }
    if (stateWorkspaces === null) {
      evidence.reads.knowledgeRows['knowledge.create.workspace'].blocker = denial
        ? 'workspace 选项需要 /.sage/state 可读；验收链无登录步骤，本次只观察到「暂无工作区」支路。'
        : 'workspace 选项需要 workspaces 可读；本次未观察到完整列表。'
    } else {
      assert.deepEqual(workspaceMenu.options, stateWorkspaces.map(title => `工作区选项 ${title}`))
      assert.deepEqual(filterMenu.options, ['全部工作区', ...stateWorkspaces])
      evidence.reads.knowledgeRows['knowledge.create.workspace'].workspacesObserved = stateWorkspaces
    }

    const pane = await evaluate(`(() => {
      const page = document.querySelector('section[aria-label="知识中心"]')
      if (!page) return null
      const rows = [...page.querySelectorAll('[data-knowledge-base-id]')].map(row => ({
        id: row.getAttribute('data-knowledge-base-id'),
        name: (row.querySelector('.knowledge-base-name') ?? row.querySelector('.market-card-head strong'))?.textContent ?? null,
        path: (row.querySelector('.knowledge-base-path') ?? row.querySelector('.extension-card > .page-note'))?.textContent ?? null,
      }))
      return {
        rows,
        hasList: page.querySelector('ul[aria-label="知识库列表"]') !== null,
        hasEmpty: page.textContent.includes('还没有知识库'),
        hasUnavailable: page.textContent.includes('知识库服务未接通'),
        statusText: page.querySelector('.empty-card p[role="status"]')?.textContent ?? null,
      }
    })()`)
    evidence.reads.knowledgePane = pane
    assert.notEqual(pane, null, 'knowledge centre section must render')

    if (readout === undefined) {
      // Known condition: the state read is denied. Record the pane's fallback wording; do not
      // assert it. Labelling an identity denial as store-unavailable is a separate product defect.
      assert.equal(pane.hasEmpty, false, 'an identity-blocked state must not be worded as an empty store')
      if (!denial) throw new Error('state read carried no knowledge slot without an identity denial')
    } else {
      assert.ok(readout.state === 'read' || readout.state === 'unavailable', 'readout.knowledge must be read or unavailable')
      if (readout.state === 'unavailable') {
        assert.equal(pane.hasUnavailable, true, 'store-unavailable must render the named reason')
        assert.equal(pane.hasEmpty, false, 'store-unavailable must not be worded as an empty store')
        assert.equal(pane.rows.length, 0)
        assert.equal(pane.hasList, false)
      } else if (readout.bases.length === 0) {
        assert.equal(pane.hasEmpty, true, 'an empty index must render 还没有知识库')
        assert.equal(pane.hasUnavailable, false, 'an empty index must not render 未接通')
        assert.equal(pane.rows.length, 0)
        assert.equal(pane.hasList, false)
      } else {
        assert.equal(pane.hasEmpty, false, 'a populated index must not render 还没有知识库')
        assert.equal(pane.hasUnavailable, false, 'a populated index must not render 未接通')
        assert.equal(pane.rows.length, readout.bases.length)
        assert.deepEqual(pane.rows.map(row => row.id), readout.bases.map(base => base.baseId))
        assert.deepEqual(pane.rows.map(row => row.name), readout.bases.map(base => base.name))
        assert.deepEqual(pane.rows.map(row => row.path), readout.bases.map(base => base.path))
      }
    }

    // B4-03 (ADR-0442 Q3-09): the Repo Wiki tab and its pane were deleted. The reading that used
    // to click it now proves the opposite — no tab, no config column, no directory column — so a
    // pane that quietly came back would fail this phase instead of passing it.
    evidence.reads.knowledgeRepoWiki = await evaluate(`(() => {
      const page = document.querySelector('section[aria-label="知识中心"]')
      return {
        tab: !!page.querySelector('button[role="tab"][aria-label="Repo Wiki"]'),
        config: !!page.querySelector('section.repo-wiki-config'),
        directory: !!page.querySelector('aside.repo-wiki-directory'),
      }
    })()`)
    assert.deepEqual(evidence.reads.knowledgeRepoWiki, { tab: false, config: false, directory: false })

    // Capture the three acceptance widths (the knowledge tab is the only view, already selected).
    evidence.reads.knowledgeGeometry = []
    for (const width of [1440, 660, 320]) {
      await viewport(width)
      const geometry = await evaluate(`({width:innerWidth,scroll:document.documentElement.scrollWidth,page:document.querySelector('section[aria-label="知识中心"]')?.getBoundingClientRect().width})`)
      evidence.reads.knowledgeGeometry.push(geometry)
      assert.ok(geometry.scroll <= geometry.width + 1, `knowledge horizontal reflow at ${width}`)
      await screenshot(`knowledge-${width}.png`, true)
    }
    const signedOutSendProbes = requests.filter(matchesSignedOutSendProbe)
    const expectedSignedOutProbes = evidence.reads.signedOutGate !== undefined ? 1 : 0
    assert.equal(
      signedOutSendProbes.length,
      expectedSignedOutProbes,
      expectedSignedOutProbes === 1
        ? 'signed-out knowledge boot must exercise exactly one signed-out /.sage/session/send refusal'
        : 'persisted local-byok knowledge boot (ADR-0732) skips S001 and must not issue signed-out /.sage/session/send probes',
    )
    const unexpectedKnowledgeWrites = requests.filter(request => !isAllowedPhaseWrite('knowledge', request))
    assert.equal(unexpectedKnowledgeWrites.length, 0, `knowledge phase must not issue unplanned non-GET requests: ${JSON.stringify(unexpectedKnowledgeWrites.map(describeWriteRequest))}`)
  }

  assert.deepEqual(exceptions, [])
  assert.deepEqual(consoleErrors, [])
  evidence.passed = true
} catch (error) {
  evidence.passed = false
  evidence.error = error.message
  process.exitCode = 1
} finally {
  await send('Emulation.clearDeviceMetricsOverride').catch(() => {})
  await send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {})
  writeFileSync(join(out, 'desktop-live-result.json'), JSON.stringify(evidence, null, 2) + '\n')
  socket.close()
}
console.log(JSON.stringify(evidence, null, 2))
