/**
 * Wave D9.7 (ADR-0734, Loop 04): Kernel-level direct slash command interceptor.
 * Handles /stop, /compact, /new, /model, /permission, /status, and /help.
 * Switching to `auto-approve` ALWAYS delegates to `onRequestAutoApprove` (confirmation modal).
 */
import type { DshPermissionPreset } from './composer-runtime-bar.js'

export const CONTEXT_COMPACT_EVENT = 'sage:context-compact-requested'
export const AUTO_APPROVE_MODAL_EVENT = 'sage:open-auto-approve-modal'

export type D97SlashCommandName = 'stop' | 'compact' | 'new' | 'model' | 'permission' | 'status' | 'help'

export interface D97SlashKernelContext {
  readonly preset?: DshPermissionPreset
  readonly modelLabel?: string
  readonly pressureTokens?: number | null
  readonly contextWindow?: number | null
  readonly busy?: boolean
  readonly executing?: boolean
  readonly onStop?: () => void | Promise<void>
  readonly onCompact?: () => void | Promise<void>
  readonly onNewSession?: () => void
  readonly onModel?: (modelArg: string) => void
  readonly onChangePreset?: (next: DshPermissionPreset) => void
  readonly onRequestAutoApprove?: () => void
  readonly onStatus?: (summary: string) => void
  readonly onHelp?: (helpText: string) => void
  readonly changeDraft?: (text: string) => void
  readonly setNotice?: (text: string) => void
}

export interface D97SlashInterceptResult {
  readonly handled: boolean
  readonly command?: D97SlashCommandName
  readonly arg?: string
  readonly ok?: boolean
  readonly message?: string
}

const KERNEL_PRESET_LABEL: Readonly<Record<DshPermissionPreset, string>> = {
  'read-only': '仅只读分析',
  'workspace-write-approval': '工作区可写 · 需审批',
  'auto-approve': '自动放行（慎用）',
}

export const KERNEL_SLASH_HELP_TEXT =
  '内核指令：/stop 立即停止｜/compact 压缩省流｜/new 新建会话｜/model [模型] 切换模型｜/permission [read-only|approval|auto] 权限预设｜/status 当前状态｜/help 帮助'

const PERM_ALIASES: Readonly<Record<string, DshPermissionPreset>> = {
  'read-only': 'read-only',
  readonly: 'read-only',
  ro: 'read-only',
  approval: 'workspace-write-approval',
  'workspace-write': 'workspace-write-approval',
  'workspace-write-approval': 'workspace-write-approval',
  auto: 'auto-approve',
  'auto-approve': 'auto-approve',
}

function formatContextStatus(p: number | null | undefined, w: number | null | undefined): string {
  const win = w && w > 0 ? w : 128_000
  const wk = `${String(Math.round(win / 1000))}K`
  if (p == null) return `上下文未读 / ${wk}`
  return `上下文 ${String(Math.round(p / 1000))}K / ${wk} (${String(Math.round(Math.min(1, Math.max(0, p / win)) * 100))}%)`
}

export function isKernelStopInput(rawInput: string): boolean {
  return /^\/stop(?:\s|$)/iu.test(rawInput.trim())
}

export function interceptKernelSlashCommand(rawInput: string, ctx: D97SlashKernelContext): D97SlashInterceptResult {
  const t = rawInput.trim()
  if (!t.startsWith('/') || t.includes('\n')) return { handled: false }
  const sp = t.search(/\s/u)
  const head = (sp < 0 ? t : t.slice(0, sp)).toLowerCase()
  const arg = sp < 0 ? '' : t.slice(sp + 1).trim()
  const done = (command: D97SlashCommandName, message: string, ok = true): D97SlashInterceptResult => {
    ctx.changeDraft?.('')
    ctx.setNotice?.(message)
    return { handled: true, command, arg, ok, message }
  }

  if (head === '/stop') {
    const res = done('stop', '已立即发送停止指令')
    void ctx.onStop?.()
    return res
  }
  if (head === '/compact') {
    const res = done('compact', '已触发上下文压缩省流')
    if (ctx.onCompact) void ctx.onCompact()
    else if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CONTEXT_COMPACT_EVENT, { detail: { source: 'slash' } }))
    return res
  }
  if (head === '/new') {
    const res = done('new', '已发起新建会话')
    ctx.onNewSession?.()
    return res
  }
  if (head === '/model') {
    if (!ctx.onModel) return { handled: false, command: 'model', arg }
    ctx.onModel(arg)
    return done('model', arg ? `已请求切换模型：${arg}` : `当前模型：${ctx.modelLabel ?? '自动'}（用法：/model <模型名>）`)
  }
  if (head === '/permission') {
    const cur = ctx.preset ?? 'workspace-write-approval'
    if (!arg) return done('permission', `当前权限：${KERNEL_PRESET_LABEL[cur]}（用法：/permission read-only | approval | auto）`)
    const next = PERM_ALIASES[arg.toLowerCase()]
    if (!next) return done('permission', '用法：/permission read-only | approval | auto', false)
    if (next === 'auto-approve') {
      const res = done('permission', '自动放行需二次确认，请在弹窗中确认或取消。')
      if (ctx.onRequestAutoApprove) ctx.onRequestAutoApprove()
      else if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(AUTO_APPROVE_MODAL_EVENT))
      return res
    }
    ctx.onChangePreset?.(next)
    return done('permission', `已切换权限预设：${KERNEL_PRESET_LABEL[next]}`)
  }
  if (head === '/status') {
    const preset = ctx.preset ?? 'workspace-write-approval'
    const state = ctx.executing ? '执行中' : ctx.busy ? '处理中' : '空闲'
    const msg = `状态：${state} · 模型：${ctx.modelLabel ?? '自动'} · 权限：${KERNEL_PRESET_LABEL[preset]} · ${formatContextStatus(ctx.pressureTokens, ctx.contextWindow)}`
    ctx.onStatus?.(msg)
    return done('status', msg)
  }
  if (head === '/help' && ctx.onHelp) {
    ctx.onHelp(KERNEL_SLASH_HELP_TEXT)
    return done('help', KERNEL_SLASH_HELP_TEXT)
  }
  return { handled: false }
}
