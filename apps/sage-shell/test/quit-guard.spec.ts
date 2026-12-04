/** QDR.O14：退出／更新时的运行与未保存提示。
 *
 *  三条不能折扣的规则，各自带负向对照：
 *  1. 只有 turn-running 才算「正在跑」——turn-ended / awaiting-evidence 都不算；
 *  2. 读不出状态是独立一档，既不说「有任务」也不说「没任务」；
 *  3. 问过一次就不再问，且已决定退出后必须放行，否则应用永远退不掉。 */
import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'

import {
  INITIAL_QUIT_GUARD,
  activityFromAttemptStatus,
  classifyQuitMatter,
  decideQuit,
  quitPromptCopy,
  type QuitActivity,
} from '../src/main/shell/quit-guard.js'

const running = (evidence: 'turn-running' | 'turn-ended' | 'awaiting-evidence', dispatchUnknown = false) => ({
  state: 'read' as const,
  active: { attemptId: 'att-1', dispatchUnknown, evidence },
})

describe('quit guard activity (QDR.O14)', () => {
  it('treats only turn-running as an active task', () => {
    expect(activityFromAttemptStatus(running('turn-running'))).toEqual({ kind: 'running', attemptId: 'att-1', dispatchUnknown: false })
    // The two negatives that matter: a finished turn and an attempt without evidence are NOT
    // reasons to block quitting. Blocking on them would make a settled app look busy forever.
    expect(activityFromAttemptStatus(running('turn-ended'))).toEqual({ kind: 'idle' })
    expect(activityFromAttemptStatus(running('awaiting-evidence'))).toEqual({ kind: 'idle' })
  })

  it('reads a null active attempt as idle, not as unknown', () => {
    expect(activityFromAttemptStatus({ state: 'read', active: null })).toEqual({ kind: 'idle' })
  })

  it('keeps an unreadable status as its own class, never folded into idle', () => {
    const activity = activityFromAttemptStatus({ state: 'unavailable', code: 'session-attempt-status-unavailable' })
    expect(activity).toEqual({ kind: 'unknown', code: 'session-attempt-status-unavailable' })
    // The load-bearing negative: "cannot read" must not be silently reported as "nothing running".
    expect(activity.kind).not.toBe('idle')
  })
})

describe('quit prompt copy (QDR.O14)', () => {
  it('says nothing when there is nothing to lose', () => {
    expect(quitPromptCopy({ kind: 'idle' }, 'quit')).toBeNull()
    expect(quitPromptCopy({ kind: 'idle' }, 'update')).toBeNull()
  })

  it('names the attempt and what stopping costs, for quit and for update', () => {
    const activity: QuitActivity = { kind: 'running', attemptId: 'att-9', dispatchUnknown: false }
    const quit = quitPromptCopy(activity, 'quit')
    expect(quit).not.toBeNull()
    expect(quit!.message).toContain('还有任务在运行')
    expect(quit!.message).toContain('退出')
    expect(quit!.detail).toContain('att-9')
    expect(quit!.confirmLabel).toBe('停止并退出')

    const update = quitPromptCopy(activity, 'update')
    expect(update!.message).toContain('更新')
    expect(update!.confirmLabel).toBe('停止并更新')
    // The two intents must not produce byte-identical copy.
    expect(update!.message).not.toBe(quit!.message)
  })

  it('tells unknown dispatch apart from a plain running task', () => {
    const plain = quitPromptCopy({ kind: 'running', attemptId: 'att-9', dispatchUnknown: false }, 'quit')!
    const unknown = quitPromptCopy({ kind: 'running', attemptId: 'att-9', dispatchUnknown: true }, 'quit')!
    expect(plain.detail).not.toBe(unknown.detail)
    expect(unknown.detail).toContain('派发结果未知')
  })

  it('words an unreadable status as its own question, not as a running task', () => {
    const copy = quitPromptCopy({ kind: 'unknown', code: 'session-attempt-status-unavailable' }, 'quit')!
    expect(copy.message).toContain('状态未知')
    expect(copy.message).not.toContain('还有任务在运行')
    expect(copy.detail).toContain('session-attempt-status-unavailable')
  })
})

