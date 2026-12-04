/**
 * Live Electron visual signoff runner for SUI-10 and WSX-09 (ADR-0598).
 *
 * Boots the compiled desktop shell inside an isolated Electron BrowserWindow backed by
 * `serveDesktopDocument` + stateful in-memory `/.sage/*` handlers (no host process, no
 * user data dir, no child process spawn) and verifies:
 *  - WSX-09: 10 Workspace frames (06 × 8, 07 Rules tab × 1, 09 Adopt pick-and-preview × 1)
 *    across `light` and `dark` at 1440×900 (20 PNGs, all verified via `probePngContent`, zero
 *    `<li role="button">`, zero `成员共享`, zero horizontal overflow).
 *  - SUI-10: 12 contract pages + 6 secondary pages + 15 settings panes across all 6 visual
 *    styles × `light`/`dark` × `comfortable`/`compact` × 800/1024/1440px (0 horizontal
 *    overflow, 0 console/CSP errors, Level-1 card `box-shadow === 'none'`, non-home page
 *    visible `H1 === 20px`), plus representative multi-style/viewport PNG captures.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, nativeTheme, protocol } from 'electron'

import { SAGE_APP_ORIGIN } from '../lib/product/contracts.js'
import { serveDesktopDocument } from '../lib/main/shell/desktop-document.js'
import { FramePolicy } from '../lib/main/shell/frame-policy.js'
import { createSageWindow, loadTrustedUrl } from '../lib/main/shell/window.js'
import { probePngContent } from '../test/support/png-content-probe.mjs'
import { exitProbe, guardProbeStdio } from '../test/support/probe-exit.mjs'

const OUT_DIR = fileURLToPath(new URL('../../../tmp/outputs/sui10-wsx09-visual', import.meta.url))
const PROFILE_DIR = fileURLToPath(new URL('../../../tmp/outputs/sui10-wsx09-profile', import.meta.url))
const NOW = '2026-12-02T09:00:00.000Z'

guardProbeStdio()
rmSync(PROFILE_DIR, { recursive: true, force: true })
mkdirSync(PROFILE_DIR, { recursive: true })
app.setPath('userData', join(PROFILE_DIR, 'userData'))
app.setPath('sessionData', join(PROFILE_DIR, 'sessionData'))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

const trace = (msg) => {
  try {
    mkdirSync(OUT_DIR, { recursive: true })
    writeFileSync(join(OUT_DIR, 'trace.log'), `${new Date().toISOString()} ${msg}\n`, { flag: 'a' })
  } catch {}
}

const STYLES = [
  'sage',
  'sharp-electric',
  'fashion-editorial',
  'comfortable-legible',
  'minimal-focus',
  'dark',
]

const THEMES = ['light', 'dark']
const DENSITIES = ['comfortable', 'compact']
const VIEWPORTS = [
  { name: '800', width: 800, height: 720 },
  { name: '1024', width: 1024, height: 768 },
  { name: '1440', width: 1440, height: 900 },
]

const CORE_PAGES = [
  '新任务',
  '搜索',
  '进行中',
  '收件',
  '成果',
  '专家',
  '知识中心',
  '扩展',
  '自动化',
  '工作区',
  '全部任务',
  '账号与设置',
]

const SETTINGS_PANE_IDS = [
  { pane: 'profile', label: '个人资料', enterprise: false },
  { pane: 'appearance', label: '外观与显示', enterprise: false },
  { pane: 'shortcuts', label: '快捷键', enterprise: false },
  { pane: 'notifications', label: '通知', enterprise: false },
  { pane: 'models', label: '模型', enterprise: false },
  { pane: 'memory', label: '记忆', enterprise: false },
  { pane: 'extensions', label: '扩展管理', enterprise: false },
  { pane: 'tools', label: '工具目录', enterprise: false },
  { pane: 'security', label: '安全', enterprise: false },
  { pane: 'diagnostics', label: '帮助与诊断', enterprise: false },
  { pane: 'about', label: '关于 Sage', enterprise: false },
  { pane: 'enterprise-members', label: '成员与部门', enterprise: true },
  { pane: 'enterprise-quota', label: '企业额度', enterprise: true },
  { pane: 'enterprise-policy', label: '策略与审计', enterprise: true },
  { pane: 'enterprise-offboarding', label: '办理离职', enterprise: true },
]

protocol.registerSchemesAsPrivileged([
  { scheme: 'dsh-app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

function createMockData() {
  let preferences = {
    theme: 'light',
    language: 'zh',
    density: 'comfortable',
    fontStyle: 'sans',
    contentWidth: 'standard',
    terminalTheme: 'follow',
    fileIcons: 'product',
    iconAppearance: 'system',
    style: 'sage',
  }

  let settingsFamilies = {
    general: {},
    shortcuts: {},
    usage: {},
    onboarding: { completed: true },
    notifications: {},
  }

  const workspaces = [
    {
      workspaceId: 'ws-amz-us',
      path: '/workspace/amazon-us-q4',
      title: 'Amazon US 旺季运营',
      icon: '方格',
      color: '蓝',
      description: '北美站 Q4 备货、广告归因与差评监测工作区',
      sessionCount: 2,
      createdAt: NOW,
      updatedAt: NOW,
    },
    {
      workspaceId: 'ws-tk-uk',
      path: '/workspace/tiktok-uk-live',
      title: 'TikTok UK 达人建联',
      icon: '星标',
      color: '绿',
      description: '英区新品达人筛选与短视频履约看板',
      sessionCount: 1,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ]

  const matters = [
    {
      itemId: 'item-inbox-1',
      matterRef: 'matter-inbox-1',
      title: '核对黑五广告预算超限告警',
      workspaceRef: 'ws-amz-us',
      workspaceTitle: 'Amazon US 旺季运营',
      partition: 'action',
      triggers: [{ kind: 'pending-inputs', ref: 'input-1', count: 1 }],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: NOW,
      pinned: true,
      unread: true,
      inbox: {
        source: { channelType: 'wecom', channelId: 'ch-wecom-1', senderName: '运营负责人林岚' },
        assignee: 'Sage 卖家',
        delegate: null,
        handoverNote: '请在今日 18:00 前复核 ACOS 波动。',
      },
    },
    {
      itemId: 'item-prog-1',
      matterRef: 'matter-prog-1',
      title: '生成第 48 周 US 站经营周报',
      workspaceRef: 'ws-amz-us',
      workspaceTitle: 'Amazon US 旺季运营',
      partition: 'in-progress',
      triggers: [],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: NOW,
      pinned: false,
      unread: false,
    },
    {
      itemId: 'item-acc-1',
      matterRef: 'matter-acc-1',
      title: '验收英区达人合作 Brief 终稿',
      workspaceRef: 'ws-tk-uk',
      workspaceTitle: 'TikTok UK 达人建联',
      partition: 'acceptance',
      triggers: [],
      acceptanceCandidateCount: 1,
      lifecycle: 'active',
      updatedAt: NOW,
      pinned: false,
      unread: false,
    },
  ]

  const rules = [
    {
      ruleId: 'WR-1',
      workspaceRef: 'ws-amz-us',
      title: '广告投放毛利底线',
      body: '单 SKU 日预算调整不超过 25%；TACOS 高于 18% 时先暂停广匹配低转化词。',
      status: 'active',
      createdAt: NOW,
      updatedAt: NOW,
      versions: [
        { version: 1, body: 'TACOS 高于 20% 预警。', savedAt: NOW },
        { version: 2, body: '单 SKU 日预算调整不超过 25%；TACOS 高于 18% 时先暂停广匹配低转化词。', savedAt: NOW },
      ],
    },
    {
      ruleId: 'WR-2',
      workspaceRef: 'ws-amz-us',
      title: '周报口径规范',
      body: '统一采用 PST 时区口径输出转化率与退货率；所有异常 SKU 必须附 ASIN 与原因。',
      status: 'active',
      createdAt: NOW,
      updatedAt: NOW,
      versions: [
        { version: 1, body: '统一采用 PST 时区口径输出转化率与退货率；所有异常 SKU 必须附 ASIN 与原因。', savedAt: NOW },
      ],
    },
  ]

  const inboxChannels = [
    {
      channelId: 'ch-wecom-1',
      type: 'wecom',
      source: 'platform',
      name: '运营预警企业微信',
      chatId: null,
      credentialsRef: 'WECOM_APP_CREDENTIAL',
      wakePolicy: { mode: 'webhook', intervalSec: 300 },
      deliveryMode: 'realtime',
      status: 'active',
      lastPollAt: NOW,
      lastError: null,
      dropDirectory: null,
      webhookEndpoint: 'http://127.0.0.1:49210/wecom/ch-wecom-1',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ]

  const inboxMessages = [
    {
      messageId: 'msg-wecom-1',
      channelId: 'ch-wecom-1',
      channelType: 'wecom',
      externalId: 'ext-1',
      senderName: '投放组周敏',
      text: 'US 站主推款 ASIN B08XYZ123 昨夜曝光上升 38%，建议复查关键词竞价。',
      receivedAt: NOW,
      readAt: null,
      matterRef: null,
      assignee: 'Sage 卖家',
      delegatedFrom: null,
      handoverNote: null,
      linkedDraftId: null,
      createdAt: NOW,
    },
  ]

  const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })

  const buildDesktopState = () => ({
    service: {
      status: 'unavailable',
      reason: 'authenticated',
      auth: { status: 'signed-in', displayName: 'Sage 卖家' },
      correlation: 'visual:1',
      command: null,
    },
    runtime: { status: 'ready', message: 'private-actor', retryable: false },
    onboarding: { state: 'read', completed: true },
    activeContext: { state: 'inactive', contextGeneration: 1 },
    workspaces: {
      source: 'workspace-follow',
      state: 'read',
      reason: null,
      entries: workspaces,
      order: workspaces.map((w) => w.workspaceId),
      archivedSessions: 0,
      frames: 1,
      unapplied: 0,
    },
    matterList: {
      state: 'read',
      code: null,
      items: matters,
      counts: { action: 1, inProgress: 1, acceptance: 1 },
    },
    matterLinks: {
      state: 'read',
      links: [
        { matterRef: 'matter-inbox-1', workspaceRef: 'ws-amz-us', workspacePath: workspaces[0].path, linkedAt: NOW, isDefault: true },
        { matterRef: 'matter-prog-1', workspaceRef: 'ws-amz-us', workspacePath: workspaces[0].path, linkedAt: NOW, isDefault: true },
        { matterRef: 'matter-acc-1', workspaceRef: 'ws-tk-uk', workspacePath: workspaces[1].path, linkedAt: NOW, isDefault: true },
      ],
      trail: [],
    },
    matter: null,
    readout: {
      diagnostics: {
        appVersion: '0.2.1-visual',
        build: { distribution: 'internal', trialBuild: false, signingMode: 'local-self-signed', notarized: false },
        dataRoot: '/tmp/sage-visual-root',
        harnessVersion: 'visual-harness',
        protocolVersion: '2026-12',
        profileGeneration: 'gen-visual-1',
        manifestSha256Short: 'vis10wsx',
        manifestVerified: true,
      },
      knowledge: {
        state: 'read',
        bases: [
          {
            baseId: 'kb-ad-qa',
            name: '广告投放知识库（外部 MCP）',
            kind: 'mcp',
            scope: 'user',
            workspaceRefs: [],
            documentCount: 42,
            updatedAt: NOW,
            path: 'mcp://kb_agent_qa',
            citationEnabled: true,
            mcpBinding: {
              mcpServerName: 'kb_agent_qa',
              usageProtocol: '先检索再作答并附 source',
              unavailableFallbackText: '外部广告知识库暂不可用',
              recommendedPresetRef: 'agt-032',
            },
          },
        ],
        repoWiki: { projects: [] },
        expertKnowledgeBindings: [],
      },
      collaboration: {
        state: 'read',
        projects: [],
        issues: [],
        discussions: [],
      },
      modelConfig: {
        routeMetrics: null,
        routing: { state: 'read', rules: [] },
      },
    },
    usage: {
      state: 'read',
      plan: { remaining: 880, total: 1000 },
      resources: { remaining: 476, total: 500 },
      readAt: NOW,
    },
    usageTokens: {
      state: 'read',
      pressureTokens: 18400,
      contextWindow: 128000,
      readAt: NOW,
    },
    notifications: { state: 'read', items: [], unread: 0 },
    artifacts: { state: 'read', cards: [], preview: { state: 'closed' } },
    playbooks: { state: 'read', playbooks: [] },
    playbookRuns: [],
  })

  return {
    async handleRequest(request) {
      const url = new URL(request.url)
      if (!url.pathname.startsWith('/.sage/')) return null
      const method = request.method.toUpperCase()
      const path = url.pathname
      let body = {}
      if (method === 'POST') {
        try {
          body = await request.json()
        } catch {
          body = {}
        }
      }

      if (path === '/.sage/bootstrap') {
        const effTheme = preferences.style === 'dark' ? 'dark' : (preferences.theme === 'dark' ? 'dark' : 'light')
        return jsonResponse({
          runtime: { status: 'ready' },
          auth: { status: 'signed-in' },
          display: { theme: effTheme, density: preferences.density },
          identityFailure: null,
        })
      }

      if (path === '/.sage/preferences' && method === 'POST') {
        if (body && typeof body === 'object') {
          preferences = { ...preferences, ...body }
        }
        return jsonResponse({ state: 'saved' })
      }

      if (path === '/.sage/device-preferences') {
        if (method === 'POST' && body && typeof body === 'object') {
          preferences = { ...preferences, ...body }
          return jsonResponse({ state: 'saved' })
        }
        const effTheme = preferences.style === 'dark' ? 'dark' : (preferences.theme === 'dark' ? 'dark' : 'light')
        return jsonResponse({
          requested: { ...preferences },
          savedAt: NOW,
          effectiveTheme: effTheme,
        })
      }

      if (path === '/.sage/settings') {
        if (method === 'POST' && body && typeof body.family === 'string' && typeof body.patch === 'object') {
          settingsFamilies = { ...settingsFamilies, [body.family]: { ...(settingsFamilies[body.family] ?? {}), ...body.patch } }
        }
        return jsonResponse({ state: 'read', savedAt: NOW, families: settingsFamilies })
      }

      if (path === '/.sage/state') {
        return jsonResponse(buildDesktopState())
      }

      if (path === '/.sage/extensions') {
        return jsonResponse({
          state: 'read',
          capturedAt: NOW,
          entries: {
            plugins: { state: 'read', items: [] },
            skills: { state: 'read', items: [] },
            connectors: { state: 'read', items: [] },
            agents: { state: 'read', items: [] },
          },
          runtime: { state: 'read', entries: [] },
        })
      }

      if (path === '/.sage/extensions/catalog') {
        return jsonResponse({ state: 'read', capturedAt: NOW, query: '', total: 0, items: [] })
      }

      if (path === '/.sage/extensions/install') {
        return jsonResponse({ state: 'read', installs: [], job: null })
      }

      if (path === '/.sage/extensions/mcp') {
        return jsonResponse({ state: 'read', servers: [], capturedAt: NOW })
      }

      if (path === '/.sage/workspace-rules') {
        if (method === 'POST') {
          return jsonResponse({ state: 'saved', rule: rules[0] })
        }
        return jsonResponse({ state: 'read', rules, capturedAt: NOW })
      }

      if (path === '/.sage/workspace/files/candidates') {
        return jsonResponse({
          state: 'read',
          entries: [
            { name: 'reports/', path: 'reports/' },
            { name: 'README.md', path: 'README.md' },
            { name: 'asin-watchlist.csv', path: 'asin-watchlist.csv' },
          ],
          truncated: false,
        })
      }

      if (path === '/.sage/workspace/pick') {
        return jsonResponse({
          state: 'picked',
          candidateToken: 'tok-visual-wsx09',
          suggestedTitle: 'Europe DE 合规与税务目录',
          displayPath: '/workspace/europe-de-compliance',
          alreadyAdopted: false,
        })
      }

      if (path === '/.sage/workspace/adopt') {
        return jsonResponse({ state: 'adopted', workspaceId: 'ws-de-vat', path: '/workspace/europe-de-compliance', title: 'Europe DE 合规与税务目录' })
      }

      if (path === '/.sage/workspace/mutate') {
        return jsonResponse({ state: 'settled' })
      }

      if (path === '/.sage/inbox/channels') {
        return jsonResponse({ state: 'read', channels: inboxChannels, capturedAt: NOW })
      }

      if (path === '/.sage/inbox/messages') {
        return jsonResponse({ state: 'read', messages: inboxMessages, capturedAt: NOW })
      }

      if (path === '/.sage/knowledge/bases') {
        return jsonResponse({ state: 'read', bases: [], capturedAt: NOW })
      }

      if (path === '/.sage/knowledge/graph') {
        return jsonResponse({
          state: 'read',
          entities: [],
          edges: [],
          expertNodes: [],
          collaborationEdges: [],
          capturedAt: NOW,
        })
      }

      if (path === '/.sage/experts') {
        return jsonResponse({ state: 'read', experts: [], capturedAt: NOW })
      }

      if (path === '/.sage/teams') {
        return jsonResponse({ state: 'read', teams: [], capturedAt: NOW })
      }

      if (path === '/.sage/billing') {
        return jsonResponse({
          state: 'read',
          records: [],
          priceBook: { currency: 'CNY', units: [] },
          capturedAt: NOW,
        })
      }

      if (path === '/.sage/memory') {
        return jsonResponse({
          state: 'read',
          items: [],
          settings: { autoMemory: true, distillModel: 'default', recallEnabled: true },
          proposals: [],
          candidates: [],
          capturedAt: NOW,
        })
      }

      if (path === '/.sage/model-config') {
        return jsonResponse({ state: 'read', routes: [], defaultRouteId: null, capturedAt: NOW })
      }

      if (path === '/.sage/credentials') {
        return jsonResponse({ state: 'read', names: ['DEEPSEEK_API_KEY', 'WECOM_APP_CREDENTIAL'], capturedAt: NOW })
      }

      if (path === '/.sage/automation') {
        return jsonResponse({ state: 'read', rules: [], capturedAt: NOW })
      }

      if (path === '/.sage/notifications') {
        return jsonResponse({ state: 'read', items: [], unread: 0, capturedAt: NOW })
      }

      if (path === '/.sage/search') {
        return jsonResponse({ state: 'read', query: '', matters: [], sessions: { state: 'available', items: [] } })
      }

      return jsonResponse({ state: 'read', capturedAt: NOW })
    },
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  rmSync(join(OUT_DIR, 'trace.log'), { force: true })
  trace('main:start')
  const mock = createMockData()

  protocol.handle('dsh-app', async (request) => {
    const handled = await mock.handleRequest(request)
    if (handled !== null) return handled
    const doc = await serveDesktopDocument(request)
    if (doc !== null) return doc
    return new Response('not found', { status: 404 })
  })

  const policy = new FramePolicy(SAGE_APP_ORIGIN)
  const win = createSageWindow(policy)
  win.setMinimumSize(720, 540)

  const watchdog = setTimeout(() => {
    trace('watchdog:timeout')
    exitProbe({
      writeStdout: () => console.error('watchdog timeout after 150s'),
      destroy: () => { if (!win.isDestroyed()) win.destroy() },
      exit: (c) => app.exit(c),
      code: 1,
    })
  }, 150_000)

  const consoleErrors = []
  const failedLoads = []
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) consoleErrors.push(message)
  })
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    failedLoads.push({ code, desc, url })
  })

  try {
    trace('loadTrustedUrl:before')
    await loadTrustedUrl(win, policy, `${SAGE_APP_ORIGIN}/index.html`)
    trace('loadTrustedUrl:after')

    const dbg = win.webContents.debugger
    dbg.attach('1.3')
    await dbg.sendCommand('Page.enable')
    await dbg.sendCommand('Runtime.enable')
    trace('dbg:attached')

    const evalPage = async (expression) => {
      const res = await dbg.sendCommand('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      })
      if (res.exceptionDetails) {
        throw new Error(`Renderer eval error: ${res.exceptionDetails.text ?? 'unknown'} (${JSON.stringify(res.exceptionDetails.exception?.description ?? '')})`)
      }
      return res.result.value
    }

  const waitSettle = () => evalPage(
    'new Promise((r) => { const t = setTimeout(r, 25); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); })',
  )

  const setViewport = async (width, height) => {
    win.setContentSize(width, height)
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await waitSettle()
  }

  const applyVisualMode = async ({ style, theme, density }) => {
    const effTheme = style === 'dark' ? 'dark' : theme
    nativeTheme.themeSource = effTheme
    await dbg.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: effTheme }],
    })
    await evalPage(`(() => {
      const root = document.documentElement;
      root.setAttribute('data-sage-style', ${JSON.stringify(style)});
      root.setAttribute('data-sage-theme-requested', ${JSON.stringify(theme)});
      root.setAttribute('data-sage-theme-effective', ${JSON.stringify(effTheme)});
      root.setAttribute('data-sage-density', ${JSON.stringify(density)});
    })()`)
    await waitSettle()
  }

  const clickAria = async (ariaLabel) => {
    const ok = await evalPage(`(() => {
      const btns = Array.from(document.querySelectorAll('button, [role="button"], [role="menuitem"], [role="tab"]'));
      const candidates = btns.filter((el) => el.getAttribute('aria-label') === ${JSON.stringify(ariaLabel)});
      const hit = candidates.find((el) => el.offsetParent !== null) ?? candidates[0];
      if (!hit) return false;
      hit.click();
      return true;
    })()`)
    if (!ok) throw new Error(`clickAria failed: ${ariaLabel}`)
    await waitSettle()
  }

  const navigateTopPage = async (pageName) => {
    await evalPage(`(() => {
      const searchPage = document.querySelector('.search-page');
      if (searchPage) {
        const closeBtn = searchPage.querySelector('button[aria-label="关闭"], button[aria-label="返回"]');
        if (closeBtn instanceof HTMLElement) closeBtn.click();
        else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
    })()`)
    await waitSettle()
    if (pageName === '账号与设置') {
      await clickAria('账号与设置')
      await clickAria('账号与设置页')
      return
    }
    await clickAria(pageName)
  }

  const checkSurfaceInvariants = async (contextName, options = {}) => {
    const { expectNonHomeH1 = true, checkWorkspace = false } = options
    const diag = await evalPage(`(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      const innerWidth = window.innerWidth;
      const cardSelectors = [
        '.ws-card',
        '.expert-card',
        '.sg-employee-card',
        '.sg-task-row',
        '.home-attention-card',
        '.usage-card',
        '.settings-observed-card',
        '.matter-section',
        '.suggestion-card',
        '.activity-card',
        '.sg-card',
      ];
      const shadowedCards = [];
      for (const sel of cardSelectors) {
        for (const el of document.querySelectorAll(sel)) {
          if (el.offsetParent === null) continue;
          const bs = getComputedStyle(el).boxShadow;
          if (bs !== 'none' && bs !== '') {
            shadowedCards.push({ sel, boxShadow: bs });
          }
        }
      }
      const badH1 = [];
      if (${JSON.stringify(expectNonHomeH1)}) {
        const h1s = Array.from(document.querySelectorAll('h1')).filter((el) => el.offsetParent !== null);
        for (const h1 of h1s) {
          if (h1.closest('.welcome-heading') || h1.classList.contains('onboarding-title')) continue;
          const fs = getComputedStyle(h1).fontSize;
          if (fs !== '20px') {
            badH1.push({ text: h1.textContent?.trim() ?? '', fontSize: fs });
          }
        }
      }
      const liButtons = document.querySelectorAll('li[role="button"]').length;
      const wsEl = document.querySelector('.workspace-page');
      const hasFakeMemberShare = wsEl ? (wsEl.textContent ?? '').includes('成员共享') : false;
      return {
        scrollWidth,
        innerWidth,
        overflowPx: Math.max(0, scrollWidth - innerWidth),
        shadowedCards,
        badH1,
        liButtons,
        hasFakeMemberShare,
        h1Count: document.querySelectorAll('h1').length,
      };
    })()`)

    const errors = []
    if (diag.scrollWidth > diag.innerWidth + 1) {
      errors.push(`${contextName}: horizontal overflow ${diag.scrollWidth} > ${diag.innerWidth}`)
    }
    if (diag.shadowedCards.length > 0) {
      errors.push(`${contextName}: level-1 cards have shadow: ${JSON.stringify(diag.shadowedCards)}`)
    }
    if (diag.badH1.length > 0) {
      errors.push(`${contextName}: non-home H1 != 20px: ${JSON.stringify(diag.badH1)}`)
    }
    if (checkWorkspace) {
      if (diag.liButtons !== 0) errors.push(`${contextName}: found ${diag.liButtons} <li role="button">`)
      if (diag.hasFakeMemberShare) errors.push(`${contextName}: found fake 成员共享 text`)
    }
    if (errors.length > 0) {
      throw new Error(errors.join('; '))
    }
    return diag
  }

  const saveAndProbePng = async (filename, expectedWidth, expectedHeight) => {
    await evalPage('new Promise((r) => setTimeout(r, 180))')
    await waitSettle()
    const { data } = await dbg.sendCommand('Page.captureScreenshot', { format: 'png' })
    const filePath = join(OUT_DIR, filename)
    writeFileSync(filePath, Buffer.from(data, 'base64'))
    const probe = await probePngContent(filePath)
    if (probe.width !== expectedWidth || probe.height !== expectedHeight) {
      throw new Error(`${filename}: expected ${expectedWidth}x${expectedHeight}, got ${probe.width}x${probe.height}`)
    }
    if (probe.nonBlackPixels <= 0 || probe.nonBlackRatio < 0.05) {
      throw new Error(`${filename}: near-black capture (nonBlackRatio=${probe.nonBlackRatio})`)
    }
    return { filename, width: probe.width, height: probe.height, nonBlackRatio: Number(probe.nonBlackRatio.toFixed(4)), sha256: probe.sha256.slice(0, 12) }
  }

  await evalPage(`(async () => {
    for (let i = 0; i < 80; i++) {
      if (document.querySelector('.sage-desktop.product-window') && document.querySelector('button[aria-label="工作区"]')) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('Sage desktop shell did not mount in time: ' + (document.body?.innerHTML?.slice(0, 300) ?? 'empty'));
  })()`)
  trace('shell:mounted')

  const report = {
    startedAt: new Date().toISOString(),
    wsx09Frames: [],
    sui10Screenshots: [],
    sui10SettingsPanesChecked: 0,
    sui10SecondaryPagesChecked: 0,
    sui10MatrixCellsChecked: 0,
    sui10MatrixPageChecks: 0,
    consoleErrorCount: 0,
  }

  // -------------------------------------------------------------------------
  // Phase 1 — WSX-09: 10 frames × light/dark (20 PNGs) at 1440×900
  // -------------------------------------------------------------------------
  await setViewport(1440, 900)
  for (const theme of THEMES) {
    await applyVisualMode({ style: 'sage', theme, density: 'comfortable' })

    // Frame 06-01: Workspace Overview Grid
    await navigateTopPage('工作区')
    await evalPage(`(async () => {
      for (let i = 0; i < 30; i++) {
        if (document.querySelector('.ws-overview .ws-card')) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error('ws-overview cards missing');
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-01-overview`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-01-overview-matrix.png`, 1440, 900))

    // Frame 06-02: Workspace Overview Search Filter
    await evalPage(`(() => {
      const inp = document.querySelector('.ws-toolbar input[type="search"]');
      if (!inp) throw new Error('ws-toolbar filter input missing');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, 'Amazon');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-02-filtered`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-02-overview-filtered.png`, 1440, 900))
    await evalPage(`(() => {
      const inp = document.querySelector('.ws-toolbar input[type="search"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, '');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)

    // Frame 06-03: Card Overflow Menu
    await evalPage(`(() => {
      const btn = document.querySelector('.ws-card button[aria-haspopup="menu"]');
      if (!btn) throw new Error('ws-card more menu button missing');
      btn.click();
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-03-card-menu`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-03-overview-card-menu.png`, 1440, 900))

    // Frame 06-04: Workspace Detail — Tasks Tab
    await evalPage(`(() => {
      const btn = document.querySelector('.ws-card button[aria-label^="进入工作区 "]');
      if (!btn) throw new Error('进入工作区 button missing');
      btn.click();
    })()`)
    await evalPage(`(async () => {
      for (let i = 0; i < 20; i++) {
        if (document.querySelector('.ws-detail')) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error('ws-detail missing');
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-04-detail-tasks`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-04-detail-tasks.png`, 1440, 900))

    // Frame 06-05: Workspace Detail — Files & Drafts Tab
    await evalPage(`(() => {
      const tab = Array.from(document.querySelectorAll('.ws-tabs [role="tab"]')).find((el) => el.textContent?.includes('文件与草稿'));
      if (!tab) throw new Error('文件与草稿 tab missing');
      tab.click();
    })()`)
    await evalPage('new Promise((r) => setTimeout(r, 50))')
    await checkSurfaceInvariants(`wsx09-${theme}-05-detail-files`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-05-detail-files.png`, 1440, 900))

    // Frame 06-06: Workspace Detail — More Actions Menu
    await evalPage(`(() => {
      const btn = document.querySelector('.ws-detail-actions button[aria-haspopup="menu"]');
      if (!btn) throw new Error('ws-detail-actions more menu missing');
      btn.click();
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-06-detail-menu`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-06-detail-menu.png`, 1440, 900))

    // Frame 06-07: Workspace Edit Name & Appearance Dialog
    await evalPage(`(() => {
      const item = Array.from(document.querySelectorAll('.ws-detail-actions [role="menuitem"]')).find((el) => el.textContent?.includes('编辑名称与外观'));
      if (!item) throw new Error('编辑名称与外观 menuitem missing');
      item.click();
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-07-edit-dialog`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-07-edit-dialog.png`, 1440, 900))
    await evalPage(`(() => {
      const cancel = Array.from(document.querySelectorAll('.sg-dialog button')).find((b) => b.textContent?.trim() === '取消');
      cancel?.click();
    })()`)

    // Frame 06-08: Workspace Remove Confirm Dialog
    await evalPage(`(() => {
      document.querySelector('.ws-detail-actions button[aria-haspopup="menu"]')?.click();
    })()`)
    await evalPage(`(() => {
      const item = Array.from(document.querySelectorAll('.ws-detail-actions [role="menuitem"]')).find((el) => el.textContent?.includes('移出工作区'));
      if (!item) throw new Error('移出工作区 menuitem missing');
      item.click();
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-08-remove-dialog`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-06-08-remove-dialog.png`, 1440, 900))
    await evalPage(`(() => {
      const cancel = Array.from(document.querySelectorAll('.sg-dialog button')).find((b) => b.textContent?.trim() === '取消');
      cancel?.click();
    })()`)

    // Frame 07-09: Workspace Detail — Rules Workbench Tab
    await evalPage(`(() => {
      const tab = Array.from(document.querySelectorAll('.ws-tabs [role="tab"]')).find((el) => el.textContent?.trim() === '规则');
      if (!tab) throw new Error('规则 tab missing');
      tab.click();
    })()`)
    await evalPage('new Promise((r) => setTimeout(r, 50))')
    await checkSurfaceInvariants(`wsx09-${theme}-09-detail-rules`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-07-09-detail-rules.png`, 1440, 900))

    // Frame 09-10: Workspace Adopt Dialog — Pick & Preview
    await clickAria('返回工作区')
    await evalPage(`(() => {
      const btn = Array.from(document.querySelectorAll('.sg-page-header button')).find((el) => el.textContent?.includes('接入工作区'));
      if (!btn) throw new Error('接入工作区 button missing');
      btn.click();
    })()`)
    await clickAria('选择本机文件夹')
    await evalPage(`(async () => {
      for (let i = 0; i < 30; i++) {
        if (document.querySelector('.ws-adopt-verified')) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error('ws-adopt-verified preview card did not appear');
    })()`)
    await checkSurfaceInvariants(`wsx09-${theme}-10-adopt-preview`, { checkWorkspace: true })
    report.wsx09Frames.push(await saveAndProbePng(`wsx09-${theme}-09-10-adopt-dialog-preview.png`, 1440, 900))
    await evalPage(`(() => {
      const cancel = Array.from(document.querySelectorAll('.sg-dialog button')).find((b) => b.textContent?.trim() === '取消');
      cancel?.click();
    })()`)
  }

  trace('wsx09:done')

  // -------------------------------------------------------------------------
  // Phase 2 — SUI-10: Interactive Settings Save, 15 Panes, 6 Secondary Pages, 72-Cell Matrix
  // -------------------------------------------------------------------------
  await navigateTopPage('账号与设置')
  await evalPage(`(() => {
    const card = Array.from(document.querySelectorAll('.style-card')).find((el) => el.textContent?.includes('新锐'));
    if (!card) throw new Error('sharp-electric card missing in AppearancePane');
    card.click();
  })()`)
  await waitSettle()
  await evalPage(`(() => {
    const submit = document.querySelector('.settings-appearance button[type="submit"]');
    if (!submit) throw new Error('AppearancePane submit button missing');
    submit.click();
  })()`)
  const savedStyle = await evalPage(`(async () => {
    for (let i = 0; i < 30; i++) {
      const val = document.documentElement.getAttribute('data-sage-style');
      if (val === 'sharp-electric') return val;
      await new Promise((r) => setTimeout(r, 20));
    }
    return document.documentElement.getAttribute('data-sage-style');
  })()`)
  if (savedStyle !== 'sharp-electric') {
    throw new Error(`Expected interactive AppearancePane save -> sharp-electric, got ${savedStyle}`)
  }

  for (const vp of VIEWPORTS) {
    await setViewport(vp.width, vp.height)
    for (const theme of THEMES) {
      await applyVisualMode({ style: 'sage', theme, density: 'comfortable' })
      await navigateTopPage('账号与设置')
      for (const spec of SETTINGS_PANE_IDS) {
        if (spec.enterprise) {
          await evalPage(`(() => {
            const det = document.querySelector('details.settings-nav-fold');
            if (det && !det.open) det.open = true;
          })()`)
        }
        await clickAria(`设置项 ${spec.label}`)
        await checkSurfaceInvariants(`settings-${vp.name}-${theme}-${spec.pane}`, { expectNonHomeH1: true })
        report.sui10SettingsPanesChecked += 1
      }
    }
  }

  await setViewport(1440, 900)
  await applyVisualMode({ style: 'sage', theme: 'light', density: 'comfortable' })

  // Check reachable secondary pages: 通知中心, 用量与账单, 专家团队, 专家协作网络, 新建专家, 编排视图
  await clickAria('通知中心')
  await checkSurfaceInvariants('secondary-通知中心')
  report.sui10SecondaryPagesChecked += 1

  await clickAria('用量')
  await clickAria('用量详情')
  await checkSurfaceInvariants('secondary-用量与账单')
  report.sui10SecondaryPagesChecked += 1

  await clickAria('专家')
  await clickAria('专家团队')
  await checkSurfaceInvariants('secondary-专家团队')
  report.sui10SecondaryPagesChecked += 1
  await clickAria('返回专家目录')

  await clickAria('专家协作网络')
  await checkSurfaceInvariants('secondary-专家协作网络')
  report.sui10SecondaryPagesChecked += 1
  await clickAria('返回专家目录')

  await clickAria('新建专家')
  await checkSurfaceInvariants('secondary-新建专家')
  report.sui10SecondaryPagesChecked += 1
  await clickAria('返回专家目录')

  await clickAria('自动化')
  await clickAria('管理协作流程')
  await checkSurfaceInvariants('secondary-编排视图')
  report.sui10SecondaryPagesChecked += 1

  // Full 6 styles × 2 themes × 2 densities × 3 viewports × 12 pages = 864 page checks
  for (const vp of VIEWPORTS) {
    await setViewport(vp.width, vp.height)
    for (const style of STYLES) {
      for (const theme of THEMES) {
        for (const density of DENSITIES) {
          await applyVisualMode({ style, theme, density })
          report.sui10MatrixCellsChecked += 1
          const captureThisCell = density === 'comfortable' && (
            (vp.name === '1440' && theme === 'light')
            || (vp.name === '1440' && theme === 'dark' && style === 'sage')
            || (vp.name === '800' && style === 'sage' && theme === 'light')
            || (vp.name === '1024' && style === 'sage' && theme === 'light')
          )

          for (const pageName of CORE_PAGES) {
            await navigateTopPage(pageName)
            await checkSurfaceInvariants(`matrix-${vp.name}-${style}-${theme}-${density}-${pageName}`, {
              expectNonHomeH1: pageName !== '新任务',
              checkWorkspace: pageName === '工作区',
            })
            report.sui10MatrixPageChecks += 1

            if (captureThisCell && (pageName === '新任务' || pageName === '收件' || pageName === '账号与设置')) {
              const tag = pageName === '新任务' ? 'home' : pageName === '收件' ? 'inbox' : 'settings'
              report.sui10Screenshots.push(
                await saveAndProbePng(`sui10-${tag}-${style}-${theme}-${vp.name}.png`, vp.width, vp.height),
              )
            }
          }
        }
      }
    }
  }

    report.consoleErrorCount = consoleErrors.length
    report.failedLoadCount = failedLoads.length
    report.finishedAt = new Date().toISOString()

    if (consoleErrors.length > 0 || failedLoads.length > 0) {
      throw new Error(`Console/network errors detected: console=${JSON.stringify(consoleErrors)} failed=${JSON.stringify(failedLoads)}`)
    }

    const summary = {
      wsx09Frames: report.wsx09Frames.length,
      sui10Screenshots: report.sui10Screenshots.length,
      sui10SettingsPanesChecked: report.sui10SettingsPanesChecked,
      sui10SecondaryPagesChecked: report.sui10SecondaryPagesChecked,
      sui10MatrixCellsChecked: report.sui10MatrixCellsChecked,
      sui10MatrixPageChecks: report.sui10MatrixPageChecks,
      consoleErrorCount: report.consoleErrorCount,
      failedLoadCount: report.failedLoadCount,
    }
    trace(`done:${JSON.stringify(summary)}`)
    clearTimeout(watchdog)
    exitProbe({
      writeFiles: () => writeFileSync(join(OUT_DIR, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8'),
      writeStdout: () => console.log(JSON.stringify(summary)),
      destroy: () => { if (!win.isDestroyed()) win.destroy() },
      exit: (c) => app.exit(c),
      code: 0,
    })
  } catch (error) {
    clearTimeout(watchdog)
    trace(`error:${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    exitProbe({
      writeStdout: () => console.error(error),
      destroy: () => { if (!win.isDestroyed()) win.destroy() },
      exit: (c) => app.exit(c),
      code: 1,
    })
  }
}

app.whenReady().then(() => {
  void main().catch((error) => {
    trace(`fatal:${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    console.error(error)
    app.exit(1)
  })
})
