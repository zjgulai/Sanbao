import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, protocol } from 'electron'
import { exitProbe } from './probe-exit.mjs'
import { FramePolicy } from '../../lib/main/shell/frame-policy.js'
import { createSageWindow, loadTrustedUrl } from '../../lib/main/shell/window.js'
import { serveDesktopDocument } from '../../lib/main/shell/desktop-document.js'
import { SAGE_APP_ORIGIN } from '../../lib/product/contracts.js'

const root = process.env.SAGE_EXPERTS_PROBE_ROOT
if (!root) throw new Error('SAGE_EXPERTS_PROBE_ROOT is required')
for (const name of ['user-data', 'session-data', 'crash-dumps', 'logs']) mkdirSync(join(root, name), { recursive: true })
app.setPath('userData', join(root, 'user-data'))
app.setPath('sessionData', join(root, 'session-data'))
app.setPath('crashDumps', join(root, 'crash-dumps'))
app.setAppLogsPath(join(root, 'logs'))
protocol.registerSchemesAsPrivileged([{ scheme: 'dsh-app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true, codeCache: true } }])
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

const evidence = { processType: process.type, avatars: 0, categories: {}, keyboard: false, search: false, navigation: false, geometry: [], postRequests: [], assetFailures: [], failures: [], fatal: null }
const policy = new FramePolicy()
let window
let finished = false
const timeout = setTimeout(() => finish(new Error('Expert window probe exceeded 55 seconds')), 55_000)

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function evaluate(source) { return window.webContents.executeJavaScript(source) }
async function waitFor(source, label) {
  const end = Date.now() + 6000
  while (Date.now() < end) {
    if (await evaluate(source)) return
    await delay(40)
  }
  throw new Error(`Timed out: ${label}`)
}
async function command(method, params = {}) { return window.webContents.debugger.sendCommand(method, params) }
async function click(selector) {
  const point = await evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) throw new Error('Missing target: ' + ${JSON.stringify(selector)});
    node.scrollIntoView({block:'center'});
    const r = node.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  })()`)
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  await delay(40)
}
async function key(name, modifiers = 0) {
  const definitions = { Tab: 9, Enter: 13 }
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: definitions[name], modifiers, ...(name === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) })
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: definitions[name], modifiers })
  await delay(40)
}
async function screenshot(name) {
  const out = process.env.SAGE_EXPERTS_PROBE_EVIDENCE
  if (!out) return
  mkdirSync(out, { recursive: true })
  const { data } = await command('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(out, name), Buffer.from(data, 'base64'))
}

async function run() {
  await app.whenReady()
  protocol.handle('dsh-app', request => {
    if (request.method !== 'GET' && request.method !== 'HEAD') evidence.postRequests.push({ path: new URL(request.url).pathname, method: request.method })
    const document = serveDesktopDocument(request)
    if (document !== null) {
      if (new URL(request.url).pathname.startsWith('/assets/') && document.status !== 200) evidence.assetFailures.push(new URL(request.url).pathname)
      return document
    }
    // No Host, login, model or business data is connected by this display-only probe.
    return Response.json({ code: 'projection-read-unavailable', stage: 'initial-context', retryable: true, correlation: 'ep1-display-probe' })
  })
  window = createSageWindow(policy)
  window.setMinimumSize(320, 400)
  window.setContentSize(1280, 900)
  await loadTrustedUrl(window, policy, `${SAGE_APP_ORIGIN}/index.html`)
  window.show()
  window.webContents.debugger.attach('1.3')
  await command('Page.enable')
  await command('Accessibility.enable')
  await evaluate(`globalThis.__expertCspViolations = []; document.addEventListener('securitypolicyviolation', event => __expertCspViolations.push(event.violatedDirective))`)
  await waitFor('document.querySelector(\'[data-sage-desktop-mounted="true"]\') !== null', 'desktop mount')
  const brandFonts = await evaluate(`Promise.all([
    document.fonts.load('600 28px "Noto Sans SC"', '跨境卖家的经营助手'),
    document.fonts.load('600 28px Manrope', 'Sage AI'),
  ]).then(groups => groups.map(faces => faces.map(face => ({ family: face.family, status: face.status }))))`)
  assert.ok(brandFonts.every(faces => faces.length > 0 && faces.every(face => face.status === 'loaded')))
  evidence.brandFonts = brandFonts
  await screenshot('brand-home.png')
  await click('button[aria-label="专家"]')
  await waitFor('document.querySelectorAll(".expert-card").length === 53', 'expert catalogue')
  await evaluate('Promise.all([...document.querySelectorAll(".expert-avatar")].map(img => img.decode()))')
  await waitFor('[...document.querySelectorAll(".expert-avatar")].every(img => img.complete && img.naturalWidth === 256 && img.naturalHeight === 256)', 'all avatar decodes')
  const avatars = await evaluate('[...document.querySelectorAll(".expert-avatar")].map(img => ({src:img.currentSrc,width:img.naturalWidth,height:img.naturalHeight}))')
  assert.equal(avatars.length, 53)
  assert.ok(avatars.every(img => img.width === 256 && img.height === 256 && img.src.startsWith(`${SAGE_APP_ORIGIN}/assets/experts/`)))
  evidence.avatars = avatars.length

  const avatarAssets = await evaluate(`(async () => {
    const ids = [...document.querySelectorAll('.expert-card[data-expert-id]')].map(card => card.dataset.expertId.toLowerCase());
    const packs = ['photo', 'iso', 'collage', 'flat', 'line'];
    const urls = [];
    for (const pack of packs) for (const id of ids) urls.push('/assets/experts/themed/' + pack + '/' + id + '.webp');
    for (const id of ids) urls.push('/assets/experts/avatars/' + id + '/light/list-64.webp');
    const results = await Promise.all(urls.map(async url => {
      try {
        const response = await fetch(url);
        if (!response.ok) return { url, ok: false, status: response.status };
        const bitmap = await createImageBitmap(await response.blob());
        const dims = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        return { url, ok: dims.width === 256 && dims.height === 256, ...dims };
      } catch (error) {
        return { url, ok: false, error: String(error) };
      }
    }));
    return { total: results.length, decoded: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok) };
  })()`)
  assert.equal(avatarAssets.total, 318)
  assert.equal(avatarAssets.decoded, 318, JSON.stringify(avatarAssets.failed.slice(0, 5)))
  evidence.avatarAssets = avatarAssets

  const filter = index => `.experts-filters button:nth-child(${index})`
  await click(filter(2))
  await waitFor('document.querySelectorAll(".expert-card").length === 3', 'management filter')
  evidence.categories.management = 3
  await click(filter(3))
  await waitFor('document.querySelectorAll(".expert-card").length === 50', 'job filter')
  evidence.categories.jobs = 50
  await click(filter(1))
  await waitFor('document.querySelectorAll(".expert-card").length === 53', 'all filter')
  evidence.categories.all = 53

  await click(filter(1))
  await key('Tab')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '管理身份 3')
  await key('Tab')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '岗位专家 50')
  // G7/A05: tabs keep the kind order and 「协作团队」 follows 「我创建的」 before the tool row.
  await key('Tab')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '我创建的 0')
  await key('Tab')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '专家团队')
  // ADR-0727 D1: showZone0={false} (-2 stops) while SegmentedControl (+1 roving stop) and
  // .experts-domain-dots (全部 + 6 domain dots, +7 stops) sit above .experts-filters (+6 net -> 15).
  for (let index = 0; index < 15; index += 1) await key('Tab', 8)
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '搜索专家')
  const focusRing = await evaluate('getComputedStyle(document.activeElement).boxShadow')
  assert.ok(focusRing && focusRing !== 'none' && focusRing.includes('2px'), `expected box-shadow focus ring, got: ${focusRing}`)
  await command('Input.insertText', { text: '衡远' })
  await waitFor('document.querySelectorAll(".expert-card").length === 1', 'Chinese search')
  assert.equal(await evaluate('document.querySelector(".expert-card").dataset.expertId'), 'AGT-001')
  await command('Input.insertText', { text: '-missing' })
  await waitFor('document.querySelectorAll(".expert-card").length === 0', 'search miss')
  // ADR-0727 D1: showZone0={false} (-2 stops) + SegmentedControl (+1) + 7 domain dots (+7) -> 17.
  for (let index = 0; index < 17; index += 1) await key('Tab')
  // E2: the 经营域 filter sits before the assistant action and empty-state action in tab order.
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '按经营域筛选')
  await key('Tab')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '去问 Sage 助手')
  await key('Tab')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '清空搜索')
  await key('Enter')
  await waitFor('document.querySelectorAll(".expert-card").length === 53', 'clear search')
  evidence.keyboard = true
  evidence.search = true

  const ax = await command('Accessibility.getFullAXTree')
  assert.ok(ax.nodes.some(node => node.ignored !== true && node.name?.value === '搜索专家'))
  assert.ok(ax.nodes.some(node => node.ignored !== true && node.name?.value === '新建专家'))
  assert.equal(await evaluate('[...document.querySelectorAll(".expert-card .expert-actions button")].length === 53'), true)

  const compact = await evaluate(`(() => {
    const card = document.querySelector('.expert-card');
    const avatar = card.querySelector('.sg-avatar').getBoundingClientRect();
    return { avatar: { width: avatar.width, height: avatar.height }, minHeight: getComputedStyle(card).minHeight, traits: card.querySelector('.sg-traits') !== null };
  })()`)
  assert.deepEqual(compact.avatar, { width: 28, height: 28 })
  assert.equal(compact.minHeight, '0px')
  assert.equal(compact.traits, true)
  evidence.compact = compact

  for (const theme of ['light', 'dark']) {
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
    for (const width of [1280, 320]) {
      // Keep the product root unknown. Media emulation verifies its honest CSS fallback.
      window.setContentSize(width === 320 ? 640 : 1280, 900)
      window.webContents.setZoomFactor(width === 320 ? 2 : 1)
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
      await click('input[aria-label="搜索专家"]')
      const geometry = await evaluate(`(() => {
        const page = document.querySelector('.experts-page');
        const search = document.querySelector('input[aria-label="搜索专家"]');
        const rect = node => { const r=node.getBoundingClientRect(); return {left:r.left,right:r.right,width:r.width}; };
        return {width:innerWidth,rootScroll:document.documentElement.scrollWidth,page:rect(page),search:rect(search),cards:[...document.querySelectorAll('.expert-card')].map(rect),background:getComputedStyle(document.querySelector('.expert-card')).backgroundColor};
      })()`)
      assert.ok(Math.abs(geometry.width - width) <= 1, `viewport ${width}`)
      assert.ok(geometry.rootScroll <= geometry.width + 1, `root overflow at ${theme}/${width}: ${geometry.rootScroll}`)
      for (const [name, rect] of [['page', geometry.page], ['search', geometry.search], ...geometry.cards.map((item, index) => [`card-${index}`, item])]) {
        assert.ok(rect.width > 0 && rect.left >= -1 && rect.right <= geometry.width + 1, `expert reflow at ${theme}/${width} ${name}: ${JSON.stringify(rect)}`)
      }
      evidence.geometry.push({ theme, ...geometry })
      await screenshot(`experts-${theme}-${width}.png`)
    }
  }
  assert.notEqual(evidence.geometry[0].background, evidence.geometry[2].background)
  window.webContents.setZoomFactor(1)
  window.setContentSize(1280, 900)
  await evaluate('document.querySelector(".expert-card .sg-avatar").focus()')
  await key('Enter')
  await waitFor('document.querySelector(".sg-profile-hero") !== null', 'expert profile')
  // ADR-0727 D1 replaces .sg-avatar--128 with 44x44 .expert-mineral-seal in the profile hero.
  assert.equal(await evaluate('document.querySelector(".sg-profile-hero .expert-mineral-seal").getBoundingClientRect().width'), 44)
  assert.equal(await evaluate('document.querySelector(".sg-profile-hero .sg-traits") !== null'), true)
  await click('button[aria-label="返回专家目录"]')
  await waitFor('document.querySelectorAll(".expert-card").length === 53', 'profile return')
  evidence.profile = { avatarWidth: 44, traitsPreserved: true, keyboardEntry: true }

  evidence.compactMatrix = []
  const measureCompact = async (width, contentWidth, zoom = 1) => {
    window.webContents.setZoomFactor(zoom)
    window.setContentSize(width, 900)
    await evaluate(`document.querySelector('.sage-desktop').setAttribute('data-content-width', ${JSON.stringify(contentWidth)}); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
    const row = await evaluate(`(() => {
      const grid = document.querySelector('.experts-grid');
      const cards = [...document.querySelectorAll('.expert-card')];
      const rect = node => { const r = node.getBoundingClientRect(); return { left:r.left, right:r.right, width:r.width, height:r.height }; };
      const boxes = cards.map(rect);
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      // ADR-0727 D1 (styles-wave-d7-experts.ts:64-65) switches .experts-grid to 3 columns at >= 1024px.
      const expectedColumns = innerWidth >= 1024 ? 3 : innerWidth >= 768 ? 2 : 1;
      return { viewport:innerWidth, contentWidth:document.querySelector('.sage-desktop').dataset.contentWidth,
        style:document.documentElement.dataset.sageStyle, theme:document.documentElement.dataset.sageThemeEffective,
        density:document.documentElement.dataset.sageDensity, columns, expectedColumns, count:cards.length,
        first:boxes[0], maxHeight:Math.max(...boxes.map(b => b.height)),
        overflow:document.documentElement.scrollWidth > innerWidth + 1 || boxes.some(b => b.left < -1 || b.right > innerWidth + 1),
        clippedTitles:cards.filter(c => { const h=c.querySelector('.expert-role-heading'); return h.scrollHeight > h.clientHeight + 1 || h.scrollWidth > h.clientWidth + 1; }).length,
        avatars:cards.every(c => c.querySelector('.sg-avatar').getBoundingClientRect().width === 28),
        // ADR-0727 D1 (styles-wave-d7-experts.ts:27) standardizes compact .expert-actions buttons to 28px height.
        actions:cards.every(c => c.querySelector('.expert-actions button').getBoundingClientRect().height >= 28),
        traits:cards.every(c => c.querySelectorAll('.sg-trait').length > 0),
        statusVisible:cards.every(c => { const tag=c.querySelector('.expert-runtime-tag'); const t=tag.getBoundingClientRect(); const b=c.getBoundingClientRect(); return tag.scrollWidth <= tag.clientWidth + 1 && tag.scrollHeight <= tag.clientHeight + 1 && t.left >= b.left && t.right <= b.right && t.top >= b.top && t.bottom <= b.bottom; }),
        twoLineMissions:cards.every(c => c.querySelector('.expert-mission').getBoundingClientRect().height <= 41)
      };
    })()`)
    assert.equal(row.count, 53)
    assert.equal(row.columns, row.expectedColumns, JSON.stringify(row))
    assert.equal(row.overflow, false, JSON.stringify(row))
    assert.equal(row.clippedTitles, 0, JSON.stringify(row))
    assert.equal(row.avatars && row.actions && row.traits && row.statusVisible && row.twoLineMissions, true, JSON.stringify(row))
    evidence.compactMatrix.push({ windowWidth: width, zoom, ...row })
    return row
  }
  for (const width of [700, 701, 800, 1279, 1280, 1440, 1920]) {
    for (const contentWidth of ['standard', 'wide']) await measureCompact(width, contentWidth)
  }
  assert.equal(evidence.compactMatrix.at(-1).columns, 3)
  for (const style of ['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus']) {
    for (const theme of ['light', 'dark']) {
      for (const density of ['comfortable', 'compact']) {
        await evaluate(`document.documentElement.setAttribute('data-sage-style', ${JSON.stringify(style)}); document.documentElement.setAttribute('data-sage-theme-effective', ${JSON.stringify(theme)}); document.documentElement.setAttribute('data-sage-density', ${JSON.stringify(density)})`)
        await measureCompact(1440, 'wide')
      }
    }
  }
  await measureCompact(1280, 'standard', 2)
  await screenshot('experts-compact-200-percent.png')
  await evaluate(`document.documentElement.setAttribute('data-sage-style', 'sage'); document.documentElement.setAttribute('data-sage-theme-effective', 'light'); document.documentElement.setAttribute('data-sage-density', 'comfortable')`)
  await measureCompact(1920, 'wide')
  await screenshot('experts-compact-wide-three-columns.png')
  // Synthetic text stresses wrapping without editing the expert registry or user data.
  await evaluate(`document.querySelector('.expert-role-heading').textContent = '跨境多语言供应与组织运营 GovernanceWithoutWordBreaksAndLongRoleName'; document.querySelector('.expert-card .expert-runtime-tag').textContent = '运行状态说明很长但必须完整可读'`)
  await measureCompact(1920, 'wide')
  await evaluate('document.querySelector(".expert-card").scrollIntoView({ block: "center" })')
  await screenshot('experts-compact-long-content-three-columns.png')
  await measureCompact(1280, 'standard', 2)
  await evaluate('document.querySelector(".expert-card .sg-avatar").focus(); document.querySelector(".expert-card").scrollIntoView({ block: "center" })')
  assert.ok(await evaluate('document.activeElement.getBoundingClientRect().width === 28'))
  await screenshot('experts-compact-long-content.png')
  await click('button[aria-label="新任务"]')
  await waitFor('document.querySelector(".experts-page") === null', 'back to home')
  await click('button[aria-label="专家"]')
  await waitFor('document.querySelectorAll(".expert-card").length === 53', 'return to catalogue')
  evidence.navigation = true
  assert.deepEqual(await evaluate('globalThis.__expertCspViolations'), [])
  assert.deepEqual(evidence.postRequests, [])
  assert.deepEqual(evidence.assetFailures, [])
  assert.equal(policy.isTrustedGeneration(), true)
}

