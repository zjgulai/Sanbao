/** W1 (ADR-0505 D3): the composer's presentation state. Derived only from props the page
 *  already owns — precedence running > submitting > blocked > editing > idle. The send gate
 *  stays `canSubmit`/`sendBlocked`; this never authorizes anything. */
export function composerStateOf(input: {
  readonly executing: boolean
  readonly paused: boolean
  readonly busy: boolean
  readonly uncertain: boolean
  readonly sendBlocked: string | null
  readonly draft: string
}): 'idle' | 'editing' | 'submitting' | 'running' | 'paused' | 'blocked' {
  if (input.executing) return input.paused ? 'paused' : 'running'
  if (input.busy || input.uncertain) return 'submitting'
  if (input.sendBlocked !== null) return 'blocked'
  return input.draft.trim() !== '' ? 'editing' : 'idle'
}

export type ComposerLifecycle10State =
  | 'idle'
  | 'focused'
  | 'editing'
  | 'ime-composing'
  | 'slash-open'
  | 'paste-folded'
  | 'drag-hover'
  | 'submitting'
  | 'running'
  | 'blocked'

/** Wave D4: full 10-state presentation lifecycle for `data-composer-lifecycle`.
 *  Preserves `composerStateOf` untouched as the original 6-state contract. */
export function composerLifecycle10StateOf(input: {
  readonly executing: boolean
  readonly paused: boolean
  readonly busy: boolean
  readonly uncertain: boolean
  readonly sendBlocked: string | null
  readonly draft: string
  readonly focused: boolean
  readonly imeComposing: boolean
  readonly slashOpen: boolean
  readonly hasFoldedPaste: boolean
  readonly dragActive: boolean
}): ComposerLifecycle10State {
  if (input.dragActive) return 'drag-hover'
  if (input.imeComposing) return 'ime-composing'
  if (input.executing && !input.paused) return 'running'
  if (input.busy || input.uncertain) return 'submitting'
  if (input.sendBlocked !== null) return 'blocked'
  if (input.slashOpen) return 'slash-open'
  if (input.hasFoldedPaste) return 'paste-folded'
  if (input.draft.trim() !== '') return 'editing'
  if (input.focused) return 'focused'
  return 'idle'
}

/** W8-C: the one status line under the composer, or null when the state needs no words.
 *  Copy is derived from the same facts as `composerStateOf` — a blocked state names its gate
 *  reason verbatim; uncertain and pre-session keep their established lines. */
export function composerStatusLineOf(input: {
  readonly executing: boolean
  readonly paused: boolean
  readonly busy: boolean
  readonly uncertain: boolean
  readonly sendBlocked: string | null
  readonly hasSession: boolean
  readonly draft: string
}): string | null {
  if (input.uncertain) return '结果未知 · 重新读取不代表允许重发'
  if (!input.hasSession) return '发送后会先生成开工确认卡；确认后创建事项并开始会话。'
  const state = composerStateOf(input)
  if (state === 'running') return '正在执行——可停止，或输入内容追加到队列/插话。'
  if (state === 'paused') return '会话已暂停。'
  if (state === 'submitting') return '正在处理…'
  if (state === 'blocked' && input.sendBlocked !== null) return `暂不可发送：${input.sendBlocked}`
  return null
}
