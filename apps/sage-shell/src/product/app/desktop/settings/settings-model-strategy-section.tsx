import { useEffect, useState, type ReactNode } from 'react'

import {
  STAGE_MODEL_KEYS,
  type ModelRoutingStrategy,
  type StageModelKey,
} from '../../../../appservice/contracts.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import type { ModelRouteRead } from './model-routes.js'
import type { SettingsController } from './settings-controller.js'

const PRIMARY_STRATEGY_CARDS: readonly {
  readonly id: ModelRoutingStrategy
  readonly title: string
  readonly badge?: string
  readonly description: string
}[] = [
  {
    id: 'balanced',
    title: '平衡路由 · 推荐',
    description: '日常问答用轻量模型，复杂调研自动切换深度推理。',
  },
  {
    id: 'deep',
    title: '深度优先',
    description: '优先调用旗舰推理模型，确保高复杂度研究质量。',
  },
]

const SECONDARY_STRATEGY_CARD: {
  readonly id: ModelRoutingStrategy
  readonly title: string
  readonly description: string
} = {
  id: 'fast',
  title: '极速省额',
  description: '优先使用低延迟模型，降低单次额度消耗。',
}

const STAGE_ROWS: readonly {
  readonly key: StageModelKey
  readonly title: string
  readonly note: string
}[] = [
  { key: 'primary', title: '主对话与任务拆解', note: '用于理解需求、拟定执行计划与结果汇总' },
  { key: 'deepAnalysis', title: '多专家深度分析', note: '用于竞品对比、法规核查与长文档交叉验证' },
  { key: 'structuredData', title: '结构化表格与代码清洗', note: '用于表格数据聚合、财务核算与指标生成' },
]

