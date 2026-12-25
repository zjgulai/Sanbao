import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type M2ScenarioId =
  | '03c-home-sage'
  | '68b-appearance-switched'
  | '25-updater-ready-account'
  | '25b-usage-context-popover'
  | '65-topup-credits-modal'
  | 'a13-context-warning-75'

export const M2_SCENARIO_IDS: readonly M2ScenarioId[] = [
  '03c-home-sage',
  '68b-appearance-switched',
  '25-updater-ready-account',
  '25b-usage-context-popover',
  '65-topup-credits-modal',
  'a13-context-warning-75',
]

export const M2_SCENARIO_META: ReadonlyArray<{
  readonly id: M2ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = [
  { id: '03c-home-sage', label: '28 · 03c 标准·稳重主题首页对照', defaultPage: '新任务', summary: '760px 居中主列 + 14px 卡片圆角对照态' },
  { id: '68b-appearance-switched', label: '29 · 68b 五主题横卡与切换回执', defaultPage: '账号与设置', summary: '840×70px 横卡单选、实时头像预览与即时生效回执条' },
  { id: '25-updater-ready-account', label: '30 · 25 顶栏更新已就绪与账号菜单', defaultPage: '新任务', summary: '更新已就绪胶囊四态重启确认浮层与左下角账号菜单' },
  { id: '25b-usage-context-popover', label: '31 · 25b 实时用量与上下文占用浮层', defaultPage: '新任务', summary: '无可见 token 字样的输入/输出/缓存读/上下文百分比浮层' },
  { id: '65-topup-credits-modal', label: '32 · 65 用量账单与加购确认弹窗', defaultPage: '用量与账单', summary: 'A13 计费主体 + 460px 加购 credits 官网跳转确认窗' },
  { id: 'a13-context-warning-75', label: '33 · A13 上下文 75% 琥珀预警联动', defaultPage: '新任务', summary: '会话上下文占用 78% 触发顶栏下方琥珀色压缩提醒条' },
]

export const M2_SCENARIO_DEFAULT_PAGE: Readonly<Record<M2ScenarioId, Page>> = {
  '03c-home-sage': '新任务',
  '68b-appearance-switched': '账号与设置',
  '25-updater-ready-account': '新任务',
  '25b-usage-context-popover': '新任务',
  '65-topup-credits-modal': '用量与账单',
  'a13-context-warning-75': '新任务',
}

export const M2_STREAM_FRAMES: Readonly<Record<M2ScenarioId, readonly Record<string, unknown>[]>> = {
  '03c-home-sage': [{ text: '首页对照主题已加载。' }],
  '68b-appearance-switched': [{ text: '外观与语言设置已加载。' }],
  '25-updater-ready-account': [{ text: '顶栏更新已就绪，点击胶囊可确认重启。' }],
  '25b-usage-context-popover': [{ text: '已上报当前会话上下文与用量统计。' }],
  '65-topup-credits-modal': [{ text: '已读取本期额度与资源包余额。' }],
  'a13-context-warning-75': [{ text: '当前会话上下文占用已达到 78%，请及时压缩历史或新开任务。' }],
}

const AT_1 = '2026-12-20T05:00:00.000Z'
const AT_2 = '2026-12-20T05:00:04.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

const M2_MONITOR_USAGE = {
  uncachedInputTokens: 4280,
  outputTokens: 1120,
  cacheReadTokens: 18600,
  cacheWriteTokens: 640,
  at: AT_2,
}

const M2_CONTEXT_USAGE = {
  systemTokens: 14000,
  toolsTokens: 12000,
  messageTokens: 52000,
  at: AT_2,
}

export function buildM2ScenarioWireState(scenarioId: M2ScenarioId): HarnessScenarioWireOverrides {
  if (scenarioId === 'a13-context-warning-75' || scenarioId === '25b-usage-context-popover' || scenarioId === '25-updater-ready-account') {
    const isWarn = scenarioId === 'a13-context-warning-75'
    return {
      execution: 'idle',
      lastTurnEnd: 'completed',
      streamBroken: false,
      transcript: [
        { role: 'user', text: '汇总德国站近 90 天退货原因并输出改进方案。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-m2-u1' },
        {
          role: 'assistant',
          text: isWarn
            ? '已完成退货归因摘要。当前会话上下文已占用 **78%**，建议压缩历史摘要或开启新任务继续追踪。'
            : '已完成德国站退货归因与优先级排序。右侧轨道可随时查看运行进度与交付物。',
          source: 'history',
          at: AT_2,
          attachments: [],
        },
      ],
      turns: [{
        runSeq: 1,
        turn: 1,
        startedAt: 1766206800000,
        endedAt: 1766206804000,
        endKind: 'completed',
        endError: null,
        partsTruncated: false,
        parts: [
          { kind: 'user', requestId: 'req-m2-u1', text: '汇总德国站近 90 天退货原因并输出改进方案。', files: [], seq: 1 },
          { kind: 'text', turn: 1, step: 1, text: isWarn ? '已完成退货归因摘要，上下文占用 78%。' : '已完成德国站退货归因与优先级排序。', interrupted: false, seq: 2 },
        ],
      }],
      toolResults: { state: 'read', results: [] },
      sessionApprovals: EMPTY_APPROVALS,
      usage: {
        state: 'read',
        plan: { remaining: 6820, total: 8000 },
        resources: { remaining: 240, total: 500 },
        readAt: AT_2,
      },
      usageTokens: {
        state: 'read',
        pressureTokens: isWarn ? 78000 : 42000,
        contextWindow: 100000,
        usage: M2_MONITOR_USAGE,
        contextUsage: M2_CONTEXT_USAGE,
        readAt: AT_2,
      },
      suggestions: ['压缩历史摘要并新开任务', '导出退货原因核验表'],
    }
  }

  return {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    transcript: [],
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    usage: {
      state: 'read',
      plan: { remaining: 35, total: 1000 },
      resources: { remaining: 120, total: 500 },
      readAt: AT_2,
    },
    usageTokens: {
      state: 'read',
      pressureTokens: 82000,
      contextWindow: 100000,
      usage: M2_MONITOR_USAGE,
      contextUsage: M2_CONTEXT_USAGE,
      readAt: AT_2,
    },
    suggestions: ['生成本周 Amazon 经营周报'],
  }
}
