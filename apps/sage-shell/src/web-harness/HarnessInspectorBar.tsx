import { useEffect, useState, type ReactNode } from 'react'

import { HarnessOnionSkinControls } from './HarnessOnionSkinOverlay.js'
import { HARNESS_SCENARIOS } from './harness-sse-scenarios.js'
import { areStitchBaselinesAvailable } from './stitch-v2-screens.js'
import {
  HARNESS_OFFLINE_LOCKED,
  HARNESS_PAGES,
  HARNESS_SCALE_OPTIONS,
  HARNESS_THEMES,
  HARNESS_VIEWPORTS,
  serializeHarnessUrlState,
  type HarnessColorMode,
  type HarnessMode,
  type HarnessScenarioId,
  type HarnessThemeStyle,
  type HarnessUrlState,
  type HarnessViewportPreset,
} from './url-state.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { SageTextScale } from '../appservice/contracts.js'

export interface HarnessInspectorBarProps {
  readonly state: HarnessUrlState
  readonly onChange: (patch: Partial<HarnessUrlState>) => void
  readonly onReplayScenario: () => void
  readonly blinking?: boolean
  readonly onBlinkChange?: (blinking: boolean) => void
}

export function HarnessInspectorBar({
  state,
  onChange,
  onReplayScenario,
  blinking = false,
  onBlinkChange,
}: HarnessInspectorBarProps): ReactNode {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => { setCopied(false) }, 1800)
    return () => { clearTimeout(timer) }
  }, [copied])

  if (state.hud === 'hidden') {
    return (
      <button
        type="button"
        className="sage-wh-restore-pill"
        aria-label="显示检视条"
        onClick={() => { onChange({ hud: 'open' }) }}
      >
        显示检视条
      </button>
    )
  }

  const copyReproUrl = () => {
    const url = typeof window === 'undefined'
      ? ''
      : serializeHarnessUrlState(state, window.location.href)
    if (url !== '' && typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      void navigator.clipboard.writeText(url).catch(() => undefined)
    }
    setCopied(true)
  }

  return (
    <header
      className="sage-wh-bar"
      role="region"
      aria-label="同构众测检视条"
      data-harness-bar="true"
      data-stitch-baselines={areStitchBaselinesAvailable() ? 'available' : 'absent'}
    >
      <span className="sage-wh-brand">Sage Web Workbench</span>

      <label className="sage-wh-group">
        <span className="sage-wh-label">主题</span>
        <select
          className="sage-wh-select"
          aria-label="切换主题风格"
          value={state.theme}
          onChange={(e) => { onChange({ theme: e.target.value as HarnessThemeStyle }) }}
        >
          {HARNESS_THEMES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>

      <div className="sage-wh-group" role="group" aria-label="切换明暗外观">
        <button
          type="button"
          className="sage-wh-btn"
          data-active={state.colorMode === 'light' ? 'true' : 'false'}
          onClick={() => { onChange({ colorMode: 'light' satisfies HarnessColorMode }) }}
        >
          浅色
        </button>
        <button
          type="button"
          className="sage-wh-btn"
          data-active={state.colorMode === 'dark' ? 'true' : 'false'}
          onClick={() => { onChange({ colorMode: 'dark' satisfies HarnessColorMode }) }}
        >
          深色
        </button>
      </div>

      <label className="sage-wh-group">
        <span className="sage-wh-label">字号</span>
        <select
          className="sage-wh-select"
          aria-label="切换动态字号"
          value={state.scale}
          onChange={(e) => { onChange({ scale: e.target.value as SageTextScale }) }}
        >
          {HARNESS_SCALE_OPTIONS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>

      <label className="sage-wh-group">
        <span className="sage-wh-label">视口</span>
        <select
          className="sage-wh-select"
          aria-label="切换视口断点"
          value={state.viewport}
          onChange={(e) => { onChange({ viewport: e.target.value as HarnessViewportPreset }) }}
        >
          {HARNESS_VIEWPORTS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>

      <label className="sage-wh-group">
        <span className="sage-wh-label">页面</span>
        <select
          className="sage-wh-select"
          aria-label="切换一级页面"
          value={state.page}
          onChange={(e) => { onChange({ page: e.target.value as Page }) }}
        >
          {HARNESS_PAGES.map((pageName) => (
            <option key={pageName} value={pageName}>{pageName}</option>
          ))}
        </select>
      </label>

      <label className="sage-wh-group">
        <span className="sage-wh-label">剧本</span>
        <select
          className="sage-wh-select"
          aria-label="切换测试剧本"
          value={state.scenario}
          onChange={(e) => {
            const nextScenario = e.target.value as HarnessScenarioId
            const meta = HARNESS_SCENARIOS.find((item) => item.id === nextScenario)
            onChange({
              scenario: nextScenario,
              ...(meta === undefined ? {} : { page: meta.defaultPage }),
            })
          }}
        >
          {HARNESS_SCENARIOS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>

      <div className="sage-wh-group" role="group" aria-label="剧本步进切换">
        <button
          type="button"
          className="sage-wh-btn"
          aria-label="上一个剧本"
          onClick={() => {
            const idx = HARNESS_SCENARIOS.findIndex((item) => item.id === state.scenario)
            const prevIdx = idx <= 0 ? HARNESS_SCENARIOS.length - 1 : idx - 1
            const prevMeta = HARNESS_SCENARIOS[prevIdx]
            if (prevMeta !== undefined) onChange({ scenario: prevMeta.id, page: prevMeta.defaultPage })
          }}
        >
          上一个剧本
        </button>
        <button
          type="button"
          className="sage-wh-btn"
          aria-label="下一个剧本"
          onClick={() => {
            const idx = HARNESS_SCENARIOS.findIndex((item) => item.id === state.scenario)
            const nextIdx = idx < 0 || idx >= HARNESS_SCENARIOS.length - 1 ? 0 : idx + 1
            const nextMeta = HARNESS_SCENARIOS[nextIdx]
            if (nextMeta !== undefined) onChange({ scenario: nextMeta.id, page: nextMeta.defaultPage })
          }}
        >
          下一个剧本
        </button>
      </div>

      {HARNESS_OFFLINE_LOCKED
        ? <span className="sage-wh-label" data-offline-locked="true">通道：离线锁死</span>
        : <label className="sage-wh-group">
            <span className="sage-wh-label">通道</span>
            <select
              className="sage-wh-select"
              aria-label="切换请求通道"
              value={state.mode}
              onChange={(e) => { onChange({ mode: e.target.value as HarnessMode }) }}
            >
              <option value="fixture">离线剧本</option>
              <option value="live">本地代理</option>
            </select>
          </label>}

      <HarnessOnionSkinControls
        state={state}
        onChange={onChange}
        blinking={blinking}
        onBlinkChange={onBlinkChange ?? (() => undefined)}
      />

      <span className="sage-wh-spacer" />

      <button type="button" className="sage-wh-btn" onClick={onReplayScenario}>
        重播流式对话
      </button>
      <button type="button" className="sage-wh-btn" onClick={copyReproUrl}>
        {copied ? '已复制链接' : '复制复现链接'}
      </button>
      <button type="button" className="sage-wh-btn" onClick={() => { onChange({ hud: 'hidden' }) }}>
        隐藏检视条
      </button>
    </header>
  )
}
