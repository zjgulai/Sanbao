/** Wave D8.5: 6 new App端 Stitch V2 screen presets (03d / A08g / A08h / 70b / 69b / 101b; 83b already registered). */
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { SettingsPane } from '../product/app/desktop/settings/settings-view.js'
import { buildD4ScenarioWireState } from './harness-d4-scenarios.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'
import { buildH2ScenarioWireState } from './harness-scenario-presets-h2.js'
import { buildM4ScenarioWireState } from './harness-scenario-presets-m4.js'

export type D85ScenarioId =
  | '03d-local-byok-activation'
  | 'a08g-multimodal-stage'
  | 'a08h-visual-clarify-draft'
  | 'd85-70b-add-model-modal'
  | 'd85-69b-workspace-lockscreen'
  | 'd85-101b-narrow-1024-dual-stage'

const D85_DEFS: ReadonlyArray<readonly [D85ScenarioId, string, Page, string]> = [
  ['03d-local-byok-activation', 'D85 · 03d 首页本机密钥直连与未关联官网激活态', '新任务', '本机密钥直连首页与未关联官网计费账户引导态'],
  ['a08g-multimodal-stage', 'D85 · A08g 多模态图表、宽表与代码块舞台', '新任务', '折线图、瀑布图、5 列盈利宽表与公式/代码渲染'],
  ['a08h-visual-clarify-draft', 'D85 · A08h 视觉标注对比、澄清卡与草稿卡', '新任务', '主图合规标注框、前后对比滑杆、澄清与可编辑草稿'],
  ['d85-70b-add-model-modal', 'D85 · 70b 设置 › 添加模型凭证弹窗', '账号与设置', '520px S4 居中弹窗、本机钥匙串提示与测试连接'],
  ['d85-69b-workspace-lockscreen', 'D85 · 69b 工作区安全锁屏模态（z-80）', '账号与设置', '不可 Esc 退出的 440px z-80 安全锁屏模态'],
  ['d85-101b-narrow-1024-dual-stage', 'D85 · 101b 窄窗口 1024 双舞台展开态', '新任务', '1024×900 下 52+412+560 紧凑双舞台与单行输入栏'],
]

export const D85_SCENARIO_IDS: readonly D85ScenarioId[] = D85_DEFS.map((row) => row[0])

export const D85_SCENARIO_DEFAULT_PAGE: Readonly<Record<D85ScenarioId, Page>> = Object.fromEntries(
  D85_DEFS.map(([id, , page]) => [id, page]),
) as Record<D85ScenarioId, Page>

export const D85_SETTINGS_INITIAL_PANE: Readonly<Partial<Record<D85ScenarioId, SettingsPane>>> = {
  'd85-70b-add-model-modal': 'models',
  'd85-69b-workspace-lockscreen': 'security',
}

export const D85_SCENARIO_META: ReadonlyArray<{
  readonly id: D85ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = D85_DEFS.map(([id, label, defaultPage, summary]) => ({ id, label, defaultPage, summary }))

export const D85_STREAM_FRAMES: Readonly<Record<D85ScenarioId, readonly Record<string, unknown>[]>> = Object.fromEntries(
  D85_SCENARIO_IDS.map((id) => [id, [{ text: `已加载场景 ${id}。` }]]),
) as unknown as Record<D85ScenarioId, readonly Record<string, unknown>[]>

const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export function buildD85ScenarioWireState(
  scenarioId: D85ScenarioId,
  streamingSettled: boolean,
): HarnessScenarioWireOverrides {
  switch (scenarioId) {
    case '03d-local-byok-activation':
      return {
        execution: 'idle',
        lastTurnEnd: null,
        streamBroken: false,
        transcript: [],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        billingAccounts: {
          state: 'read',
          syncState: 'auth_error',
          reasonCode: 'account_not_linked',
          activeBillingAccountId: null,
          accounts: [],
          lastSyncedAt: '2026-12-28T00:00:00.000Z',
        },
        suggestions: ['配置本机模型密钥', '关联官网账号激活云端工作流'],
      }
    case 'a08g-multimodal-stage':
      return buildD4ScenarioWireState('a08g')
    case 'a08h-visual-clarify-draft':
      return buildD4ScenarioWireState('a08h')
    case 'd85-70b-add-model-modal':
      return buildM4ScenarioWireState('m4-70-models')
    case 'd85-69b-workspace-lockscreen':
      return buildM4ScenarioWireState('m4-69-security')
    case 'd85-101b-narrow-1024-dual-stage':
      return buildH2ScenarioWireState('A11-companion-browser', streamingSettled) ?? buildD4ScenarioWireState('a08g')
  }
}
