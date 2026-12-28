import type { Page } from '../product/app/desktop/desktop-home-content.js'
import { buildPresetScenarioWireState, type HarnessScenarioWireOverrides } from './harness-scenario-presets.js'
import {
  buildH1ScenarioWireState,
  H1_SCENARIO_META,
  H1_STREAM_FRAMES,
} from './harness-scenario-presets-h1.js'
import {
  buildH2ScenarioWireState,
  H2_SCENARIO_META,
  H2_STREAM_FRAMES,
} from './harness-scenario-presets-h2.js'
import {
  buildM2ScenarioWireState,
  M2_SCENARIO_IDS,
  M2_SCENARIO_META,
  M2_STREAM_FRAMES,
  type M2ScenarioId,
} from './harness-scenario-presets-m2.js'
import {
  buildM3ScenarioWireState,
  M3_SCENARIO_IDS,
  M3_SCENARIO_META,
  M3_STREAM_FRAMES,
  type M3ScenarioId,
} from './harness-scenario-presets-m3.js'
import {
  buildM4ScenarioWireState,
  M4_SCENARIO_IDS,
  M4_SCENARIO_META,
  M4_STREAM_FRAMES,
  type M4ScenarioId,
} from './harness-scenario-presets-m4.js'
import {
  buildM5ScenarioWireState,
  M5_SCENARIO_IDS,
  M5_SCENARIO_META,
  M5_STREAM_FRAMES,
  type M5ScenarioId,
} from './harness-scenario-presets-m5.js'
import {
  buildM61ScenarioWireState,
  M61_SCENARIO_IDS,
  M61_SCENARIO_META,
  M61_STREAM_FRAMES,
  type M61ScenarioId,
} from './harness-scenario-presets-m61.js'
import {
  buildU3ScenarioWireState,
  U3_SCENARIO_IDS,
  U3_SCENARIO_META,
  U3_STREAM_FRAMES,
  type U3ScenarioId,
} from './harness-scenario-presets-u3.js'
import {
  buildD85ScenarioWireState,
  D85_SCENARIO_IDS,
  D85_SCENARIO_META,
  D85_STREAM_FRAMES,
  type D85ScenarioId,
} from './harness-scenario-presets-d85.js'
import type { HarnessScenarioId } from './url-state.js'

export interface HarnessScenarioMeta {
  readonly id: HarnessScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}

export const HARNESS_SCENARIOS: readonly HarnessScenarioMeta[] = [
  { id: 'streaming-chat', label: '01 · 流式对话与工具轨迹', defaultPage: '新任务', summary: 'SSE 增量推理、工具调用轨迹与建议气泡' },
  { id: 'action-dock-approval', label: '02 · 高危写两步审批', defaultPage: '新任务', summary: 'ActionDock 待核准高危写操作与范围授权' },
  { id: 'a05-quote-low-balance', label: '03 · A05 报价与低余额提示', defaultPage: '新任务', summary: '费用额度告警与方案报价确认卡' },
  { id: 'a08b-link-fuse-fallback', label: '04 · A08b 链接熔断与降级卡', defaultPage: '新任务', summary: 'app:// 恶意动作链接 AST 熔断 + fallback 折叠详情' },
  { id: 'a08c-missing-spend-roi-fuse', label: '05 · A08c 缺花费显「-」熔断 ROI', defaultPage: '新任务', summary: 'UI-T16 查算分离，adSpend 缺失严格显 -' },
  { id: 'a08d-market-insights-evidence', label: '06 · A08d 四级证据洞察', defaultPage: '新任务', summary: 'UI-T17 四级证据隔离、N=x 与矛盾双栏对照' },
  { id: 's23-content-review-partial', label: '07 · 23 部分覆盖琥珀防误报', defaultPage: '新任务', summary: 'UI-T18 partial + no_known_risk 显「已检查范围内未发现」' },
  { id: 'a20c-store-access-plan', label: '08 · A20c Store 接入计划抽屉', defaultPage: '扩展', summary: '接入计划预览、四态回执与部分安全锁定' },
  { id: 's83-honest-errors', label: '09 · 83 断连只读与异常诊断', defaultPage: '新任务', summary: 'streamBroken + replyError 诚实异常与可重试恢复' },
  ...H1_SCENARIO_META,
  ...H2_SCENARIO_META,
  ...M2_SCENARIO_META,
  ...M3_SCENARIO_META,
  ...M4_SCENARIO_META,
  ...M5_SCENARIO_META,
  ...M61_SCENARIO_META,
  ...U3_SCENARIO_META,
  ...D85_SCENARIO_META,
]

