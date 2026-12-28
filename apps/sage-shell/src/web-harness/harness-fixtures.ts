import {
  ACCESS_PLAN_CODE_RE,
  type StoreAccessPlanConfirmRead,
} from '../domain/access-plan-contracts.js'
import { isRecord } from '../base/record.js'
import { resolveSageDisplayVersion } from '../product/shipped-version.js'
import {
  createDemoAccessPlanConfirm,
  createDemoAccessPlanPending,
  createDemoAccessPlanPreview,
  createDemoAccessPlanReceipts,
} from './harness-cloud-fixtures.js'
import { buildDesktopStateEnvelope, FIXED_HARNESS_ISO } from './harness-snapshot-fixture.js'
import {
  H2_EDIT_DRAFT_DIFF_FIXTURE,
  H2_EXCEL_DIFF_REVIEW_FIXTURE,
  H2_INBOX_CHANNELS_FIXTURE,
  H2_INBOX_MESSAGES_FIXTURE,
  H2_SUBRUNS_FIXTURE,
  H2_WORKSPACE_FILES_FIXTURE,
} from './harness-scenario-presets-h2.js'
import {
  M5_ALL_ARTIFACTS_FIXTURE,
  M5_EXCEL_DIFF_REVIEW_FIXTURE,
  M5_EXTENSIONS_CACHED_RESPONSE,
  M5_EXTENSIONS_INSTALL_STATUS,
  M5_EXTENSIONS_UNAVAILABLE_RESPONSE,
  M5_KNOWLEDGE_GRAPH_FIXTURE,
  M5_MARKET_INSTALL_FAILED_STATUS,
  M5_MARKET_V2_PLUGIN_PAGE,
  M5_MARKET_V2_SOURCES,
} from './harness-scenario-presets-m5.js'
import {
  M61_MARKET_V2_5_OFFICIAL_PLUGIN_PAGE,
  M61_MARKET_V2_5_OFFICIAL_SOURCES,
} from './harness-scenario-presets-m61.js'
import { U3_LEDGER_FIXTURE } from './harness-scenario-presets-u3.js'
import { buildScenarioWireState, createScenarioSseResponse } from './harness-sse-scenarios.js'
import { buildD4ScenarioWireState, createD4ScenarioSseResponse } from './harness-d4-scenarios.js'
import type { HarnessColorMode, HarnessThemeStyle, HarnessUrlState } from './url-state.js'

