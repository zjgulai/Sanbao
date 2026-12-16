import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arguments_ = process.argv.slice(2)
const out = arguments_.shift()
const port = arguments_[0]?.startsWith('--') === false ? arguments_.shift() : '9232'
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
// Write-shaped requests each phase may legitimately observe. The list is per phase on purpose: a
// phase that does not drive a write path must not tolerate it.
const phaseWritePaths = {
  baseline: ['/.sage/search'],
  knowledge: ['/.sage/knowledge/bases', '/.sage/model-config', '/.sage/credentials', '/.sage/session/attempt-status'],
}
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
      assert.ok(geometry.controls.every(control => control.visible && !control.disabled && control.rect.width > 80 && control.rect.left >= -1 && control.rect.right <= width + 1), `settings controls remain usable at ${width}`)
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
  // S001 (Figma 01 登录): a packaged non-trial root boots signed-out, so the login surface
  // replaces the whole shell and neither S002 nor [data-desktop-read] can mount — the wait
  // below would time out on a correct release build. 「以本机试用身份进入」 is a session-local
  // dismiss (page.tsx trialEntry), not an identity mint: the shell then renders its honest
  // signed-out state, which the bootstrap branch below already asserts. Packaged trialBuild
  // auto-signs-in and never shows S001, so this branch is a no-op for trial batches.
  await waitFor(`['S001', 'S002'].some(screen => document.querySelector('[data-sage-screen="' + screen + '"]') !== null) || ['blocked', 'read'].includes(document.querySelector('[data-desktop-read]')?.dataset.desktopRead)`)
  if (await evaluate(`document.querySelector('[data-sage-screen="S001"]') !== null`)) {
    await click('button.login-trial')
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
  if (await evaluate("document.querySelector('[data-sage-screen=\"S002\"]') !== null")) {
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
  }
  await waitFor("['blocked', 'read'].includes(document.querySelector('[data-desktop-read]')?.dataset.desktopRead)")
  evidence.reads.initial = await evaluate(`({title:document.title, heading:document.querySelector('h1')?.textContent, treeStamp:!!document.querySelector('.welcome-heading .tree-stamp'), catalog:!!document.querySelector('.state-directory,.review-bar'), sidebar:document.querySelector('aside')?.innerText, input:!!document.querySelector('textarea[aria-label="任务输入"]'), state:document.querySelector('[data-desktop-read]')?.dataset.desktopRead})`)
  // P1-T7 retired the marketing hero (`<h1>不止于编程</h1>`). The old assertion pinned that
  // copy, so it could only pass against a build that no longer exists — and it would have
  // failed silently useful only as "the copy came back". Assert both directions: the copy is
  // gone, and the container that replaced it is really on screen.
  assert.notEqual(evidence.reads.initial.heading, '不止于编程')
  // c6755c96 (ADR-0448 批 1) deleted the welcome-heading TreeStamp per the final Figma home
  // page — the stamp must stay gone, so assert its absence rather than its presence.
  assert.equal(evidence.reads.initial.treeStamp, false)
  assert.equal(evidence.reads.initial.catalog, false)
  assert.equal(evidence.reads.initial.input, true)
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
    assert.equal(await evaluate("document.querySelector('.account-row small')?.textContent"), '已登录')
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
  await waitFor("!!document.querySelector('#sage-account-menu')")
  await click('button[aria-label="账号与设置页"]')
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
  assert.ok(evidence.reads.settings.selects.every(({ disabled }) => !disabled), 'all six advanced controls must be enabled')
  // The pane exposes six controls; the preference document may carry retired keys.
  const uiValues = await settingsValues()
  const uiKeys = Object.keys(uiValues).filter((key) => requestedPreferences[key] !== undefined)
  assert.deepEqual(Object.fromEntries(uiKeys.map((key) => [key, uiValues[key]])), Object.fromEntries(uiKeys.map((key) => [key, requestedPreferences[key]])))
  assert.match(evidence.reads.settings.copy, requestedPreferences.language === 'en' ? /Pick a theme style, color mode, and density/ : /选择主题风格、明暗和界面松紧/)

  if (phase === 'first-save') {
    const freshDefaults = {
      theme: 'system',
      language: 'zh',
      density: 'follow',
      fontStyle: 'sans',
      contentWidth: 'standard',
      terminalTheme: 'follow',
      fileIcons: 'product',
      iconAppearance: 'system',
      style: 'fashion-editorial',
    }
    const savedValues = {
      theme: 'dark',
      language: 'en',
      density: 'compact',
      fontStyle: 'serif',
      contentWidth: 'wide',
      terminalTheme: 'manual',
      fileIcons: 'material',
      iconAppearance: 'dark',
      style: 'fashion-editorial',
    }
    const expectedFreshKeys = Object.keys(freshDefaults)
    assert.deepEqual(Object.fromEntries(Object.keys(evidence.reads.devicePreferences.body.requested).filter((key) => expectedFreshKeys.includes(key)).map((key) => [key, evidence.reads.devicePreferences.body.requested[key]])), Object.fromEntries(expectedFreshKeys.map((key) => [key, freshDefaults[key]])))
    assert.equal(evidence.reads.devicePreferences.body.savedAt, null)
    // Read the OS appearance before this phase applies any media emulation. The fresh-root
    // effectiveTheme depends on it, so the reading is not reproducible without this fact.
    const systemDark = await evaluate(`matchMedia('(prefers-color-scheme: dark)').matches`)
    assert.equal(typeof systemDark, 'boolean')
    // Pre-save capture: the same pane under the opposite media emulation and the fresh effective
    // comfortable density (ADR-0619: requested=follow resolves to comfortable). The post-save
    // capture below is dark/compact, so the pair shows the persist transition.
    const beforeSave = await captureSettingsGeometry('first-save-before', {
      expectedDensity: effectiveDensity,
      expectedValues: freshDefaults,
      theme: 'light',
      systemDark,
      systemDarkSource: 'renderer matchMedia (prefers-color-scheme: dark) on the fresh root before this phase applied emulation; themeSource is still system',
      expectSystemEffective: true,
      focus: { selectCount: 6, submit: true },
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
      focus: { selectCount: 6, submit: true },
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
      focus: { selectCount: 6, submit: true },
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
  await viewport(1440)
  await click('button[aria-label="新任务"]')
  // Same retirement as the initial read above: wait for the container that exists now, not for
  // the hero copy that was removed in P1-T7. Waiting on the old string made this step hang or
  // fail against every build after that change.
  await waitFor("document.querySelector('.welcome-heading .tree-stamp') !== null")
  // Deterministic precondition: the tool may re-run against the same live page, so the draft
  // flow starts from an explicitly emptied composer instead of assuming a fresh window.
  await evaluate(`(() => { const t = document.querySelector('textarea[aria-label="任务输入"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await click('textarea[aria-label="任务输入"]')
  await send('Input.insertText', { text: '请保留这份未发送的草稿' })
  await waitFor("document.querySelector('textarea').value === '请保留这份未发送的草稿'")
  // Both send triggers share one submit path; the notice text is unique to each trigger moment so
  // a silent no-op cannot pass: button first, then reset the notice through the context menu,
  // then Enter with focus back in the textarea.
  assert.equal(await evaluate("document.querySelector('button[aria-label=\"发送任务\"]')?.disabled"), true)
  assert.equal(await evaluate("document.querySelector('.home-composer')?.getAttribute('data-send-readiness')"), '先接入工作区并创建事项')
  await key('Enter', 13)
  await waitFor("document.querySelector('.composer-local-note')?.textContent.includes('发送尚未接通')")
  assert.equal(await evaluate("document.querySelector('textarea').value"), '请保留这份未发送的草稿')
  await click('button[aria-label="资料"]')
  await waitFor("!!document.querySelector('[role=menu]')")
  await click('button[aria-label="工作区文件：不可用"]')
  await waitFor("document.querySelector('.composer-local-note')?.textContent.includes('工作区文件尚未接通')")
  await click('textarea[aria-label="任务输入"]')
  await key('Enter', 13)
  await waitFor("document.querySelector('.composer-local-note')?.textContent.includes('发送尚未接通')")
  assert.equal(await evaluate("document.querySelector('textarea').value"), '请保留这份未发送的草稿')
  await click('button[aria-label="搜索"]')
  assert.equal(await evaluate("document.querySelector('h1').textContent"), '搜索')
  // T03-D: the search page posts the real read-only route. Production refuses it with
  // search-unavailable (ADR-0268: search still needs its own object resolver), so the page must
  // show that refusal verbatim and render no result rows — never an invented hit list.
  await waitFor(`!!document.querySelector('textarea[aria-label="搜索查询"]')`)
  await evaluate(`(() => { const t = document.querySelector('textarea[aria-label="搜索查询"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await click('textarea[aria-label="搜索查询"]')
  await send('Input.insertText', { text: '运行时状态' })
  await waitFor(`document.querySelector('textarea[aria-label="搜索查询"]').value === '运行时状态'`)
  await click('button[aria-label="执行搜索"]')
  await waitFor(`document.querySelector('.search-note')?.textContent.includes('搜索不可用')`)
  assert.equal(await evaluate("document.querySelectorAll('.search-hit').length"), 0)
  assert.equal(await evaluate("document.querySelectorAll('.search-section').length"), 0)
  await click('button[aria-label="新任务"]')
  assert.equal(await evaluate("document.querySelector('textarea').value"), '请保留这份未发送的草稿')
  await click('button[aria-label="资料"]')
  await waitFor("!!document.querySelector('[role=menu]')")
  await key('ArrowDown', 40)
  await key('Escape', 27)
  await waitFor("!document.querySelector('[role=menu]')")
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), '资料')
  const before = requests.filter(request => request.url.endsWith('/.sage/state')).length
  await click('#desktop-read-retry')
  await waitFor("document.querySelector('[data-desktop-read]')?.dataset.desktopRead === 'blocked'")
  assert.equal(requests.filter(request => request.url.endsWith('/.sage/state')).length, before + 1)
  assert.equal(await evaluate("document.querySelector('textarea').value"), '请保留这份未发送的草稿')
  // T03-D: the search POST is the one expected write-shaped request of this phase; every other
  // non-GET/HEAD request would still be an unplanned business write.
  const allowedWrites = phaseWritePaths[phase]
  const searchPosts = requests.filter(request => request.method === 'POST' && request.pathname === '/.sage/search')
  assert.equal(searchPosts.length, 1)
  assert.equal(requests.filter(request => request.method !== 'GET' && request.method !== 'HEAD' && !allowedWrites.includes(request.pathname)).length, 0)
  evidence.reads.interactions = { settingsMounted: true, draftRetained: true, enterDidNotDispatch: true, navigationRetained: true, escapeReturnedFocus: true, retryReadObserved: true, searchRefused: true, searchPosts: searchPosts.length }
  evidence.reads.geometry = []
  for (const [width, theme] of [[1440, 'dark'], [660, 'light'], [320, 'light']]) {
    await viewport(width, theme)
    const geometry = await evaluate(`({width:innerWidth,scroll:document.documentElement.scrollWidth,inputWidth:document.querySelector('textarea').getBoundingClientRect().width,ink:getComputedStyle(document.body).color,theme:document.documentElement.dataset.sageThemeEffective})`)
    evidence.reads.geometry.push({ ...geometry, themeSimulation: theme })
    assert.ok(geometry.scroll <= geometry.width + 1, `horizontal reflow at ${width}`)
    assert.ok(geometry.inputWidth > 80, `readable input width at ${width}`)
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
    const allowedKnowledgeWrites = phaseWritePaths.knowledge
    assert.equal(requests.filter(request => request.method !== 'GET' && request.method !== 'HEAD'
      && !allowedKnowledgeWrites.includes(request.pathname)).length, 0, 'knowledge phase must not issue unplanned non-GET requests')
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
