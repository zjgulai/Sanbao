import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { ComposerContextRing } from './composer-context-ring.js'
import { AUTO_APPROVE_MODAL_EVENT } from './composer-slash-commands.js'

export type DshPermissionPreset = 'read-only' | 'workspace-write-approval' | 'auto-approve'

export const LOCAL_DIRECT_BILLING_MICRO_BADGE = '本机模型 · 0 credits' as const

const RUNTIME_TELEMETRY_EVENT = 'sage:composer-runtime-telemetry'
const QUOTE_CREDITS_EVENT = 'sage:active-quote-credits'

const PERMISSION_PRESETS: ReadonlyArray<{ readonly id: DshPermissionPreset; readonly label: string; readonly hint: string }> = [
  { id: 'read-only', label: '仅只读分析', hint: '仅读取分析资料与会话上下文，禁止写入工作区文件' },
  { id: 'workspace-write-approval', label: '工作区可写 · 需审批', hint: '默认档：可写入本地工作区草稿，写操作强制人工签字审批' },
  { id: 'auto-approve', label: '自动放行（慎用）', hint: '未受污染本地写免签字；外发命令与受污染回合仍强制审批' },
]

const PRESET_LABEL: Readonly<Record<DshPermissionPreset, string>> = {
  'read-only': '仅只读分析',
  'workspace-write-approval': '工作区可写 · 需审批',
  'auto-approve': '自动放行（慎用）',
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|svg)$/iu
const MULTIMODAL_MODEL_RE = /(?:vl|vision|omni|4o|gemini|claude|multimodal|pixtral)/iu
const TEXT_ONLY_MODEL_RE = /(?:deepseek(?!.*(?:vl|vision|omni|multimodal))|qwen-(?:turbo|plus|max)|llama|mistral|mixtral|glm-4-flash)/iu

export interface ComposerAttachmentLike {
  readonly itemId: string
  readonly name: string
  readonly mimeType?: string
}

export function hasImageAttachment(attachments: readonly ComposerAttachmentLike[]): boolean {
  return attachments.some((item) => IMAGE_EXT_RE.test(item.name) || item.mimeType?.startsWith('image/') === true)
}

export function isTextOnlyModel(modelId: string | null | undefined): boolean {
  if (modelId === undefined || modelId === null) return false
  const trimmed = modelId.trim()
  if (trimmed === '' || trimmed === '自动' || trimmed.toLowerCase() === 'auto') return false
  if (MULTIMODAL_MODEL_RE.test(trimmed)) return false
  return TEXT_ONLY_MODEL_RE.test(trimmed)
}

export interface ComposerRuntimeBarProps {
  readonly activeExpert: ExpertRecord | null | undefined
  readonly modelLabel?: string
  readonly preset?: DshPermissionPreset
  readonly onChangePreset?: (next: DshPermissionPreset) => void
  readonly estimatedCredits?: number | null
  readonly pressureTokens?: number | null
  readonly contextWindow?: number | null
  readonly onCompact?: () => void
}