describe('quit decision (QDR.O14)', () => {
  it('lets an idle app quit without asking', () => {
    expect(decideQuit(INITIAL_QUIT_GUARD, { kind: 'idle' })).toBe('proceed')
  })

  it('asks once when a task is running, then keeps holding until answered', () => {
    const runningActivity: QuitActivity = { kind: 'running', attemptId: 'a', dispatchUnknown: false }
    expect(decideQuit(INITIAL_QUIT_GUARD, runningActivity)).toBe('ask')
    // A second before-quit during the open dialog must not stack another prompt.
    expect(decideQuit({ asked: true, decided: null }, runningActivity)).toBe('cancel')
  })

  it('asks for an unreadable status too, but with the unknown wording', () => {
    const unknownActivity: QuitActivity = { kind: 'unknown', code: 'x' }
    expect(decideQuit(INITIAL_QUIT_GUARD, unknownActivity)).toBe('ask')
    expect(quitPromptCopy(unknownActivity, 'quit')!.message).toContain('状态未知')
  })

  it('releases unconditionally once the user decided to proceed', () => {
    // The load-bearing one: without this, preventDefault during teardown pins the process open.
    expect(decideQuit({ asked: true, decided: 'proceed' }, { kind: 'running', attemptId: 'a', dispatchUnknown: false })).toBe('proceed')
    expect(decideQuit({ asked: true, decided: 'proceed' }, { kind: 'unknown', code: 'x' })).toBe('proceed')
  })

  it('never releases the app before the activity has been read', () => {
    // The load-bearing one for the wiring: passing `undefined` means "no fact yet".
    // If unread were treated as idle, Cmd+Q would exit before the attempt store was consulted,
    // and the guard would exist but never fire.
    expect(decideQuit(INITIAL_QUIT_GUARD, undefined)).toBe('ask')
    expect(decideQuit({ asked: true, decided: null }, undefined)).toBe('cancel')
    // ...but a decided quit still wins over an unread activity.
    expect(decideQuit({ asked: true, decided: 'proceed' }, undefined)).toBe('proceed')
  })
})

describe('quit matter classification (QDR.O14)', () => {
  const attempt = { attemptId: 'att-1', dispatchUnknown: false }

  it('reads an absent matter as idle, not unknown', () => {
    // Live run caught this: a fresh data root has no matter at all, and treating that as
    // 'unknown' made every quit on a clean install ask a question with nothing behind it.
    expect(classifyQuitMatter({ kind: 'absent' })).toEqual({ kind: 'idle' })
    expect(classifyQuitMatter({ kind: 'absent' }).kind).not.toBe('unknown')
  })

  it('keeps an unreadable store as unknown', () => {
    expect(classifyQuitMatter({ kind: 'unreadable' })).toEqual({
      kind: 'unknown', code: 'session-attempt-status-unavailable',
    })
  })

  it('needs the fold to say executing — an active attempt alone is not enough', () => {
    const base = { kind: 'present' as const, activeAttemptId: 'att-1', attempts: [attempt] }
    expect(classifyQuitMatter({ ...base, execution: 'executing' })).toEqual({
      kind: 'running', attemptId: 'att-1', dispatchUnknown: false,
    })
    // A finished turn, an idle fold, and an unreadable fold must all release the app.
    expect(classifyQuitMatter({ ...base, execution: 'idle' })).toEqual({ kind: 'idle' })
    expect(classifyQuitMatter({ ...base, execution: undefined })).toEqual({
      kind: 'unknown', code: 'session-attempt-status-unavailable',
    })
  })

  it('reads no active attempt as idle regardless of the fold', () => {
    expect(classifyQuitMatter({
      kind: 'present', activeAttemptId: undefined, attempts: [attempt], execution: 'executing',
    })).toEqual({ kind: 'idle' })
  })

  it('passes a running turn all the way to the prompt, with the attempt named', () => {
    // Wiring-level: this is the chain main runs — classify the read, then copy, then decide.
    // A pure-function-only suite would not catch a mis-wired execution passthrough.
    const activity = classifyQuitMatter({
      kind: 'present',
      activeAttemptId: 'att-live',
      attempts: [{ attemptId: 'att-live', dispatchUnknown: false }],
      execution: 'executing',
    })
    expect(activity.kind).toBe('running')
    expect(decideQuit(INITIAL_QUIT_GUARD, activity)).toBe('ask')
    const copy = quitPromptCopy(activity, 'quit')!
    expect(copy.message).toContain('还有任务在运行')
    expect(copy.detail).toContain('att-live')
    expect(copy.confirmLabel).toBe('停止并退出')
  })

  it('does not prompt for a turn that already ended, even while the attempt is still open', () => {
    // The negative that keeps the guard honest: an attempt row existing is not a running task.
    const finished = classifyQuitMatter({
      kind: 'present',
      activeAttemptId: 'att-live',
      attempts: [{ attemptId: 'att-live' }],
      execution: 'idle',
    })
    expect(finished.kind).toBe('idle')
    expect(quitPromptCopy(finished, 'quit')).toBeNull()
    expect(decideQuit(INITIAL_QUIT_GUARD, finished)).toBe('proceed')
  })
})
