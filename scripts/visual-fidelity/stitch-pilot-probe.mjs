/**
 * T-09 五屏视觉对比试点 —— Electron 实机捕获探针。
 *
 * 启动真实 Sage 主进程（materials 后的临时 root），完成 onboarding，按目标页点击侧栏，
 * 用 CDP Emulation 固定视口（width × height，DPR=1）后 Page.captureScreenshot 落盘。
 *
 * 输入（env）：
 *   SAGE_ROOT              materialize 过的临时数据根
 *   SAGE_PILOT_OUT         输出目录
 *   SAGE_PILOT_TARGETS     JSON: [{ id, screenId, viewport: {width,height}, appPage }]
 *
 * 输出：<out>/candidate-<id>.png + <out>/probe-results.json；stdout 打印 STITCH_PILOT_PROBE_OK ...
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow } from 'electron'

const root = process.env.SAGE_ROOT
if (!root) throw new Error('SAGE_ROOT is required')
const outDir = process.env.SAGE_PILOT_OUT
if (!outDir) throw new Error('SAGE_PILOT_OUT is required')
const targets = JSON.parse(process.env.SAGE_PILOT_TARGETS ?? '[]')
if (!Array.isArray(targets) || targets.length === 0) throw new Error('SAGE_PILOT_TARGETS is empty')
process.env.SAGE_ROOT = root

const shellRoot = fileURLToPath(new URL('../../apps/sage-shell/', import.meta.url))
const { ensureSageDirectoriesSync, resolveSagePaths } = await import(
  pathToFileURL(join(shellRoot, 'lib', 'profile', 'paths.js')).href
)
const paths = resolveSagePaths({ home: homedir(), platform: process.platform, root })
ensureSageDirectoriesSync(paths)
app.setPath('userData', paths.electronUserDataDir)
app.setPath('sessionData', paths.sessionDataDir)
app.setPath('crashDumps', paths.crashDumpsDir)
app.setAppLogsPath(paths.logsDir)
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const ANCHORS = {
  '新任务': '写下今天要推进的事',
  '搜索': '执行搜索',
  '专家': '岗位专家',
  '知识中心': '知识库',
  '扩展': '扩展管理',
  '收件': '外部渠道里需要处理的消息',
  '成果': '已有候选成果、等待验收的事项',
  '自动化': '运行记录',
  '工作流': '工作流入口',
  '进行中': '你交办的事进展如何',
  '工作区': '接入工作区',
  '全部任务': '查看全部任务',
  '账号与设置': '外观与显示',
}

function waitForWindow(ms) {
  return new Promise((resolve) => {
    const start = Date.now()
    const tick = () => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed())
      if (w) return resolve(w)
      if (Date.now() - start > ms) return resolve(undefined)
      setTimeout(tick, 100)
    }
    tick()
  })
}

async function openPage(win, page) {
  const selector = page === '账号与设置' ? '[aria-label="账号与设置页"]' : `[aria-label="${page}"]`
  if (page === '账号与设置') {
    await win.webContents.executeJavaScript(`(() => {
      const entry = document.querySelector('[aria-label="账号菜单"], .account-root [aria-expanded], .account-root button')
      if (entry === null) return false
      entry.click()
      return true
    })()`).catch(() => false)
    const menuDeadline = Date.now() + 1500
    while (Date.now() < menuDeadline) {
      const present = await win.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}) !== null`).catch(() => false)
      if (present) break
      await sleep(40)
    }
  }
  const clicked = await win.webContents.executeJavaScript(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)})
    if (node === null || node === undefined) return false
    node.click()
    return true
  })()`).catch(() => false)
  if (!clicked) throw new Error(`page control not found: ${page}`)
}

async function waitAnchor(win, page) {
  const anchor = ANCHORS[page]
  if (!anchor) throw new Error(`no anchor for page: ${page}`)
  const deadline = Date.now() + 12_000
  while (Date.now() < deadline) {
    const found = await win.webContents.executeJavaScript(
      `((document.querySelector('main.product-surface') ?? document.querySelector('main') ?? document.body).innerText ?? '').includes(${JSON.stringify(anchor)})`,
    ).catch(() => false)
    if (found) return true
    await sleep(100)
  }
  return false
}

async function run() {
  await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'index.js')).href)
  await app.whenReady()
  const win = await waitForWindow(60_000)
  if (!win) throw new Error('window-missing')
  if (win.webContents.isLoading()) {
    await new Promise((resolve) => win.webContents.once('did-finish-load', resolve))
  }
  // 登录门：非试用构建停在 S001 登录页（不再提供免登录试用入口）；SAGE_TRIAL_MODE=1 时
  // 直接进入 S002 首次引导；已完成引导时直接挂载壳层。三种信号任一出现即继续。
  let seenLogin = false
  const readyDeadline = Date.now() + 20000
  while (Date.now() < readyDeadline) {
    const state = await win.webContents.executeJavaScript(`({
      login: document.querySelector('[aria-label="先试用，不登录"]') !== null,
      onboarding: document.querySelector('[data-sage-screen="S002"], .onboarding-page') !== null,
      shell: document.querySelector('[aria-label="新任务"]') !== null,
    })`).catch(() => null)
    if (state?.login === true) { seenLogin = true; break }
    if (state?.onboarding === true || state?.shell === true) break
    await sleep(100)
  }
  // 完成 onboarding 并写入与基线一致的个人资料名（与 all-pages-sweep 探针同一路径）
  await win.webContents.executeJavaScript(`Promise.all([
    fetch('/.sage/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: 'onboarding', patch: { completed: true } }) }).then((r) => r.json().catch(() => null)),
    fetch('/.sage/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: 'profile', patch: { displayName: '李明' } }) }).then((r) => r.json().catch(() => null)),
  ]).then(() => { window.dispatchEvent(new Event('focus')); return true })`).catch(() => null)
  if (seenLogin) {
    const clickedTrial = await win.webContents.executeJavaScript(`(() => {
      const node = document.querySelector('[aria-label="先试用，不登录"]') ?? [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('先试用，不登录'))
      if (!node) return false
      node.click()
      return true
    })()`).catch(() => false)
    process.stdout.write(`STITCH_PILOT_TRIAL_CLICK ${String(clickedTrial)}\n`)
    await sleep(700)
  }
  // 等壳层挂载
  const mountDeadline = Date.now() + 30_000
  let mounted = false
  while (Date.now() < mountDeadline) {
    mounted = await win.webContents.executeJavaScript(`document.querySelector('[aria-label="新任务"]') !== null`).catch(() => false)
    if (mounted) break
    await sleep(100)
  }
  if (!mounted) {
    const diag = await win.webContents.executeJavaScript(`({ title: document.title, url: location.href, text: (document.body ? document.body.innerText : '').slice(0, 400), labels: [...document.querySelectorAll('[aria-label]')].slice(0, 30).map((e) => e.getAttribute('aria-label')) })`).catch((e) => ({ error: String(e) }))
    throw new Error('shell-not-mounted: ' + JSON.stringify(diag))
  }
  await sleep(500)

  const dbg = win.webContents.debugger
  if (!dbg.isAttached()) dbg.attach('1.3')

  const results = []
  let currentPage = null
  for (const t of targets) {
    if (t.appPage !== currentPage) {
      await openPage(win, t.appPage)
      currentPage = t.appPage
    }
    const anchorFound = await waitAnchor(win, t.appPage)
    if (!anchorFound) throw new Error(`anchor not found after opening ${t.appPage} (${t.id})`)
    if (t.appPage === '搜索') {
      await win.webContents.executeJavaScript(`(() => {
        const ta = document.querySelector('textarea[aria-label="搜索查询"]')
        if (!ta) return false
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
        if (setter) setter.call(ta, '德国')
        else ta.value = '德国'
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      })()`).catch(() => false)
      await sleep(150)
      await win.webContents.executeJavaScript(`(() => {
        const btn = document.querySelector('button[aria-label="执行搜索"]')
        if (btn) btn.click()
        return !!btn
      })()`).catch(() => false)
      const searchDeadline = Date.now() + 5_000
      while (Date.now() < searchDeadline) {
        const hasHits = await win.webContents.executeJavaScript(
          `((document.querySelector('.search-page') ?? document.body).innerText ?? '').includes('相关任务')`,
        ).catch(() => false)
        if (hasHits) break
        await sleep(100)
      }
      await sleep(200)
    }
    if (t.appPage === '收件') {
      const inboxDeadline = Date.now() + 5_000
      while (Date.now() < inboxDeadline) {
        const ready = await win.webContents.executeJavaScript(
          `document.querySelector('.inbox-decision-pane') !== null`,
        ).catch(() => false)
        if (ready) break
        await sleep(100)
      }
      await win.webContents.executeJavaScript(`(() => {
        const tab = [...document.querySelectorAll('[role="tab"], button')].find((el) => (el.textContent ?? '').includes('需要我决定'))
        if (tab) tab.click()
        return !!tab
      })()`).catch(() => false)
      await sleep(250)
    }
    if (t.id.includes('settings-billing')) {
      const billingClicked = await win.webContents.executeJavaScript(`(() => {
        const navItem = document.querySelector('[aria-label="设置项 用量与账单"]') ?? document.querySelector('[aria-label="打开用量与账单"]')
        if (navItem === null || navItem === undefined) return false
        navItem.click()
        return true
      })()`).catch(() => false)
      if (!billingClicked) throw new Error(`settings billing nav control not found (${t.id})`)
      const billingDeadline = Date.now() + 12_000
      let billingReady = false
      while (Date.now() < billingDeadline) {
        billingReady = await win.webContents.executeJavaScript(
          `((document.querySelector('main.product-surface') ?? document.querySelector('main') ?? document.body).innerText ?? '').includes('用量与账单')`,
        ).catch(() => false)
        if (billingReady) break
        await sleep(100)
      }
      if (!billingReady) throw new Error(`billing anchor not found after opening settings billing (${t.id})`)
    }
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: t.viewport.width,
      height: t.viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await sleep(350)
    if (t.appPage === '搜索') {
      await win.webContents.executeJavaScript(`(() => {
        const scroller = document.querySelector('.search-dialog, .search-page')
        if (scroller && scroller.scrollHeight > scroller.clientHeight) {
          scroller.scrollTop = 520
        }
        return scroller ? { top: scroller.scrollTop, sh: scroller.scrollHeight, ch: scroller.clientHeight } : null
      })()`).catch(() => null)
      await sleep(150)
    }
    await win.webContents.executeJavaScript(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    ).catch(() => null)
    await sleep(120)
    const probe = await win.webContents.executeJavaScript(
      '({ innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio })',
    )
    const shot = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true })
    const png = Buffer.from(shot.data, 'base64')
    const file = `candidate-${t.id}.png`
    writeFileSync(join(outDir, file), png)
    results.push({ id: t.id, screenId: t.screenId, appPage: t.appPage, file, pngBytes: png.length, ...probe })
    await dbg.sendCommand('Emulation.clearDeviceMetricsOverride').catch(() => null)
    await sleep(150)
  }

  writeFileSync(join(outDir, 'probe-results.json'), JSON.stringify(results, null, 2))
  process.stdout.write(`STITCH_PILOT_PROBE_OK ${JSON.stringify(results)}\n`)
  app.exit(0)
}

void run().catch((error) => {
  process.stderr.write(`STITCH_PILOT_PROBE_ERR ${String(error?.stack ?? error)}\n`)
  app.exit(1)
})
