/** Reason code → user copy, the one home (2026-11-15 overhaul, batch B1).
 *
 *  Routes answer refusals with machine codes. Surfaces used to interpolate them into visible
 *  text (「…（原因码 x）；不据此断言无事项」). The rule now: the visible sentence says what happened
 *  and what to do; the code rides `data-reason` for diagnostics and specs. Every surface that
 *  migrates adds its family here instead of writing its own sentence. */
import { PRODUCT_CLAIMS } from '../product-claims.js'

export interface ReasonCopy {
  readonly title: string
  readonly detail: string
}

const SIGN_IN: ReasonCopy = { title: '需要先登录', detail: '登录后才能读取这部分内容。可以在左下角的「账号与设置」里登录。' }

/** The matter roster behind 收件 / 进行中 / 成果 / 全部任务. A failed read is never an empty list. */
export function describeRosterUnavailable(code: string | null | undefined): ReasonCopy {
  if (code !== null && code !== undefined && code.startsWith('identity')) return SIGN_IN
  return { title: '任务列表暂时读不出来', detail: `这不代表没有任务，只是这次没读到。重试一次；如果一直这样，可以在「${PRODUCT_CLAIMS.diagnosticsEntry}」${PRODUCT_CLAIMS.diagnosticsAction}。` }
}

/** The advisory kickoff plan on the confirmation card. It never blocks 开始执行. */
export function describeKickoffPlanUnavailable(code: string): string {
  if (code === 'kickoff-plan-timeout') return '计划草稿生成超时了。可以直接开始，Sage 会在对话里边做边确认。'
  if (code === 'kickoff-plan-turn-error') return '这次没能生成计划草稿，常见原因是模型还没接通（例如没有填 API Key）。可以直接开始，或接通模型后重试。'
  if (code === 'kickoff-plan-goal-invalid') return '任务描述太短或太长，没能生成计划草稿。可以直接开始，或改写后重新发送。'
  return '这次没能生成计划草稿。可以直接开始，Sage 会在对话里边做边确认。'
}

/** Saving the instance API key from the home card. */
export function describeCredentialSaveFailure(kind: 'refused' | 'unreachable'): string {
  return kind === 'unreachable'
    ? '没有保存成功：这次请求没有送达。请重试。'
    : '没有保存成功：这个 Key 没有被接受。请检查是否复制完整，或在模型设置中查看详情。'
}

// ---------------------------------------------------------------------------------------------
// B3 (2026-11-15): the generic refusal sentence and the diagnostics log.
//
// Before: ~60 call sites interpolated the raw code into the visible note, in brackets. Now a site calls
// `explainRefusal(what, code, consequence)`: the sentence names the cause in the user's words,
// and the machine code goes to a bounded in-memory log that 设置 › 帮助与诊断 renders. The code is
// never lost — it just stops being the user's problem to read.

export interface RefusalRecord {
  readonly at: string
  readonly what: string
  readonly code: string
}

const REFUSAL_LOG_LIMIT = 50
const refusalLog: RefusalRecord[] = []
const refusalListeners = new Set<() => void>()

export function recentRefusals(): readonly RefusalRecord[] {
  return refusalLog
}

export function subscribeRefusals(listener: () => void): () => void {
  refusalListeners.add(listener)
  return () => { refusalListeners.delete(listener) }
}

/** The cause families. Order matters: the first matching family wins, so the specific ones
 *  (identity, credential, timeout) sit above the broad `unavailable` bucket. */
