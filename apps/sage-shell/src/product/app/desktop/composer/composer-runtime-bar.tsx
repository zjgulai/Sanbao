import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { isImeComposing } from '../ui/keyboard-guards.js'

export type DshPermissionPreset = 'workspace-write-approval' | 'read-only'

const PERMISSION_PRESETS: ReadonlyArray<{ readonly id: DshPermissionPreset; readonly label: string; readonly hint: string }> = [
  { id: 'workspace-write-approval', label: '工作区可写 · 需审批', hint: '可写入本地工作区草稿，高危动作前仍需人工审批' },
  { id: 'read-only', label: '仅只读分析', hint: '仅读取分析资料与会话上下文，禁止写入工作区文件' },
]

const PRESET_LABEL: Readonly<Record<DshPermissionPreset, string>> = {
  'workspace-write-approval': '工作区可写 · 需审批',
  'read-only': '仅只读分析',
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
}

/** Wave D5 (ADR-0725): DSH runtime summary and session permission preset micro-badge. */
export function ComposerRuntimeBar({
  activeExpert,
  modelLabel = '自动',
  preset,
  onChangePreset,
}: ComposerRuntimeBarProps): ReactNode {
  const [localPreset, setLocalPreset] = useState<DshPermissionPreset>('workspace-write-approval')
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ readonly top: number; readonly left: number }>({ top: 12, left: 12 })
  const wrapRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const currentPreset = preset ?? localPreset
  const expertAlias = activeExpert?.alias ?? '自动分配'
  const normalizedModel = modelLabel.trim() === '' || modelLabel.trim().toLowerCase() === 'auto' ? '自动' : modelLabel.trim()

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

  const selectPreset = (next: DshPermissionPreset): void => {
    if (preset === undefined) setLocalPreset(next)
    onChangePreset?.(next)
    setMenuOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <span className="dsh-runtime-bar" data-dsh-runtime-bar="true">
      <span className="dsh-runtime-summary" data-dsh-runtime-summary="true">
        {`主责：${expertAlias} · 模型：${normalizedModel}`}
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
