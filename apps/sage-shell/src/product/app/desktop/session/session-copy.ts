/**
 * ADR-0546 D11 (ex-handoff ADR-0542): single home for session-layer business copy.
 * Tool verbs, state labels, grant scopes, artifact kinds, failure copy — the default
 * session view speaks only these; raw values stay in `data-*` attributes and the
 * tech-detail subtree, which is exempt from the banned-words gate.
 */

// §6.1 tool verbs — keyed by raw tool name. bash becomes 「处理数据」 (business users
// do not parse "命令"); the tech detail keeps 「运行命令 · bash」.
const TOOL_VERBS: Readonly<Record<string, string>> = {
  bash: '处理数据', shell: '处理数据', exec: '处理数据', run_command: '处理数据', terminal: '处理数据',
  web_search: '检索网页', WebSearch: '检索网页', search: '检索网页',
  web_fetch: '阅读网页', WebFetch: '阅读网页', fetch: '阅读网页',
  read: '查看资料', glob: '查看资料', grep: '查看资料', ls: '查看资料', list: '查看资料', file_read: '查看资料',
  write: '生成文件', edit: '修改文件', apply_patch: '修改文件',
  ask_user_question: '向你提问', ask_user: '向你提问', question: '向你提问',
}

/** Unknown tools speak the generic verb; the raw name never reaches the default view. */
export function toolVerb(tool: string): string {
  return TOOL_VERBS[tool] ?? '执行步骤'
}

/** Process-projection signature (kept for `session-process.tsx` call sites): `null` for
 *  unknown tools so the raw name survives there until C02 moves it into tech detail. */
export function processToolAction(tool: string): string | null {
  return TOOL_VERBS[tool] ?? null
}

/** Sub-agent launches (a tool whose target is a member, not a file/URL) share the verb. */
export function subagentVerb(): string {
  return '安排团队成员'
}

/** §6.1 target display: file basename; URL host; search query trimmed to 30 chars;
 *  commands show nothing. `null` = show no target segment. */
export function toolTarget(tool: string, rawTarget: string): string | null {
  if (rawTarget === '') return null
  const verb = TOOL_VERBS[tool]
  if (verb === '处理数据' || verb === '向你提问' || verb === '执行步骤') return null
  if (verb === '检索网页') return rawTarget.slice(0, 30)
  if (/^https?:\/\//i.test(rawTarget)) {
    try {
      return new URL(rawTarget).host
    } catch {
      return rawTarget.slice(0, 60)
    }
  }
  const slash = Math.max(rawTarget.lastIndexOf('/'), rawTarget.lastIndexOf('\\'))
  return slash === -1 ? rawTarget : rawTarget.slice(slash + 1)
}

// §6.2 state labels. running→进行中, done→完成, failed→没成功.
export type ToolLifecycleState = 'running' | 'done' | 'failed'

const TOOL_STATE_LABELS: Readonly<Record<ToolLifecycleState, string>> = {
  running: '进行中', done: '完成', failed: '没成功',
}

export function toolStateLabel(state: ToolLifecycleState): string {
  return TOOL_STATE_LABELS[state]
}

// §6.2 approval outcomes. Semantics stay allowed-once/rejected only (contract C8);
// this table renames, never re-branches.
export type ApprovalOutcome = 'allowed-once' | 'rejected'

const APPROVAL_OUTCOME_LABELS: Readonly<Record<ApprovalOutcome, string>> = {
  'allowed-once': '允许这一次', rejected: '不允许',
}

export function approvalOutcomeLabel(outcome: string): string | null {
  return (APPROVAL_OUTCOME_LABELS as Readonly<Record<string, string>>)[outcome] ?? null
}

// §6.2 grant scopes.
export type GrantScopeKind = 'matter' | 'workspace' | 'connector'

const GRANT_SCOPE_LABELS: Readonly<Record<GrantScopeKind, string>> = {
  matter: '本任务内', workspace: '本工作区内', connector: '此连接器',
}

export function grantScopeLabel(scope: string): string | null {
  return (GRANT_SCOPE_LABELS as Readonly<Record<string, string>>)[scope] ?? null
}

// §6.2 outcome / stream / pause copy.
const OUTCOME_LABELS: Readonly<Record<string, string>> = {
  'outcome-unknown': '结果还没确认',
  'stream-broken': '实时显示中断，内容以保存记录为准',
  deferred: '已暂停，消息会在继续后发送',
}