const STREAM_FRAMES_BY_SCENARIO: Readonly<Record<HarnessScenarioId, readonly Record<string, unknown>[]>> = {
  ...H1_STREAM_FRAMES,
  ...H2_STREAM_FRAMES,
  ...M2_STREAM_FRAMES,
  ...M3_STREAM_FRAMES,
  ...M4_STREAM_FRAMES,
  ...M5_STREAM_FRAMES,
  ...M61_STREAM_FRAMES,
  ...U3_STREAM_FRAMES,
  ...D85_STREAM_FRAMES,
  'streaming-chat': [
    { reasoning: '正在检索德国站点 90 天退货记录与头程材积基准，避免经验值估算。', block: 0 },
    { event: 'tool', callId: 'call-calc-01', name: 'gross_margin_breakeven_roas', state: 'running' },
    { text: '已核验 **SKU-DEMO-01**（德国站）实测口径：\n\n' },
    { event: 'tool', callId: 'call-calc-01', name: 'gross_margin_breakeven_roas', state: 'done' },
    { text: '- 净毛利率：**26.40%**\n- 保本 ROAS：**3.79**\n- 建议头程分摊：按实重与材积 `÷5000` 取大值计费。' },
  ],
  'action-dock-approval': [
    { event: 'attention', kind: 'approval', requestId: 'req-app-write-01' },
    { text: '已生成店铺商品描述调整草案，写回前需要你手动核准。' },
  ],
  'a05-quote-low-balance': [{ text: '方案估算与额度提示已就绪，请核对本次额度消耗。' }],
  'a08b-link-fuse-fallback': [
    { text: '点击以下未授权链接将被物理拦截：[执行高危动作](app://danger/exec)' },
  ],
  'a08c-missing-spend-roi-fuse': [{ text: '独立站 7 日诊断已生成；广告花费缺失项保持「-」。' }],
  'a08d-market-insights-evidence': [{ text: '已完成四级证据分层的市场洞察提取。' }],
  's23-content-review-partial': [{ text: '当前仅完成部分条目核验，请先复核覆盖范围与修订版本。' }],
  'a20c-store-access-plan': [{ text: '请在扩展市场抽屉核对接入方案并确认挂载。' }],
  's83-honest-errors': [{ text: '连接发生中断，请点击重试或查看只读快照。' }],
  '83b-first-day-empty': [{ text: '首日零数据四宫格空状态检验预设。' }],
}

export function createScenarioSseResponse(
  scenarioId: HarnessScenarioId,
  signal?: AbortSignal,
  customPrompt?: string,
  onStreamCompleted?: () => void,
): Response {
  const frames = customPrompt !== undefined && customPrompt.trim() !== ''
    ? [
        { reasoning: '正在基于当前工作区与只读知识依据整理回复。', block: 0 },
        { event: 'tool', callId: 'call-reply-01', name: 'workspace_read', state: 'running' },
        { text: `已收到指令：「${customPrompt.trim().slice(0, 80)}」。\n\n` },
        { event: 'tool', callId: 'call-reply-01', name: 'workspace_read', state: 'done' },
        { text: '本条为本地众测工作台同构流式回放响应，所有依据仅来自当前已验证上下文。' },
      ]
    : STREAM_FRAMES_BY_SCENARIO[scenarioId]

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let idx = 0
      let timer: ReturnType<typeof setTimeout> | null = null
      let closed = false

      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
      }

      const abortHandler = () => {
        closed = true
        cleanup()
        try {
          controller.close()
        } catch {
          // Stream may already be closed by consumer abort.
        }
      }
      signal?.addEventListener('abort', abortHandler, { once: true })

      const pump = () => {
        if (closed || signal?.aborted) {
          cleanup()
          return
        }
        const frame = frames[idx]
        if (frame === undefined) {
          closed = true
          cleanup()
          signal?.removeEventListener('abort', abortHandler)
          onStreamCompleted?.()
          controller.close()
          return
        }
        idx += 1
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`))
        timer = setTimeout(pump, 35)
      }
      timer = setTimeout(pump, 15)
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

export function buildScenarioWireState(
  scenarioId: HarnessScenarioId,
  streamingSettled: boolean,
  customMessages?: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[],
): HarnessScenarioWireOverrides {
  const at2 = '2026-12-19T00:01:04.000Z'
  if (customMessages !== undefined && customMessages.length > 0) {
    return {
      execution: streamingSettled ? 'idle' : 'executing',
      lastTurnEnd: streamingSettled ? 'completed' : null,
      streamBroken: false,
      transcript: customMessages.map((msg, idx) => ({
        role: msg.role,
        text: msg.text,
        source: 'history' as const,
        at: at2,
        attachments: [],
        ...(msg.role === 'user' ? { messageRef: `req-custom-${String(idx + 1)}` } : {}),
      })),
      turns: [],
      toolResults: { state: 'read', results: [] },
      sessionApprovals: { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null },
      suggestions: ['继续核对合规阈值', '导出只读摘要'],
    }
  }
  if ((M3_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildM3ScenarioWireState(scenarioId as M3ScenarioId)
  }
  if ((M4_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildM4ScenarioWireState(scenarioId as M4ScenarioId)
  }
  if ((M5_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildM5ScenarioWireState(scenarioId as M5ScenarioId)
  }
  if ((M61_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildM61ScenarioWireState(scenarioId as M61ScenarioId)
  }
  if ((U3_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildU3ScenarioWireState(scenarioId as U3ScenarioId)
  }
  if ((D85_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildD85ScenarioWireState(scenarioId as D85ScenarioId, streamingSettled)
  }
  if ((M2_SCENARIO_IDS as readonly string[]).includes(scenarioId)) {
    return buildM2ScenarioWireState(scenarioId as M2ScenarioId)
  }
  const h2 = buildH2ScenarioWireState(scenarioId, streamingSettled)
  if (h2 !== null) return h2
  const h1 = buildH1ScenarioWireState(scenarioId, streamingSettled)
  if (h1 !== null) return h1
  return buildPresetScenarioWireState(scenarioId, streamingSettled)
}
