import type { ReactNode } from 'react'

import {
  areStitchBaselinesAvailable,
  findStitchV2ScreenByRef,
  resolveStitchV2Screen,
  STITCH_V2_APP_SCREENS,
} from './stitch-v2-screens.js'
import {
  HARNESS_OVERLAY_OPACITIES,
  type HarnessOverlayMode,
  type HarnessOverlayOpacity,
  type HarnessUrlState,
} from './url-state.js'

export interface HarnessOnionSkinControlsProps {
  readonly state: HarnessUrlState
  readonly onChange: (patch: Partial<HarnessUrlState>) => void
  readonly blinking: boolean
  readonly onBlinkChange: (blinking: boolean) => void
}

export function HarnessOnionSkinControls({
  state,
  onChange,
  blinking,
  onBlinkChange,
}: HarnessOnionSkinControlsProps): ReactNode {
  if (!areStitchBaselinesAvailable()) return null

  const autoMatch = resolveStitchV2Screen(state.scenario, state.page, '')
  const resolved = resolveStitchV2Screen(state.scenario, state.page, state.refScreen)
  const selectValue = state.refScreen.trim() === '' ? '' : resolved.screen.screenId

  return (
    <div className="sage-wh-group" data-onion-controls="true">
      <label className="sage-wh-group">
        <span className="sage-wh-label">原型叠图</span>
        <select
          className="sage-wh-select"
          aria-label="切换原型叠图模式"
          value={state.overlay}
          onChange={(e) => {
            const nextMode = e.target.value as HarnessOverlayMode
            if (nextMode === 'off') onBlinkChange(false)
            onChange({ overlay: nextMode })
          }}
        >
          <option value="off">关闭</option>
          <option value="onion">半透明叠图</option>
          <option value="diff">像素找茬</option>
        </select>
      </label>

      <label className="sage-wh-group">
        <select
          className="sage-wh-select"
          aria-label="选择 V2 基准原型屏"
          value={selectValue}
          onChange={(e) => {
            const nextRef = e.target.value
            const matched = findStitchV2ScreenByRef(nextRef)
            if (matched === null) {
              onChange({ refScreen: nextRef })
              return
            }
            onChange({
              refScreen: nextRef,
              scenario: matched.harnessScenario,
              page: matched.appPage,
              theme: matched.theme,
              colorMode: matched.colorMode,
              scale: matched.scale,
              viewport: matched.viewport,
            })
          }}
        >
          <option value="">{`自动 (${autoMatch.screen.code})`}</option>
          {STITCH_V2_APP_SCREENS.map((item) => (
            <option key={item.screenId} value={item.screenId}>
              {`${item.code} · ${item.label}`}
            </option>
          ))}
        </select>
      </label>

      {state.overlay === 'onion'
        ? (
            <div className="sage-wh-group" role="group" aria-label="叠图透明度">
              {HARNESS_OVERLAY_OPACITIES.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className="sage-wh-btn"
                  data-active={state.opacity === pct ? 'true' : 'false'}
                  onClick={() => { onChange({ opacity: pct satisfies HarnessOverlayOpacity }) }}
                >
                  {`${String(pct)}%`}
                </button>
              ))}
            </div>
          )
        : null}

      {state.overlay !== 'off'
        ? (
            <button
              type="button"
              className="sage-wh-btn"
              aria-label="按住闪烁对比原型"
              data-active={blinking ? 'true' : 'false'}
              data-blinking={blinking ? 'true' : 'false'}
              onPointerDown={() => { onBlinkChange(true) }}
              onPointerUp={() => { onBlinkChange(false) }}
              onPointerLeave={() => { onBlinkChange(false) }}
              onPointerCancel={() => { onBlinkChange(false) }}
              onBlur={() => { onBlinkChange(false) }}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault()
                  onBlinkChange(true)
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault()
                  onBlinkChange(false)
                }
              }}
            >
              按住对比
            </button>
          )
        : null}
    </div>
  )
}

export interface HarnessOnionSkinLayerProps {
  readonly state: HarnessUrlState
  readonly blinking: boolean
}

export function HarnessOnionSkinLayer({
  state,
  blinking,
}: HarnessOnionSkinLayerProps): ReactNode {
  if (!areStitchBaselinesAvailable() || state.overlay === 'off') return null

  const { screen, autoMatched } = resolveStitchV2Screen(state.scenario, state.page, state.refScreen)
  const effectiveOpacity = blinking || state.overlay === 'diff' ? 1 : state.opacity / 100
  const effectiveBlendMode = !blinking && state.overlay === 'diff' ? 'difference' : 'normal'

  return (
    <div
      className="sage-wh-onion-overlay"
      data-overlay-mode={blinking ? 'blink' : state.overlay}
      data-ref-screen={screen.screenId}
      data-ref-code={screen.code}
      data-auto-matched={autoMatched ? 'true' : 'false'}
      aria-hidden="true"
      style={{
        opacity: effectiveOpacity,
        mixBlendMode: effectiveBlendMode,
      }}
    >
      <img
        className="sage-wh-onion-img"
        src={`./__stitch_v2_png/${screen.screenId}.png`}
        alt=""
        draggable={false}
      />
    </div>
  )
}
