import type { ReactNode } from 'react'

import {
  resolveSageStyleTokens,
  type SageResolvedTheme,
} from '../../../theme-tokens.js'
import { Icon } from '../ui/icons.js'
import type { DevicePreferenceValues } from './device-preferences.js'

export interface AppearanceStyleCardSpec {
  readonly value: Exclude<DevicePreferenceValues['style'], 'dark'>
  readonly label: string
  readonly radiusLabel: string
  readonly description: string
}

export const APPEARANCE_STYLE_CARDS: readonly AppearanceStyleCardSpec[] = [
  {
    value: 'fashion-editorial',
    label: '时尚 · 编辑',
    radiusLabel: '12px',
    description: '墨黑 + 暖石白 + 朱砂 · Manrope · 编辑拼贴头像 · 圆角 12px',
  },
  {
    value: 'sage',
    label: '标准 · 稳重',
    radiusLabel: '14px',
    description: 'Sage 蓝 + 冷静灰 · Manrope · 写实头像 · 圆角 14px',
  },
  {
    value: 'sharp-electric',
    label: '新锐 · 电光',
    radiusLabel: '16px',
    description: '电光紫 + 青柠 · Space Grotesk · 等距体块头像 · 圆角 16px',
  },
  {
    value: 'comfortable-legible',
    label: '舒适 · 易读',
    radiusLabel: '12px',
    description: '深海青 + 暖纸 · Atkinson Hyperlegible · 平涂插画头像 · 圆角 12px',
  },
  {
    value: 'minimal-focus',
    label: '极简 · 专注',
    radiusLabel: '7px',
    description: '黑白 + 电光橙 · Geist · 线性符号头像 · 圆角 7px',
  },
] as const

export interface ThemePreviewCardsProps {
  readonly selectedStyle: DevicePreferenceValues['style'] | undefined
  readonly effectiveTheme: SageResolvedTheme | null
  readonly disabled: boolean
  readonly onSelect: (style: AppearanceStyleCardSpec['value']) => void
}

/** Wave D7 (68/68b): Five miniature desktop theme preview cards rendered purely with
 *  solid inline semantic tokens (zero gradients). Preserves `.style-card-grid` and
 *  `.style-card` radiogroup contracts plus `[data-preview-style]` token assertions. */
export function ThemePreviewCards({
  selectedStyle,
  effectiveTheme,
  disabled,
  onSelect,
}: ThemePreviewCardsProps): ReactNode {
  return (
    <div className="style-card-grid" role="radiogroup" aria-label="主题风格">
      {APPEARANCE_STYLE_CARDS.map((card) => {
        const tokens = effectiveTheme === null ? null : resolveSageStyleTokens(card.value, effectiveTheme)
        const selected = selectedStyle === card.value
        return (
          <button
            key={card.value}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`style-card${selected ? ' is-selected' : ''}`}
            disabled={disabled}
            onClick={() => onSelect(card.value)}
          >
            {selected ? (
              <span className="style-card-check" aria-hidden="true">
                <Icon name="check" size={12} />
              </span>
            ) : null}
            <span
              className="style-card-mini-desktop"
              data-preview-style={card.value}
              data-theme-mini-desktop={card.value}
              hidden={tokens === null}
              aria-hidden="true"
              style={tokens === null ? undefined : {
                backgroundColor: tokens.canvas,
                borderColor: tokens.border,
                borderTopColor: tokens.primary,
                borderRadius: tokens.radius,
              }}
            >
              {tokens === null ? null : (
                <>
                  <span className="style-card-mini-rail" style={{ backgroundColor: tokens.sidebar }}>
                    <span className="style-card-mini-rail-dot" style={{ backgroundColor: tokens.brand }} />
                    <span className="style-card-mini-rail-line" style={{ backgroundColor: tokens.primary }} />
                    <span className="style-card-mini-rail-line" style={{ backgroundColor: tokens.border }} />
                  </span>
                  <span className="style-card-mini-canvas" style={{ backgroundColor: tokens.canvas }}>
                    <span className="style-card-mini-sheet" style={{ backgroundColor: tokens.surface, borderColor: tokens.border }} />
                    <span className="style-card-mini-composer" style={{ backgroundColor: tokens.surface, borderColor: tokens.border }}>
                      <span className="style-card-mini-seal" style={{ backgroundColor: tokens.brand }} />
                      <span className="style-card-mini-send" style={{ backgroundColor: tokens.primary }} />
                    </span>
                  </span>
                </>
              )}
            </span>
            <span className="style-card-copy">
              <span className="style-card-head">
                <span className="style-card-name">{card.label}</span>
              </span>
              <span className="style-card-description">{card.description}</span>
            </span>
            <span className="style-card-meta-row">
              <span className="style-card-radius">{card.radiusLabel}</span>
              {card.value === 'fashion-editorial'
                ? <span className="style-card-default-badge">默认</span>
                : null}
              {selected ? <span className="style-card-status">使用中</span> : null}
            </span>
          </button>
        )
      })}
    </div>
  )
}