const REASON_FAMILIES: readonly { readonly match: RegExp, readonly cause: string }[] = [
  { match: /identity|signed-out|login|session-expired/u, cause: '需要先登录' },
  // Sage-2.0 desktop-auth refusals; scope-denied is a permission problem and falls through to `denied`.
  { match: /desktop-token-(?!scope-denied)|desktop-bearer-required/u, cause: '登录已失效，请重新登录 Sage 账号' },
  { match: /desktop-account-not-linked/u, cause: '这个 Sage 账号还没和网站关联；请先在浏览器用同一个账号登录一次网站，再回来重试' },
  { match: /desktop-account-/u, cause: '这个 Sage 账号暂时不能使用云端服务；请联系管理员处理' },
  // Keychain / vault recovery guidance: never imply the stored secrets were rejected or erased.
  { match: /vault-corrupt|cipher-(?:unavailable|decrypt-failed)|keychain-(?:unavailable|locked|unseal-failed)/u, cause: '系统钥匙串暂不可用或本地密钥库损坏；请确认钥匙串已解锁后重试授权，原密钥库已保留（.corrupt-* 备份可恢复）' },
  { match: /credential|api-key|missing-key/u, cause: '模型密钥不可用，请在模型设置中检查' },
  { match: /timeout|timed-out/u, cause: '请求超时，请重试' },
  { match: /stale|generation|conflict|changed|outdated/u, cause: '页面内容已过期，请刷新后再试' },
  { match: /duplicate|exists|taken/u, cause: '已经存在相同内容，请换个名称或编号' },
  { match: /not-found|absent|missing|no-such|unreadable|unknown-(?:matter|workspace|item|ref)/u, cause: '找不到对应内容，可能已经删掉' },
  { match: /already|busy|running|in-progress|locked/u, cause: '上一项操作还在执行，请稍后再试' },
  { match: /token-limit-exceeded/u, cause: '已达到本机 token 上限，本次后台执行已停止' },
  { match: /launch-agent-schedule-unsupported/u, cause: '当前 Cron 调度展开超过系统后台唤醒上限（512 个时间点），请改用「按间隔」或精简表达式' },
  { match: /launch-agent-sync-failed/u, cause: '系统后台唤醒（LaunchAgent）同步未成功，请检查 ~/Library/LaunchAgents 权限后重试' },
  { match: /source-unsupported-binary/u, cause: '暂不支持该二进制文件格式，请导入 PDF、DOCX、XLSX 或 UTF-8 纯文本文档' },
  { match: /document-parse-failed/u, cause: '文档内容解析失败，请确认文件未损坏且未加密后重试' },
  { match: /limit|exceed|quota|too-many/u, cause: '已经达到数量上限，请精简后再试' },
  { match: /cloud-not-configured|cloud-website-not-configured/u, cause: '云端 Store 地址尚未配置；请在已配置的环境中重试' },
  { match: /store-account-unavailable/u, cause: '这个账号还没有可用的计费账户；请先在网站上建立或选择账户' },
  { match: /store-account-selection-required/u, cause: '这个账号有多个个人计费账户，当前版本暂不支持选择账户；请联系管理员处理' },
  { match: /desktop-token-scope-denied/u, cause: '当前账号没有 Store 权限，请使用已授权账号或联系管理员' },
  { match: /PLAN_SNAPSHOT_MISMATCH/u, cause: '接入计划快照摘要不一致或已被更新，请重新拉取最新快照后再确认' },
  { match: /ACCESS_PLAN_NOT_FOUND/u, cause: '找不到对应的 Store 接入计划，请核对引用码是否正确' },
  { match: /ACCESS_PLAN_EXPIRED_OR_SUPERSEDED/u, cause: '该接入计划已过期或已被新版本替代，请在 Store 重新生成引用码' },
  { match: /ACCOUNT_MISMATCH/u, cause: '该接入计划归属其他计费账户，请切换到对应账号后再试' },
  { match: /access-plan-partial-blocked/u, cause: '关联的 Store 接入计划尚未全部通过 7 维门禁，当前运行已安全锁定' },
  { match: /store-origin-untrusted/u, cause: 'Store 服务地址未通过安全源校验，已阻断连接' },
  { match: /ACCOUNT_REQUIRED|ACCOUNT_UNAVAILABLE|ACCOUNT_CHANGED/u, cause: '计费账户状态已变化；请刷新后重新选择账户' },
  { match: /REVIEW_REQUIRED/u, cause: '对外文案还没通过复核，暂不能复制或导出' },
  { match: /RUN_NOT_FOUND|QUOTE_NOT_FOUND|NOT_FOUND/u, cause: '找不到对应的运行或报价；可能已过期' },
  { match: /SAMPLE_INSUFFICIENT/u, cause: '这次样本不足，未计费；可以放宽到近 90 天重试' },
  { match: /knowledge-strict-range-unsupported/u, cause: '该连接器尚未提供严格范围能力；请先在知识中心设置范围，或取消选择' },
  { match: /knowledge-strict-range-unverified/u, cause: '该连接器的范围尚未验证；请先核对范围后再发送' },
  { match: /knowledge-connection-removed/u, cause: '该连接已移除；请重新连接后再选库' },
  { match: /selection-knowledge-not-listed/u, cause: '所选知识库已不可用；请重新选择' },
  { match: /invalid|grammar|too-long|too-large|empty|malformed|unsupported|unparseable/u, cause: '填写内容不符合格式要求，请检查后再试' },
  { match: /mgt-advisory-only-unattended-forbidden/u, cause: '管理层专家仅用于顾问会话，不能用于自动执行或后台流程' },
  { match: /denied|forbidden|policy|not-allowed|unauthor|permission/u, cause: '当前账号没有操作权限' },
  { match: /not-wired|unwired|not-implemented/u, cause: '当前版本未接入该能力' },
  { match: /no-playbook/u, cause: '还没有绑定协作流程' },
  { match: /expert-preset/u, cause: '这位专家尚未准备就绪，暂时无法对话' },
  { match: /unavailable|unreachable|offline|provider-failed|failed/u, cause: '服务暂时连不上，请稍后重试' },
]

export function describeReasonFamily(code: string): string {
  return REASON_FAMILIES.find((family) => family.match.test(code))?.cause ?? '这次操作没成功，请重试'
}

/** Record a code for diagnostics without building a sentence — for sites that already own a
 *  specific next-step line. Returns the normalised code. */
export function recordRefusal(what: string, code: string | null | undefined): string {
  const reason = code === null || code === undefined || code === '' ? 'unknown' : code
  // Some callers run during render. Skipping a repeat of the newest record keeps a re-render
  // from flooding the log, and the microtask keeps listeners off the render stack.
  const newest = refusalLog[0]
  if (newest === undefined || newest.what !== what || newest.code !== reason) {
    refusalLog.unshift({ at: new Date().toISOString(), what, code: reason })
    if (refusalLog.length > REFUSAL_LOG_LIMIT) refusalLog.length = REFUSAL_LOG_LIMIT
    queueMicrotask(() => { refusalListeners.forEach((listener) => listener()) })
  }
  return reason
}

/** `what` is the surface's own phrase for the failed act (「保存被拒绝」「协作存储不可用」);
 *  `consequence` is the optional trailing clause the site used to append (「——列表未改变。」).
 *  Returns one sentence without the code, and records the code for diagnostics. */
export function explainRefusal(what: string, code: string | null | undefined, consequence = ''): string {
  const reason = recordRefusal(what, code)
  const tail = consequence.replace(/^[\s—；;，,。.）)]+/u, '').trim()
  return `${what.replace(/[。：:\s]+$/u, '')}：${describeReasonFamily(reason)}。${tail}`
}