function finish(error) {
  if (finished) return
  finished = true
  clearTimeout(timeout)
  evidence.policy = policy.snapshot()
  if (error) evidence.fatal = `${error.name}: ${error.message}`
  const out = process.env.SAGE_EXPERTS_PROBE_EVIDENCE
  // 退出链经 probe-exit：写结果可能 EPIPE（父进程已死），但销毁窗口与退出必须发生。
  // 原来 writeFileSync 直接放在这里，管道一断就把后面的 destroy/exit 全跳过，
  // 进程留在 run loop 成为孤儿（2026-10-20 窗口探针泄漏票：watchdog 55s 后仍存活 >10 分钟）。
  const exited = exitProbe({
    writeFiles: () => {
      if (!out) return
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'experts-window-result.json'), JSON.stringify(evidence, null, 2) + '\n')
    },
    writeStdout: () => { writeFileSync(1, `SAGE_EXPERTS_WINDOW_RESULT ${JSON.stringify(evidence)}\n`) },
    destroy: () => { if (window && !window.isDestroyed()) window.destroy() },
    exit: (code) => { app.exit(code) },
    code: error ? 1 : 0,
  })
  for (const failure of exited.failures) (evidence.cleanupFailures ??= []).push(failure)
}
run().then(() => finish(), finish)