export function outcomeLabel(kind: string): string | null {
  return OUTCOME_LABELS[kind] ?? null
}

// §6.2 artifact kinds.
const ARTIFACT_KIND_LABELS: Readonly<Record<string, string>> = {
  text: '文本', markdown: '文档', code: '代码', image: '图片', html: '网页',
  pdf: 'PDF', csv: '表格', office: 'Office 文件', binary: '文件',
}

export function artifactKindLabel(kind: string): string | null {
  return ARTIFACT_KIND_LABELS[kind] ?? null
}

// §6.4 failure copy — the single source the failure card renders. Unknown codes get
// the fixed fallback; the raw code is never interpolated into visible copy.
export interface FailureCopy {
  readonly title: string
  readonly body: string
  readonly action: string
}

const FAILURE_COPY: Readonly<Record<string, FailureCopy>> = {
  timeout: {
    title: '这一步超时了',
    body: '等待的时间超过上限，没有拿到结果。',
    action: '稍后重试，或查看技术详情',
  },
  cancelled: {
    title: '这一步已停止',
    body: '任务在完成前被停止，已完成的部分保留。',
    action: '可以重新交办',
  },
  'permission-denied': {
    title: '这一步没有权限',
    body: '需要的授权没有给出，执行没有开始。',
    action: '确认授权后重试',
  },
  rate_limit: {
    title: '请求太快',
    body: '服务暂时限流，等一会儿再试。',
    action: '稍后重试',
  },
}

const FAILURE_FALLBACK: FailureCopy = {
  title: '这一步没有完成',
  body: '可以稍后重试，或查看技术详情',
  action: '重试',
}

export function failureCopy(code: string): FailureCopy {
  return FAILURE_COPY[code] ?? FAILURE_FALLBACK
}

/** CUX-03 (ADR-0585 §6 #9): 3-line seller summary for approval cards / Action Dock. */
export interface ApprovalSummaryCopy {
  readonly action: string
  readonly scope: string
  readonly impact: string
}

export function formatApprovalSummary(
  toolName: string,
  riskLevel: 'high' | 'medium' | 'low',
  summaryBody: string,
  workspaceRoot?: string,
): ApprovalSummaryCopy {
  const verb = toolVerb(toolName)
  const trimmedBody = summaryBody.trim()
  const action = trimmedBody === '' ? `${verb} · 需要你确认` : `${verb} · ${trimmedBody}`
  const folderName = workspaceRoot === undefined || workspaceRoot === ''
    ? '当前任务范围内'
    : `受控工作区「${workspaceRoot.split('/').filter((segment) => segment !== '').pop() ?? workspaceRoot}」`
  const impact = riskLevel === 'high'
    ? '可能修改业务数据或执行本机操作，用量较高'
    : riskLevel === 'medium'
      ? '涉及单次文件或连接器操作，用量适中'
      : '仅限只读查看或检索，用量较小'
  return { action, scope: folderName, impact }
}

/** CUX-03 (ADR-0585 §6 #11): seller-facing retry copy for ModelQueueCard (raw provider/code stay in tech detail). */
export interface ModelQueueRetryCopy {
  readonly summary: string
  readonly techDetail: string
}

export function formatModelQueueRetry(
  retry: {
    readonly provider: string
    readonly failureCode: string
    readonly attempt: number
    readonly maxAttempts: number | null
    readonly delayMs: number
    readonly started: boolean
  },
  formatDelayMs: (ms: number) => string,
): ModelQueueRetryCopy {
  const maxText = retry.maxAttempts === null ? '' : `/${String(retry.maxAttempts)}`
  const tail = retry.started ? '（已重启）' : `（服务计划 ${formatDelayMs(retry.delayMs)} 后重试）`
  return {
    summary: `模型响应较慢，正在自动重连（第 ${String(retry.attempt)}${maxText} 次）${tail}`,
    techDetail: `${retry.provider} · ${retry.failureCode}`,
  }
}

/** CUX-03 (ADR-0585 §6 #10): HH:mm receipt timestamp without raw requestId leaks. */
export function formatReceiptTime(iso?: string | null): string | null {
  if (iso === undefined || iso === null || iso.trim() === '') return null
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return null
  return `${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}`
}