export interface HarnessFixtureStore {
  readonly syncState: (next: HarnessUrlState) => void
  readonly resetScenarioStream: () => void
  readonly handleRequest: (
    url: URL,
    init: { readonly method: string; readonly body: Record<string, unknown> | null; readonly signal?: AbortSignal },
  ) => Promise<Response>
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export function createHarnessFixtureStore(options: {
  readonly initialState: HarnessUrlState
  readonly onPreferencesUpdated?: (patch: { readonly theme?: HarnessThemeStyle; readonly colorMode?: HarnessColorMode }) => void
}): HarnessFixtureStore {
  let urlState = options.initialState
  let streamingSettled = false
  let pendingPrompt: string | null = null
  let customMessages: Array<{ readonly role: 'user' | 'assistant'; readonly text: string }> = []
  let mountedPlan: StoreAccessPlanConfirmRead | null = null
  let m5ExtReadCount = 0
  let resolvedApprovals = new Set<string>()
  let resolvedAcceptances = new Set<string>()
  let savedUsageSettings: Record<string, unknown> = { contextWarningPercent: 75 }
  let savedGeneralSettings: Record<string, unknown> = { promptSuggestions: true, foldReplyProcess: true }
  let savedUiSessionSettings: Record<string, unknown> = { draftsByMatter: {}, commandRecents: [], sidebarCollapsed: false, expandedSidebarGroups: [] }
  let savedOnboardingSettings: Record<string, unknown> = { completed: true, step: 3, roleTitle: '欧洲跨境运营负责人', defaultCurrency: 'EUR', markets: ['德国', '美国'], channels: ['Amazon'], categories: ['家用小家电'], credentialPromptDismissed: urlState.scenario !== '03b-credential-guide' }
  let savedNotificationsSettings: Record<string, unknown> = { needsActionInApp: true, needsActionPush: true, needsActionEmail: false, taskDoneInApp: true, taskDonePush: false, taskDoneEmail: false, mentionInApp: true, mentionPush: true, mentionEmail: false, billingInApp: true, billingPush: true, billingEmail: false, dndEnabled: true, dndStart: '22:00', dndEnd: '08:00', badgeNeedsAction: true, feishuForwardAfter3m: false }
  let savedShortcutsBindings: unknown[] = []
  let savedMemorySettings: Record<string, unknown> = { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true, promptOnNewMemory: true }
  let savedMemoryItems: Array<Record<string, unknown>> = [
    { memoryId: 'mem-m4-1', category: 'about-me', content: '所有欧洲站利润测算默认按 EUR 结算并预留 19% VAT', source: { kind: 'manual', label: '德国站复盘' }, status: 'active', createdAt: FIXED_HARNESS_ISO, updatedAt: FIXED_HARNESS_ISO },
    { memoryId: 'mem-m4-2', category: 'lessons', content: '涉及婴儿护理类主图必须先过律衡 FDA/CE 风险词复核', source: { kind: 'session', label: '吸奶器合规审校' }, status: 'active', createdAt: FIXED_HARNESS_ISO, updatedAt: FIXED_HARNESS_ISO },
  ]

  const prefState = () => ({
    effectiveTheme: urlState.colorMode,
    savedAt: FIXED_HARNESS_ISO,
    requested: {
      theme: urlState.colorMode,
      language: 'zh',
      density: 'follow',
      fontStyle: 'sans',
      contentWidth: 'standard',
      terminalTheme: 'follow',
      fileIcons: 'product',
      iconAppearance: 'system',
      style: urlState.theme,
    },
  })

  return {
    syncState: (next) => {
      if (next.scenario !== urlState.scenario) {
        streamingSettled = false
        pendingPrompt = null
        customMessages = []
        m5ExtReadCount = 0
        resolvedApprovals = new Set<string>()
        resolvedAcceptances = new Set<string>()
      }
      urlState = next
    },
    resetScenarioStream: () => {
      streamingSettled = false
      pendingPrompt = null
      customMessages = []
      m5ExtReadCount = 0
      resolvedApprovals = new Set<string>()
      resolvedAcceptances = new Set<string>()
    },
    handleRequest: async (url, init) => {
      const path = url.pathname
      const body = init.body

      if (path === '/.sage/bootstrap') {
        return jsonResponse({
          runtime: { status: 'ready' },
          auth: { status: 'signed-in' },
          display: { theme: urlState.colorMode, density: 'comfortable' },
          identityFailure: null,
          trialActive: false,
        })
      }

      if (path === '/.sage/device-preferences') return jsonResponse(prefState())

      if (path === '/.sage/preferences') {
        if (init.method === 'GET') return jsonResponse(prefState())
        if (body !== null) {
          const patchStyle = typeof body.style === 'string' && body.style !== 'dark' ? (body.style as HarnessThemeStyle) : undefined
          const patchTheme = body.theme === 'light' || body.theme === 'dark' ? (body.theme as HarnessColorMode) : undefined
          if (patchStyle !== undefined || patchTheme !== undefined) {
            urlState = {
              ...urlState,
              ...(patchStyle === undefined ? {} : { theme: patchStyle }),
              ...(patchTheme === undefined ? {} : { colorMode: patchTheme }),
            }
            options.onPreferencesUpdated?.({
              ...(patchStyle === undefined ? {} : { theme: patchStyle }),
              ...(patchTheme === undefined ? {} : { colorMode: patchTheme }),
            })
          }
        }
        return jsonResponse({ state: 'saved' })
      }

      if (path === '/.sage/settings') {
        if (init.method === 'GET') {
          return jsonResponse({
            state: 'read',
            savedAt: FIXED_HARNESS_ISO,
            families: {
              general: savedGeneralSettings,
              accessibility: { textScale: urlState.scale },
              onboarding: urlState.scenario === 'm61-02-onboarding'
                ? { ...savedOnboardingSettings, completed: false, step: 3 }
                : savedOnboardingSettings,
              shortcuts: { bindings: savedShortcutsBindings },
              usage: savedUsageSettings,
              notifications: savedNotificationsSettings,
              uiSession: savedUiSessionSettings,
            },
          })
        }
        if (body?.family === 'usage' && isRecord(body?.patch)) savedUsageSettings = { ...savedUsageSettings, ...body.patch }
        else if (isRecord(body?.usage)) savedUsageSettings = { ...savedUsageSettings, ...body.usage }
        else if (body?.family === 'general' && isRecord(body?.patch)) savedGeneralSettings = { ...savedGeneralSettings, ...body.patch }
        else if (body?.family === 'uiSession' && isRecord(body?.patch)) savedUiSessionSettings = { ...savedUiSessionSettings, ...body.patch }
        else if (body?.family === 'onboarding' && isRecord(body?.patch)) savedOnboardingSettings = { ...savedOnboardingSettings, ...body.patch }
        else if (body?.family === 'notifications' && isRecord(body?.patch)) savedNotificationsSettings = { ...savedNotificationsSettings, ...body.patch }
        else if (body?.family === 'shortcuts' && isRecord(body?.patch) && Array.isArray(body.patch.bindings)) savedShortcutsBindings = body.patch.bindings
        return jsonResponse({ state: 'saved', family: typeof body?.family === 'string' ? body.family : 'uiSession', savedAt: FIXED_HARNESS_ISO })
      }

      if (path === '/.sage/memory') {
        if (init.method === 'GET') {
          return jsonResponse({ state: 'read', items: savedMemoryItems, settings: savedMemorySettings, proposals: [], candidates: [], capturedAt: FIXED_HARNESS_ISO })
        }
        const action = typeof body?.action === 'string' ? body.action : ''
        if (action === 'settings-update') {
          if (typeof body?.autoMemory === 'boolean') savedMemorySettings = { ...savedMemorySettings, autoMemory: body.autoMemory }
          if (typeof body?.recallEnabled === 'boolean') savedMemorySettings = { ...savedMemorySettings, recallEnabled: body.recallEnabled }
          if (typeof body?.promptOnNewMemory === 'boolean') savedMemorySettings = { ...savedMemorySettings, promptOnNewMemory: body.promptOnNewMemory }
          if (typeof body?.distillModel === 'string') savedMemorySettings = { ...savedMemorySettings, distillModel: body.distillModel }
          return jsonResponse({ state: 'saved' })
        }
        if (action === 'item-create' && typeof body?.content === 'string') {
          const id = `mem-m4-${String(savedMemoryItems.length + 1)}`
          savedMemoryItems = [...savedMemoryItems, { memoryId: id, category: typeof body?.category === 'string' ? body.category : 'about-me', content: body.content, source: { kind: 'manual', label: '本机添加' }, status: 'active', createdAt: FIXED_HARNESS_ISO, updatedAt: FIXED_HARNESS_ISO }]
          return jsonResponse({ state: 'saved', id })
        }
        if (action === 'item-remove' && typeof body?.memoryId === 'string') {
          savedMemoryItems = savedMemoryItems.filter((item) => item.memoryId !== body.memoryId)
          return jsonResponse({ state: 'saved' })
        }
        if (action === 'items-clear-all') {
          savedMemoryItems = []
          return jsonResponse({ state: 'saved' })
        }
        return jsonResponse({ state: 'saved' })
      }

      if (path === '/.sage/diagnostics/export') {
        return jsonResponse({
          generatedAt: FIXED_HARNESS_ISO,
          appVersion: resolveSageDisplayVersion(),
          platform: 'darwin-arm64',
          checks: [
            { checkId: 'db', label: '本地数据库', state: 'pass', detail: '0600 已封印' },
            { checkId: 'keychain', label: '系统钥匙串', state: 'pass', detail: '已绑定' },
            { checkId: 'cloud', label: '云端目录连通性', state: 'pass', detail: '正常' },
            { checkId: 'calc', label: '离线核算引擎', state: 'pass', detail: '四大核算器就绪' },
          ],
        })
      }

      if (path === '/.sage/state') {
        const envelope = buildDesktopStateEnvelope({ urlState, streamingSettled, customMessages, resolvedApprovals, resolvedAcceptances })
        if (customMessages.length === 0 && (urlState.d4Scene === 'a08g' || urlState.d4Scene === 'a08h')) {
          const d4 = buildD4ScenarioWireState(urlState.d4Scene)
          const ch = isRecord(envelope.sessionChannel) ? envelope.sessionChannel : {}
          envelope.sessionChannel = {
            ...ch,
            sessionId: `session:d4-${urlState.d4Scene}`,
            execution: d4.execution,
            lastTurnEnd: d4.lastTurnEnd,
            streamBroken: d4.streamBroken,
            reply: { text: d4.transcript.at(-1)?.text ?? '', endKind: 'completed', failed: false, actions: ['copy', 'quote'] },
            transcript: d4.transcript,
            turns: d4.turns,
            records: d4.transcript.length,
          }
          envelope.toolResults = d4.toolResults
          envelope.sessionApprovals = d4.sessionApprovals
        }
        return jsonResponse(envelope)
      }

      if (path === '/.sage/session/stream') {
        const promptCopy = pendingPrompt
        if (promptCopy === null && (urlState.d4Scene === 'a08g' || urlState.d4Scene === 'a08h')) {
          streamingSettled = true
          return createD4ScenarioSseResponse(urlState.d4Scene)
        }
        return createScenarioSseResponse(
          urlState.scenario,
          init.signal,
          promptCopy ?? undefined,
          () => {
            streamingSettled = true
            if (promptCopy !== null) {
              customMessages = [
                ...customMessages,
                {
                  role: 'assistant',
                  text: `已收到指令：「${promptCopy.trim().slice(0, 80)}」。\n\n本条为本地众测工作台同构流式回放响应，所有依据仅来自当前已验证上下文。`,
                },
              ]
              pendingPrompt = null
            }
          },
        )
      }

      if (path === '/.sage/session/send') {
        const text = typeof body?.text === 'string' ? body.text : '继续'
        pendingPrompt = text
        streamingSettled = false
        customMessages = [...customMessages, { role: 'user', text }]
        return jsonResponse({
          state: 'accepted',
          sessionId: `session:${urlState.scenario}`,
          requestId: `req-wh-${String(Date.now())}`,
          mode: body?.mode === 'steer' ? 'steer' : 'queue',
        })
      }

      if (path === '/.sage/session/suggestions') {
        if (urlState.d4Scene === 'a08g' || urlState.d4Scene === 'a08h') {
          return jsonResponse({ state: 'read', items: buildD4ScenarioWireState(urlState.d4Scene).suggestions })
        }
        const scenario = buildScenarioWireState(urlState.scenario, true)
        return jsonResponse({ state: 'read', items: scenario.suggestions })
      }

      if (path === '/.sage/actions/prepare') {
        const biz = isRecord(body?.businessAction) ? body.businessAction : {}
        return jsonResponse({
          state: 'prepared',
          card: { requestId: `req-prep-${String(biz.actionId ?? '01')}` },
        })
      }

      if (path === '/.sage/credentials') {
        return jsonResponse({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: urlState.scenario !== '03b-credential-guide', source: urlState.scenario === '03b-credential-guide' ? null : 'file', writable: true }],
        })
      }

      if (path === '/.sage/model-config') {
        const action = body?.action
        if (action === 'list') {
          return jsonResponse({
            state: 'read',
            namespaceRevision: 1,
            routes: [{
              route: 'deepseek-official',
              displayName: 'DeepSeek 官方模型通道',
              api: 'openai-completions',
              baseURL: null,
              catalog: true,
              modelCount: 2,
              modelIds: ['deepseek-chat', 'deepseek-reasoner'],
              credential: { name: 'DEEPSEEK_API_KEY', configured: true },
              test: { state: 'ok', latencyMs: 120, testedAt: FIXED_HARNESS_ISO, current: true },
            }],
          })
        }
        if (action === 'catalog') {
          return jsonResponse({
            state: 'catalog',
            catalog: {
              default: { provider: 'deepseek-official', model: 'deepseek-chat' },
              groups: [{
                id: 'deepseek-official',
                name: 'DeepSeek 官方',
                models: [
                  { id: 'deepseek-chat', name: 'DeepSeek Chat' },
                  { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
                ],
              }],
              failures: [],
            },
          })
        }
        if (action === 'providers') return jsonResponse({ state: 'read', providers: [] })
        return jsonResponse({ state: 'saved' })
      }

      if (path === '/.sage/extensions/mcp') {
        if (init.method === 'GET') {
          return jsonResponse({
            state: 'read',
            mountNote: '已读取 2 项外部连接配置',
            servers: [
              {
                id: 'mcp-de-store',
                serverName: 'amz-de-store',
                displayName: 'Amazon 德国店铺授权连接器',
                connectionId: '11111111-1111-4111-8111-111111111111',
                connectorType: 'amazon-sp-api',
                accountId: 'de-3021',
                verifiedAccountSummary: 'DE-Storefront #3021',
                systemCategory: '电商平台',
                configState: 'pending_restart',
                runtimeState: 'running_legacy_config',
                authState: 'authorized',
                permissionTier: 'draft_write',
                boundKnowledgeBaseIds: ['kb-ext-de'],
                affectedExpertIds: ['amazon-ops'],
                affectedWorkflowSlugs: ['user-sentiment-analysis'],
                transport: 'streamable-http',
                state: 'mounted',
                tools: ['list_orders', 'read_reviews', 'create_listing_draft'],
              },
              {
                id: 'mcp-feishu-alerts',
                serverName: 'feishu-alerts',
                displayName: '飞书告警通道',
                connectionId: '22222222-2222-4222-8222-222222222222',
                connectorType: 'feishu',
                verifiedAccountSummary: null,
                systemCategory: '社媒与消息',
                configState: 'saved',
                runtimeState: 'unavailable',
                authState: 'reauth_required',
                permissionTier: 'read_only',
                boundKnowledgeBaseIds: [],
                affectedExpertIds: [],
                affectedWorkflowSlugs: [],
                transport: 'streamable-http',
                state: 'saved',
                tools: ['send_group_notice'],
              },
            ],
          })
        }
        return jsonResponse({ state: 'saved' })
      }

      if (path === '/.sage/extensions') {
        if (urlState.scenario === 'm5-a14b-ext-read-failed') {
          return jsonResponse(M5_EXTENSIONS_UNAVAILABLE_RESPONSE, 503)
        }
        if (urlState.scenario === 'm5-a14c-ext-refresh-failed') {
          m5ExtReadCount += 1
          return m5ExtReadCount === 1
            ? jsonResponse(M5_EXTENSIONS_CACHED_RESPONSE)
            : jsonResponse(M5_EXTENSIONS_UNAVAILABLE_RESPONSE, 503)
        }
        if (urlState.scenario === 'm5-a16b-uninstall-impact'
          || urlState.scenario === 'm61-a14-ext-plugins'
          || urlState.scenario === 'm61-a16-ext-plugin-drawer'
          || urlState.scenario === 'm61-98-e2-dark-plugin-drawer') {
          return jsonResponse(M5_EXTENSIONS_CACHED_RESPONSE)
        }
        const omitBrowserSkill = urlState.scenario === 'm5-a20b-market-install-toast'
          || urlState.scenario === 'm5-a21b-drawer-install-inline'
          || urlState.scenario === 'm61-a20-ext-market-plugins'
          || urlState.scenario === 'm61-a21-ext-market-drawer'
        return jsonResponse({
          state: 'read',
          capturedAt: FIXED_HARNESS_ISO,
          entries: {
            plugins: {
              state: 'read',
              items: omitBrowserSkill
                ? []
                : [{ id: 'browser-skill', displayName: '网页只读巡检套件', version: '1.2.0', origin: 'user' }],
            },
            skills: { state: 'read', items: [] },
            connectors: { state: 'read', items: [] },
            agents: { state: 'read', items: [] },
          },
          runtime: { state: 'read', entries: [] },
        })
      }

      if (path === '/.sage/extensions/install') {
        if (init.method === 'GET') {
          if (urlState.scenario === 'm5-a20b-market-install-toast') {
            return jsonResponse(M5_MARKET_INSTALL_FAILED_STATUS)
          }
          return jsonResponse(
            urlState.scenario === 'm5-a14c-ext-refresh-failed'
              || urlState.scenario === 'm5-a16b-uninstall-impact'
              || urlState.scenario === 'm61-a14-ext-plugins'
              || urlState.scenario === 'm61-a16-ext-plugin-drawer'
              || urlState.scenario === 'm61-98-e2-dark-plugin-drawer'
              ? M5_EXTENSIONS_INSTALL_STATUS
              : { state: 'read', job: null, installs: [] },
          )
        }
        if (urlState.scenario === 'm5-a16b-uninstall-impact' && body?.action === 'uninstall') {
          return jsonResponse({
            state: 'partial_success',
            code: 'partial-uninstall',
            operationSteps: [
              { operationId: 'op-m5-a16b', stepKey: 'verify_runtime', state: 'succeeded', retryableSingleStep: false, retainedObjectSummary: '已停用运行挂载' },
              { operationId: 'op-m5-a16b', stepKey: 'register_kb', state: 'failed', retryableSingleStep: true, reasonCode: 'kb-unbind-timeout' },
              { operationId: 'op-m5-a16b', stepKey: 'bind_expert', state: 'unknown_timeout', retryableSingleStep: false, reasonCode: 'timeout' },
            ],
          })
        }
        if (urlState.scenario === 'm5-a20b-market-install-toast' || urlState.scenario === 'm5-a21b-drawer-install-inline') {
          return jsonResponse({ state: 'refused', code: 'plugin-install-unavailable' })
        }
        return jsonResponse({ state: 'saved' })
      }

      if (path === '/.sage/extensions/catalog') {
        if (url.searchParams.get('v') === '2') {
          const isFiveOfficial = urlState.scenario === 'm61-a20-ext-market-plugins'
            || urlState.scenario === 'm61-a21-ext-market-drawer'
          if (url.searchParams.get('mode') === 'sources') {
            return jsonResponse(isFiveOfficial ? M61_MARKET_V2_5_OFFICIAL_SOURCES : M5_MARKET_V2_SOURCES)
          }
          if (urlState.scenario === 'm5-a01p-market-prelaunch') {
            return jsonResponse({ ...M5_MARKET_V2_PLUGIN_PAGE, items: [], total: 0 })
          }
          return jsonResponse(isFiveOfficial ? M61_MARKET_V2_5_OFFICIAL_PLUGIN_PAGE : M5_MARKET_V2_PLUGIN_PAGE)
        }
        return jsonResponse({
          state: 'read',
          capturedAt: FIXED_HARNESS_ISO,
          query: url.searchParams.get('q') ?? '',
          total: 0,
          items: [],
        })
      }

      if (path === '/.sage/cloud-commerce') {
        if (init.method === 'GET') {
          const resource = url.searchParams.get('resource')
          const rawCode = (url.searchParams.get('code') ?? 'AP-20261219-DEMO1').trim().toUpperCase()
          const code = ACCESS_PLAN_CODE_RE.test(rawCode) ? rawCode : 'AP-20261219-DEMO1'
          if (resource === 'store-access-plan-pending') {
            return jsonResponse(
              urlState.scenario === 'a20c-store-access-plan'
                ? createDemoAccessPlanPending('AP-20261219-DEMO1')
                : { state: 'read', pending: null },
            )
          }
          if (resource === 'store-access-plan-preview') return jsonResponse(createDemoAccessPlanPreview(code))
          if (resource === 'store-access-plan-receipts') return jsonResponse(createDemoAccessPlanReceipts(mountedPlan?.planCode ?? code))
          if (resource === 'knowledge-resource-tree') {
            return jsonResponse({
              state: 'read',
              nodes: [
                { externalId: 'de-voc-bucket', label: 'DE 站点售后文档桶', isDynamicContainer: true },
                { externalId: 'eu-compliance-folder', label: '欧盟法规与 EPR 文件夹', isDynamicContainer: false },
              ],
            })
          }
          if (resource === 'account') return jsonResponse({ state: 'read', data: { id: 'acct-demo-01', displayName: '示例卖家账户', email: 'seller@example.invalid' } })
          if (resource === 'usage-ledger') return jsonResponse({ state: 'read', data: U3_LEDGER_FIXTURE })
          if (resource === 'store-runs') return jsonResponse({ state: 'read', data: [] })
          return jsonResponse({ state: 'read', data: null })
        }
        const action = typeof body?.action === 'string' ? body.action : ''
        if (action === 'store-access-plan-confirm') {
          const code = typeof body?.code === 'string' && ACCESS_PLAN_CODE_RE.test(body.code) ? body.code : 'AP-20261219-DEMO1'
          mountedPlan = createDemoAccessPlanConfirm(code, body?.retainSafeComponents !== false)
          return jsonResponse(mountedPlan)
        }
        if (action === 'store-access-plan-receipt-flush') {
          const code = typeof body?.code === 'string' ? body.code : 'AP-20261219-DEMO1'
          return jsonResponse(createDemoAccessPlanReceipts(code))
        }
        if (action === 'knowledge-validate-range') {
          const refs = Array.isArray(body?.containerRefs) ? body.containerRefs : []
          return jsonResponse({ validationState: refs.length > 0 ? 'verified' : 'pending' })
        }
        if (action === 'operation-retry' || action === 'operation-reconcile') {
          return jsonResponse({
            operationSteps: [
              { operationId: typeof body?.operationId === 'string' ? body.operationId : 'op-m5-a16b', stepKey: 'verify_runtime', state: 'succeeded', retryableSingleStep: false },
              { operationId: typeof body?.operationId === 'string' ? body.operationId : 'op-m5-a16b', stepKey: 'register_kb', state: 'succeeded', retryableSingleStep: false },
              { operationId: typeof body?.operationId === 'string' ? body.operationId : 'op-m5-a16b', stepKey: 'bind_expert', state: 'succeeded', retryableSingleStep: false },
            ],
          })
        }
        if (action === 'open-website') {
          return jsonResponse({ state: 'opened', url: 'https://sagegogo.com/pages/billing.html#credits' })
        }
        if (action === 'store-upload-file' && body?.purpose === 'appeal') {
          const filename = typeof body?.filename === 'string' ? body.filename : 'appeal-proof.png'
          return jsonResponse({
            state: 'read',
            data: { id: `att-appeal-${String(Date.now())}`, filename, size: 128000, content_type: 'image/png', expires_at: FIXED_HARNESS_ISO },
          })
        }
        if (action === 'store-appeal-supplement' || action === 'store-retry') {
          return jsonResponse({
            state: 'read',
            data: {
              run_id: typeof body?.runId === 'string' ? body.runId : 'run-u3-demo',
              state: action === 'store-retry' ? 'running' : 'delivered',
              sample_size: null,
              sample_tier: null,
              failure_code: '',
              charged: 40,
              beta: false,
              appeal_deadline: null,
              deliverables: [],
            },
          })
        }
        return jsonResponse({ state: 'read', data: {} })
      }

      if (path === '/.sage/session/history') {
        if (body?.action === 'sub-runs') return jsonResponse(H2_SUBRUNS_FIXTURE)
        return jsonResponse({ state: 'read', runs: [], anchors: [], hasMore: false })
      }

      if (path === '/.sage/session/stop') {
        return jsonResponse({ state: 'stopped', code: null, paused: false, drained: [], consumed: [], dispatched: [] })
      }

      if (path === '/.sage/session/approval-answer') {
        if (typeof body?.requestId === 'string' && body.requestId !== '') {
          resolvedApprovals.add(body.requestId)
        }
        return jsonResponse({ state: 'recorded', ok: true, code: null, receiptState: 'accepted' })
      }

      if (path === '/.sage/excel-diff') {
        const activeReview = urlState.scenario === 'm5-55b-excel-diff-5col' ? M5_EXCEL_DIFF_REVIEW_FIXTURE : H2_EXCEL_DIFF_REVIEW_FIXTURE
        const action = typeof body?.action === 'string' ? body.action : 'read'
        if (action === 'open' || action === 'open-artifact') {
          return jsonResponse({ state: 'opened', review: activeReview })
        }
        if (action === 'discard') return jsonResponse({ state: 'discarded' })
        return jsonResponse({ state: 'read', review: activeReview })
      }

      if (path === '/.sage/artifacts/versions' && url.searchParams.get('scope') === 'all') {
        return jsonResponse(M5_ALL_ARTIFACTS_FIXTURE)
      }

      if (path === '/.sage/knowledge/graph') {
        return jsonResponse(M5_KNOWLEDGE_GRAPH_FIXTURE)
      }

      if (path === '/.sage/knowledge/bases' && body?.kind === 'workspace-lock') {
        const op = typeof body.op === 'string' ? body.op : 'read'
        const locked = op === 'lock'
        return jsonResponse({
          state: 'saved',
          baseId: 'workspace-lock',
          savedAt: FIXED_HARNESS_ISO,
          workspaceLock: {
            locked,
            reason: locked ? (typeof body.reason === 'string' ? body.reason : 'manual') : null,
            lockedAt: locked ? FIXED_HARNESS_ISO : null,
            hasPassphrase: false,
          },
        })
      }

      if (path === '/.sage/acceptance/decide') {
        if (typeof body?.matterRef === 'string' && body.matterRef !== '') {
          resolvedAcceptances.add(body.matterRef)
        }
        return jsonResponse({
          state: 'saved',
          decision: { outcome: body?.outcome === 'returned' ? 'returned' : 'accepted' },
          lock: { lockedAt: FIXED_HARNESS_ISO },
        })
      }

      if (path === '/.sage/excel-diff/confirm') {
        return jsonResponse({
          state: 'written',
          receiptRef: 'xlsx-h2-rcpt-01',
          revisionId: 'rev-h2-55b-01',
          draftSha256: H2_EXCEL_DIFF_REVIEW_FIXTURE.draftSha256,
          writtenAt: FIXED_HARNESS_ISO,
          ledger: 'recorded',
        })
      }

      if (path === '/.sage/workspace/files/candidates') {
        return jsonResponse(H2_WORKSPACE_FILES_FIXTURE)
      }

      if (path === '/.sage/edit-drafts/diff') {
        return jsonResponse(H2_EDIT_DRAFT_DIFF_FIXTURE)
      }

      if (path === '/.sage/edit-drafts/writeback') {
        return jsonResponse({
          state: 'undone',
          draftId: typeof body?.draftId === 'string' ? body.draftId : 'draft-h2-16c-1',
          receiptRef: 'undo-h2-rcpt-01',
        })
      }

      if (path === '/.sage/inbox/channels') {
        return jsonResponse(H2_INBOX_CHANNELS_FIXTURE)
      }

      if (path === '/.sage/inbox/messages') {
        return jsonResponse(H2_INBOX_MESSAGES_FIXTURE)
      }

      if (path === '/.sage/external-link') {
        return jsonResponse({
          state: 'ready',
          url: typeof body?.url === 'string' && body.url.trim() !== '' ? body.url : 'https://www.amazon.de/dp/SYN0000101',
          title: 'SYN0000101 德国站商品详情页',
          width: 420,
          height: 300,
          byteLength: 18420,
          capturedAt: FIXED_HARNESS_ISO,
          excerpt: '<untrusted_reference source="companion-browser" url="https://www.amazon.de/dp/SYN0000101">SYN0000101 德国站现价 €31.90</untrusted_reference>',
        })
      }

      return jsonResponse({ state: 'read', ok: true, code: null, items: [], entries: [] })
    },
  }
}