export function ModelStrategySection({
  settings,
  routes,
}: {
  readonly settings?: SettingsController
  readonly routes?: readonly ModelRouteRead[] | null
}): ReactNode {
  const [snap, setSnap] = useState(() => settings?.snapshot())
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (settings === undefined) return
    const unsub = settings.subscribe(setSnap)
    if (settings.snapshot().read.kind === 'unavailable') {
      void settings.refresh()
    }
    return unsub
  }, [settings])

  const readState = snap?.read.kind === 'read' ? snap.read.value : null
  const activeStrategy: ModelRoutingStrategy = readState?.uiSession?.modelRoutingStrategy ?? 'balanced'
  const stagePrefs: Readonly<Partial<Record<StageModelKey, string>>> = readState?.uiSession?.stageModelPrefs ?? {}
  const foldReplyProcess = readState?.general.foldReplyProcess ?? true

  const configuredOptions = (routes ?? []).flatMap((route) =>
    (route.modelIds ?? []).map((modelId) => {
      const value = `${route.route}/${modelId}`
      return { value, label: `${route.route} · ${modelId}` }
    }),
  )

  const saveStrategy = async (strategy: ModelRoutingStrategy): Promise<void> => {
    if (busy || settings?.saveUiSession === undefined) return
    setBusy(true)
    setNote('')
    const outcome = await settings.saveUiSession({ modelRoutingStrategy: strategy })
    setBusy(false)
    setNote(outcome.outcome === 'saved' ? '路由策略已保存。' : '路由策略保存未成功，请重试。')
  }

  const saveStageModel = async (stageKey: StageModelKey, value: string): Promise<void> => {
    if (busy || settings?.saveUiSession === undefined) return
    setBusy(true)
    setNote('')
    const nextPrefs: Record<StageModelKey, string> = {
      primary: stagePrefs.primary ?? '',
      deepAnalysis: stagePrefs.deepAnalysis ?? '',
      structuredData: stagePrefs.structuredData ?? '',
      [stageKey]: value,
    }
    const outcome = await settings.saveUiSession({ stageModelPrefs: nextPrefs })
    setBusy(false)
    setNote(outcome.outcome === 'saved' ? '阶段模型偏好已保存。' : '阶段模型偏好保存未成功，请重试。')
  }

  const toggleFoldReply = async (checked: boolean): Promise<void> => {
    if (busy || settings?.saveGeneral === undefined) return
    setBusy(true)
    setNote('')
    const outcome = await settings.saveGeneral({ foldReplyProcess: checked })
    setBusy(false)
    setNote(outcome.outcome === 'saved' ? '推理展示偏好已保存。' : '推理展示偏好保存未成功，请重试。')
  }

  const canSaveSession = settings?.saveUiSession !== undefined && !busy
  const canSaveGeneral = settings?.saveGeneral !== undefined && !busy

  return (
    <>
      <section className="settings-observed-group settings-observed-card d7-card" aria-label="默认路由策略">
        <div className="models-section-head">
          <h3>默认路由策略</h3>
          <span className="usage-kpi-sub">本机调度偏好</span>
        </div>
        <div role="radiogroup" aria-label="默认路由策略选择">
          <div className="d7-sg">
            {PRIMARY_STRATEGY_CARDS.map((card) => {
              const selected = activeStrategy === card.id
              return (
                <button
                  key={card.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`settings-strategy-card d7-sc${selected ? ' is-selected' : ''}`}
                  disabled={!canSaveSession}
                  onClick={() => { void saveStrategy(card.id) }}
                >
                  <div className="models-section-head">
                    <strong>{card.title}</strong>
                    <StatusDot tone={selected ? 'success' : 'neutral'} label={selected ? '当前使用' : '切换'} />
                  </div>
                  <small>{card.description}</small>
                </button>
              )
            })}
          </div>
          <div className="d7-sr">
            <button
              type="button"
              role="radio"
              aria-checked={activeStrategy === SECONDARY_STRATEGY_CARD.id}
              className={`settings-strategy-card d7-sc2${activeStrategy === SECONDARY_STRATEGY_CARD.id ? ' is-selected' : ''}`}
              disabled={!canSaveSession}
              onClick={() => { void saveStrategy(SECONDARY_STRATEGY_CARD.id) }}
            >
              <span className="d7-sc2c">
                <strong>{SECONDARY_STRATEGY_CARD.title}</strong>
                <small>{SECONDARY_STRATEGY_CARD.description}</small>
              </span>
              <StatusDot
                tone={activeStrategy === SECONDARY_STRATEGY_CARD.id ? 'success' : 'neutral'}
                label={activeStrategy === SECONDARY_STRATEGY_CARD.id ? '当前使用' : '备选'}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="settings-observed-group settings-observed-card" aria-label="按任务阶段分配模型">
        <div className="models-section-head">
          <h3>按任务阶段分配模型</h3>
          <span className="usage-kpi-sub">仅从已配置本机路由选取</span>
        </div>
        <ul>
          {STAGE_ROWS.map((row) => {
            const current = stagePrefs[row.key] ?? ''
            const hasOption = current === '' || configuredOptions.some((opt) => opt.value === current)
            return (
              <li key={row.key} className="settings-observed-row">
                <span className="settings-row-text">
                  <strong>{row.title}</strong>
                  <small>{row.note}</small>
                </span>
                <select
                  aria-label={`${row.title} 模型`}
                  value={current}
                  disabled={!canSaveSession}
                  onChange={(event) => { void saveStageModel(row.key, event.currentTarget.value) }}
                >
                  <option value="">跟随默认模型</option>
                  {configuredOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                  {!hasOption ? <option value={current}>{current}</option> : null}
                </select>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="settings-observed-group settings-observed-card" aria-label="推理展示与数据隐私">
        <div className="models-section-head">
          <h3>推理展示与数据隐私</h3>
        </div>
        <ul>
          <li className="settings-observed-row">
            <span className="settings-row-text">
              <strong>在会话中折叠推理过程摘要</strong>
              <small>默认折叠显示专家的检索与推演步骤，可随时展开核对。</small>
            </span>
            <input
              type="checkbox"
              className="sg-toggle-input"
              aria-label="在会话中折叠推理过程摘要"
              checked={foldReplyProcess}
              disabled={!canSaveGeneral}
              onChange={(event) => { void toggleFoldReply(event.currentTarget.checked) }}
            />
          </li>
          <li className="settings-observed-row">
            <span className="settings-row-text">
              <strong>禁止将业务对话与知识资料用于模型训练</strong>
              <small>模型调用与知识库检索走直连通道，凭证与资料不出本地数据根控制域。</small>
            </span>
            <div className="ds1-banner-actions">
              <span className="settings-policy-badge">企业策略已锁定</span>
              <button
                type="button"
                role="switch"
                aria-label="禁止将业务对话与知识资料用于模型训练"
                aria-checked="true"
                disabled
                className="switch-pill active ds1-solid-disabled"
                title="企业安全策略强制锁定开启，禁止更改"
              />
            </div>
          </li>
        </ul>
        {settings === undefined
          ? <p className="settings-observed-note">当前仅展示，连接本机设置服务后可保存路由策略与阶段模型。</p>
          : null}
        {note !== '' ? <p className="settings-observed-note" role="status">{note}</p> : null}
      </section>
    </>
  )
}

export { STAGE_MODEL_KEYS }
