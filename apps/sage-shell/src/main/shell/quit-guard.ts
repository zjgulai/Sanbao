/**
 * QDR.O14：退出／更新时的运行与未保存提示。
 *
 * 源锚点三条（`out/renderer/assets/index-DDa3WwIe.js`）：
 *   「停止任务并退出 Qoder？」「保存文件并退出 Qoder？」「停止并更新」
 *
 * 这三条共同的结构是：**退出前先问，而不是直接掐断**。Sage 原本的 `before-quit`
 * 是 `preventDefault()` → `host.stop()` → `app.exit(0)`，一次提示都没有。
 *
 * 本文件只放判据与文案，不放 Electron 调用：退出路径每跑一次都要真启动应用，
 * 把它做成可单测的纯函数，规则才能在门禁里被反复验证。
 *
 * 一条边界必须写清：**读不出运行状态时不阻止退出**。把「不知道」当成「有任务在跑」
 * 会让存储故障变成永远退不掉的应用；把「不知道」当成「没任务」则可能丢一次任务。
 * 两害相权，选后者，但要在日志里留下事实，而不是静默。
 */

/** 退出时已知的活动态。`unknown` 是独立一档，不与「无活动」合并。 */
export type QuitActivity =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running'; readonly attemptId: string; readonly dispatchUnknown: boolean }
  | { readonly kind: 'unknown'; readonly code: string }

/**
 * `matter` 的读结果如何归到退出判据。**这是唯一的家**：路由与退路都走它，
 * 否则同一次读取会在两处得出不同结论。
 *
 *   undefined            → 存储读不出，是 unknown（既不保证有任务，也不保证没有）
 *   denied: 'not-found'  → 可读的答案，说的是「这份 matter 还不存在」。空数据根就是这种，
 *                          判 unknown 会让新装在每次退出时都弹一次没内容的提示
 *   matter               → 继续看有没有活动 attempt
 */
export type QuitMatterRead =
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'absent' }
  | {
    readonly kind: 'present'
    readonly activeAttemptId: string | undefined
    readonly attempts: readonly { readonly attemptId: string, readonly dispatchUnknown?: boolean | undefined }[]
    /** The fold's execution state. `undefined` = the fold could not be read. */
    readonly execution: 'idle' | 'executing' | undefined
  }

export function classifyQuitMatter(read: QuitMatterRead): QuitActivity {
  if (read.kind === 'unreadable') return { kind: 'unknown', code: 'session-attempt-status-unavailable' }
  if (read.kind === 'absent') return { kind: 'idle' }
  if (read.activeAttemptId === undefined) return { kind: 'idle' }
  const attempt = read.attempts.find((item) => item.attemptId === read.activeAttemptId)
  if (attempt === undefined) return { kind: 'idle' }
  // The fold is the only source that can say the turn is actually executing. An attempt existing
  // is not enough: a finished turn (turn-ended) or one without evidence must not block quitting.
  if (read.execution === undefined) {
    return { kind: 'unknown', code: 'session-attempt-status-unavailable' }
  }
  if (read.execution !== 'executing') return { kind: 'idle' }
  return {
    kind: 'running',
    attemptId: attempt.attemptId,
    dispatchUnknown: attempt.dispatchUnknown === true,
  }
}

/** 从 `sessionAttemptStatus` 的返回收成退出判据。只认 evidence === 'turn-running'。 */
export function activityFromAttemptStatus(
  status:
    | { readonly state: 'read', readonly active: { readonly attemptId: string, readonly dispatchUnknown: boolean, readonly evidence: 'turn-running' | 'turn-ended' | 'awaiting-evidence' } | null }
    | { readonly state: 'unavailable', readonly code: string },
): QuitActivity {
  if (status.state !== 'read') return { kind: 'unknown', code: status.code }
  if (status.active === null) return { kind: 'idle' }
  // turn-ended / awaiting-evidence 都不是「正在跑」：
  //   turn-ended       = 这一轮已经结束，只是回执边沿还没被观察消费
  //   awaiting-evidence= 有 attempt 但没有运行证据
  // 只有 turn-running 能确定「现在掐断会丢任务」。
  if (status.active.evidence !== 'turn-running') return { kind: 'idle' }
  return { kind: 'running', attemptId: status.active.attemptId, dispatchUnknown: status.active.dispatchUnknown }
}

export interface QuitPromptCopy {
  readonly message: string
  readonly detail: string
  readonly confirmLabel: string
  readonly cancelLabel: string
}

/** 退出提示的文案。三种活动态说三句不同的话，不合并成一句「确定退出？」。 */
export function quitPromptCopy(activity: QuitActivity, intent: 'quit' | 'update'): QuitPromptCopy | null {
  if (activity.kind === 'idle') return null
  const action = intent === 'update' ? '更新' : '退出'
  if (activity.kind === 'unknown') {
    // 不复述「还有任务在运行」：那是另一种状态的断言。读不出来时只能说自己读不出来。
    return {
      message: `任务运行状态未知，仍要${action}吗？`,
      detail: `运行状态读不出来（${activity.code}）。继续${action}会直接结束当前进程；正在进行的工作可能丢失。`,
      confirmLabel: `仍然${action}`,
      cancelLabel: '取消',
    }
  }
  return {
    message: `还有任务在运行，要停止并${action}吗？`,
    detail: activity.dispatchUnknown
      ? `任务 ${activity.attemptId} 的派发结果未知，现在结束进程会留下无法确认的结果。`
      : `任务 ${activity.attemptId} 正在进行，现在${action}会停止它。`,
    confirmLabel: `停止并${action}`,
    cancelLabel: '取消',
  }
}

export type QuitDecision = 'proceed' | 'cancel' | 'ask'

/**
 * 退出守卫的状态机。纯函数，由 main 在 `before-quit` 里驱动。
 *
 * `asked` 记录「这一轮退出已经问过」，避免第二次 `before-quit` 再次弹窗——
 * 那正是原代码里 `quitting` 布尔值要防的同一件事，这里把它做成可测的输入。
 */
export interface QuitGuardState {
  readonly asked: boolean
  readonly decided: 'proceed' | null
}

export const INITIAL_QUIT_GUARD: QuitGuardState = { asked: false, decided: null }

/**
 * @param activity `undefined` = 还没读。这不是「没有活动」——把未读当成 idle
 *   会让应用在读到任何事实之前就直接退出。
 */
export function decideQuit(state: QuitGuardState, activity: QuitActivity | undefined): QuitDecision {
  // 已经决定退出：后续事件一律放行，否则 preventDefault 会把应用钉住。
  if (state.decided === 'proceed') return 'proceed'
  // 已经问过一次且用户尚未答复：不再问第二次。
  if (state.asked) return 'cancel'
  // 事实还没读出来：必须问，不能猜。
  if (activity === undefined) return 'ask'
  if (activity.kind === 'idle') return 'proceed'
  return 'ask'
}