/** Wave D5 + D9.7 (ADR-0725/0734): runtime summary, 3-tier permission guard, dual-track billing micro-badge, and 14px context ring. */
export function ComposerRuntimeBar({
  activeExpert,
  modelLabel = '自动',
  preset,
  onChangePreset,
  estimatedCredits,
  pressureTokens,
  contextWindow,
  onCompact,
}: ComposerRuntimeBarProps): ReactNode {
  const [localPreset, setLocalPreset] = useState<DshPermissionPreset>('workspace-write-approval')
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmAutoOpen, setConfirmAutoOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ readonly top: number; readonly left: number }>({ top: 12, left: 12 })
  const [syncedTelemetry, setSyncedTelemetry] = useState<{ readonly pressureTokens: number | null; readonly contextWindow: number | null }>({ pressureTokens: null, contextWindow: null })
  const [syncedQuoteCredits, setSyncedQuoteCredits] = useState<number | null>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const cancelAutoRef = useRef<HTMLButtonElement>(null)

  const currentPreset = preset ?? localPreset
  const expertAlias = activeExpert?.alias ?? '自动分配'
  const normalizedModel = modelLabel.trim() === '' || modelLabel.trim().toLowerCase() === 'auto' ? '自动' : modelLabel.trim()
  const activeCredits = estimatedCredits !== undefined ? estimatedCredits : syncedQuoteCredits
  const hasPaidQuote = activeCredits !== null && Number.isFinite(activeCredits) && activeCredits > 0
  const effectivePressure = pressureTokens !== undefined ? pressureTokens : syncedTelemetry.pressureTokens
  const effectiveWindow = contextWindow !== undefined ? contextWindow : syncedTelemetry.contextWindow

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const numOrNull = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
    const onOpenAuto = (): void => { setMenuOpen(false); setConfirmAutoOpen(true) }
    const onTelemetry = (ev: Event): void => {
      const d = (ev as CustomEvent<{ pressureTokens?: unknown; contextWindow?: unknown }>).detail
      setSyncedTelemetry({ pressureTokens: numOrNull(d?.pressureTokens), contextWindow: numOrNull(d?.contextWindow) })
    }
    const onQuoteCredits = (ev: Event): void => {
      const n = numOrNull((ev as CustomEvent<{ estimatedCredits?: unknown }>).detail?.estimatedCredits)
      setSyncedQuoteCredits(n !== null && n > 0 ? n : null)
    }
    window.addEventListener(AUTO_APPROVE_MODAL_EVENT, onOpenAuto)
    window.addEventListener(RUNTIME_TELEMETRY_EVENT, onTelemetry)
    window.addEventListener(QUOTE_CREDITS_EVENT, onQuoteCredits)
    return () => {
      window.removeEventListener(AUTO_APPROVE_MODAL_EVENT, onOpenAuto)
      window.removeEventListener(RUNTIME_TELEMETRY_EVENT, onTelemetry)
      window.removeEventListener(QUOTE_CREDITS_EVENT, onQuoteCredits)
    }
  }, [])

  useEffect(() => {
    if (!confirmAutoOpen) return undefined
    cancelAutoRef.current?.focus()
    if (typeof document === 'undefined') return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isImeComposing(event) || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setConfirmAutoOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => { document.removeEventListener('keydown', onKeyDown, true) }
  }, [confirmAutoOpen])

  useLayoutEffect(() => {
    if (!menuOpen || typeof window === 'undefined') return undefined
    const position = (): void => {
      const anchor = triggerRef.current?.getBoundingClientRect()
      const menu = menuRef.current?.getBoundingClientRect()
      if (anchor === undefined || menu === undefined) return
      const margin = 12
      const gap = 6
      const width = menu.width > 0 ? menu.width : 204
      const height = menu.height > 0 ? menu.height : 84
      const fitsBelow = anchor.bottom + gap + height <= window.innerHeight - margin
      const top = fitsBelow
        ? anchor.bottom + gap
        : Math.max(margin, anchor.top - gap - height)
      const left = Math.max(margin, Math.min(anchor.right - width, window.innerWidth - margin - width))
      setMenuPos({ top, left })
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen || typeof document === 'undefined') return undefined
    const onOutside = (event: Event): void => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isImeComposing(event) || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMenuOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('click', onOutside)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('click', onOutside)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menuOpen])

  const applyPreset = (next: DshPermissionPreset): void => {
    if (preset === undefined) setLocalPreset(next)
    onChangePreset?.(next)
    setMenuOpen(false)
    triggerRef.current?.focus()
  }

  const selectPreset = (next: DshPermissionPreset): void => {
    if (next === 'auto-approve' && currentPreset !== 'auto-approve') {
      setMenuOpen(false)
      setConfirmAutoOpen(true)
      return
    }
    applyPreset(next)
  }

  const cancelAutoApprove = (): void => {
    setConfirmAutoOpen(false)
    triggerRef.current?.focus()
  }

  const confirmAutoApprove = (): void => {
    setConfirmAutoOpen(false)
    applyPreset('auto-approve')
  }

  return (
    <span className="dsh-runtime-bar" data-dsh-runtime-bar="true">
      <span className="dsh-runtime-summary" data-dsh-runtime-summary="true">
        {`主责：${expertAlias} · 模型：${normalizedModel}`}
      </span>
      <span
        className="dsh-billing-track"
        data-dsh-billing-track={hasPaidQuote ? 'store' : 'local'}
        title={hasPaidQuote ? undefined : LOCAL_DIRECT_BILLING_MICRO_BADGE}
      >
        {hasPaidQuote ? `按合格扣费 · 预计 ${String(activeCredits)} credits` : LOCAL_DIRECT_BILLING_MICRO_BADGE}
      </span>
      <span className="dsh-permission-wrap" ref={wrapRef}>
        <button
          ref={triggerRef}
          type="button"
          className="dsh-permission-badge"
          data-dsh-permission={currentPreset}
          aria-label="切换会话权限预设"
          title="切换当前会话工作区读写与审批权限"
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {`${PRESET_LABEL[currentPreset]} ▾`}
        </button>
        {menuOpen ? (
          <div
            ref={menuRef}
            className="dsh-perm-menu"
            role="listbox"
            aria-label="会话权限预设"
            style={{ top: `${String(menuPos.top)}px`, left: `${String(menuPos.left)}px` }}
          >
            {PERMISSION_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="option"
                className="dsh-perm-option"
                data-preset={item.id}
                aria-selected={currentPreset === item.id}
                title={item.hint}
                onClick={() => selectPreset(item.id)}
              >
                <span>{item.label}</span>
                {currentPreset === item.id ? <span aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </div>
        ) : null}
      </span>
      <ComposerContextRing pressureTokens={effectivePressure} contextWindow={effectiveWindow} {...(onCompact === undefined ? {} : { onCompact })} />
      {confirmAutoOpen ? (
        <div
          className="dsh-auto-approve-modal"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dsh-auto-approve-title"
          aria-describedby="dsh-auto-approve-desc"
          onClick={(event) => {
            if (event.target === event.currentTarget) cancelAutoApprove()
          }}
        >
          <div className="dsh-auto-approve-panel">
            <h2 id="dsh-auto-approve-title" className="dsh-auto-approve-title">确认开启自动放行（慎用）？</h2>
            <p id="dsh-auto-approve-desc" className="dsh-auto-approve-body">
              开启后，未受外部内容污染的本地工作区写入将免签字直接执行。受污染回合以及 curl/wget 等外发敏感命令仍会强制人工审批。
            </p>
            <div className="dsh-auto-approve-actions">
              <button ref={cancelAutoRef} type="button" className="dsh-auto-approve-cancel" onClick={cancelAutoApprove}>取消</button>
              <button type="button" className="dsh-auto-approve-confirm" onClick={confirmAutoApprove}>确认开启自动放行</button>
            </div>
          </div>
        </div>
      ) : null}
    </span>
  )
}

export interface ComposerMultimodalSoftHintProps {
  readonly attachments: readonly ComposerAttachmentLike[]
  readonly activeModelId?: string | null
  readonly textOnlyModel?: boolean
  readonly onRestoreMultimodal?: () => void
}

/** Wave D5 (ADR-0725): 1-line amber soft hint when image attachments meet a text-only model. */
export function ComposerMultimodalSoftHint({
  attachments,
  activeModelId,
  textOnlyModel,
  onRestoreMultimodal,
}: ComposerMultimodalSoftHintProps): ReactNode {
  const show = hasImageAttachment(attachments) && (textOnlyModel ?? isTextOnlyModel(activeModelId))
  if (!show) return null
  return (
    <div className="dsh-multimodal-hint" data-multimodal-hint="true" role="status">
      <StatusDot tone="warning" label="当前模型不支持识图" />
      <button
        type="button"
        className="dsh-multimodal-restore-btn"
        aria-label="切回多模态模型"
        title="切回支持图片识别的多模态模型并保留当前图片"
        onClick={() => onRestoreMultimodal?.()}
      >
        切回多模态模型
      </button>
    </div>
  )
}
