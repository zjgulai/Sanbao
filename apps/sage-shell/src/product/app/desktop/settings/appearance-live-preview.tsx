import type { ReactNode } from 'react'

import {
  SAGE_STYLE_LABELS,
  resolveSageStyleTokens,
  type SageResolvedTheme,
  type SageStyleName,
} from '../../../theme-tokens.js'
import { ExpertPortrait, SAGE_STYLE_AVATAR_PACK } from '../ui/expert-avatar.js'
import type { DevicePreferenceValues } from './device-preferences.js'

const STYLE_PREVIEW_META: Readonly<Record<SageStyleName, string>> = {
  'fashion-editorial': '编辑拼贴头像 · Manrope · 卡片圆角 10px（对话框 14px）',
  sage: '写实头像 · Manrope · 卡片圆角 14px（对话框 14px）',
  'sharp-electric': '等距体块头像 · Space Grotesk · 卡片圆角 18px',
  'comfortable-legible': '平涂插画头像 · Atkinson Hyperlegible · 卡片圆角 12px',
  'minimal-focus': '线性符号头像 · Geist · 卡片圆角 7px',
  dark: '写实头像 · 深色 · 卡片圆角 14px',
}

const PREVIEW_EXPERTS = [
  { id: 'MGT-001', display: '天 · 天时', alias: '天時', role: '首席执行官 CEO' },
  { id: 'MGT-002', display: '地 · 地利', alias: '地利', role: '首席增长官 CGO' },
  { id: 'AGT-002', display: '枢 · 枢衡', alias: '枢衡', role: '场景自主编排' },
] as const

/** Stitch 2.7 (`app_68`) live theme and themed expert avatar pack preview stage. */
export function AppearanceLivePreview({ style, effectiveTheme }: {
  readonly style: DevicePreferenceValues['style']
  readonly effectiveTheme: SageResolvedTheme
}): ReactNode {
  const normalizedStyle: SageStyleName = style === 'dark' ? 'sage' : style
  const tokens = resolveSageStyleTokens(normalizedStyle, effectiveTheme)
  const avatarPack = SAGE_STYLE_AVATAR_PACK[normalizedStyle]

  return <section
    className="appearance-live-preview"
    aria-label="实时效果预览"
    data-preview-style={normalizedStyle}
    data-preview-theme={effectiveTheme}>
    <div className="appearance-preview-head">
      <h3>实时效果预览</h3>
      <span className="appearance-preview-meta">{STYLE_PREVIEW_META[normalizedStyle]}</span>
    </div>
    <div
      className="appearance-preview-stage"
      style={{
        backgroundColor: tokens.raised,
        borderColor: tokens.border,
        color: tokens.ink,
        borderRadius: tokens.radius,
      }}>
      <div className="appearance-preview-bar">
        <div className="appearance-preview-bar-title">
          <strong>{SAGE_STYLE_LABELS[normalizedStyle]}</strong>
          <span
            className="appearance-preview-badge"
            style={{ backgroundColor: tokens.unread, color: tokens['unread-text'] }}>
            待审批 2
          </span>
        </div>
        <span className="appearance-preview-pack" style={{ color: tokens.faint }}>
          配套头像包：{avatarPack}
        </span>
      </div>

      <div className="appearance-preview-experts">
        {PREVIEW_EXPERTS.map((expert) => <div
          key={expert.id}
          className="appearance-preview-card"
          style={{ backgroundColor: tokens.surface, borderColor: tokens.border }}>
          <ExpertPortrait
            expertId={expert.id}
            alias={expert.alias}
            size={32}
            styleOverride={normalizedStyle}
            className="appearance-preview-avatar"
          />
          <div className="appearance-preview-expert-meta">
            <strong>{expert.display}</strong>
            <span style={{ color: tokens.faint }}>{expert.role}</span>
          </div>
        </div>)}
      </div>

      <div
        className="appearance-preview-sample"
        style={{ backgroundColor: tokens.surface, borderColor: tokens.border }}>
        <div className="appearance-preview-sample-copy">
          <strong>德国站 Listing 批量发布前确认</strong>
          <span style={{ color: tokens.muted }}>主按钮、边框对比度与圆角层级随所选主题实时联动</span>
        </div>
        <div className="appearance-preview-sample-actions">
          <span
            className="appearance-preview-chip-secondary"
            style={{
              backgroundColor: tokens.surface,
              borderColor: tokens.border,
              color: tokens.ink,
            }}>
            查看详情
          </span>
          <span
            className="appearance-preview-chip-primary"
            style={{
              backgroundColor: tokens.primary,
              color: tokens['primary-text'],
            }}>
            批准执行
          </span>
        </div>
      </div>
    </div>
  </section>
}
