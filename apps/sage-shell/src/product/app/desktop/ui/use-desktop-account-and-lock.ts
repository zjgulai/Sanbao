/** Wave M4 (ADR-0695): Account bootstrap/convergence + event-driven workspace lock state,
 *  extracted from `page.tsx` to relieve line pressure (`<= 670L`) with zero idle timers. */
import { useEffect, useRef, useState } from 'react'

import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

const KNOWLEDGE_BASES_PATH = '/.sage/knowledge/bases'
import type { DesktopBootstrapRead } from '../client/client.js'
import { runDesktopAccountAction } from '../login-page.js'

export interface WorkspaceUnlockResult {
  readonly ok: boolean
  readonly code?: string
  readonly message?: string
}

async function postWorkspaceLock(body: {
  readonly op: 'read' | 'lock' | 'unlock' | 'set-passphrase'
  readonly reason?: string
  readonly passphrase?: string
  readonly currentPassphrase?: string
}): Promise<
  | { readonly kind: 'ok'; readonly locked: boolean; readonly reason: string | null; readonly hasPassphrase: boolean }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }
> {
  if (typeof fetch !== 'function') return { kind: 'unavailable' }
  try {
    const response = await fetch(KNOWLEDGE_BASES_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'workspace-lock', ...body }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const parsed: unknown = await response.json().catch(() => undefined)
    if (!isRecord(parsed)) return { kind: 'unavailable' }
    if (parsed.state === 'saved' && isRecord(parsed.workspaceLock)) {
      const lock = parsed.workspaceLock
      return {
        kind: 'ok',
        locked: lock.locked === true,
        reason: typeof lock.reason === 'string' ? lock.reason : null,
        hasPassphrase: lock.hasPassphrase === true,
      }
    }
    if (typeof parsed.code === 'string' && parsed.code.startsWith('workspace-lock-')) {
      return { kind: 'refused', code: parsed.code }
    }
    if (typeof parsed.reason === 'string' && parsed.reason.startsWith('workspace-lock-')) {
      return { kind: 'refused', code: parsed.reason }
    }
    return { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

const ACCOUNT_CONVERGENCE_INTERVAL_MS = 2_000
const ACCOUNT_CONVERGENCE_MAX_ATTEMPTS = 150

export function useDesktopAccountAndLock({
  readBootstrap,
  withdraw,
  refreshNow,
  setNotice,
}: {
  readonly readBootstrap: () => Promise<DesktopBootstrapRead>
  readonly withdraw: () => void
  readonly refreshNow: () => void
  readonly setNotice: (text: string) => void
}) {
  const [accountRead, setAccountRead] = useState<DesktopBootstrapRead | { readonly kind: 'loading' }>({ kind: 'loading' })
  const [accountBusy, setAccountBusy] = useState(false)
  const [loginConverging, setLoginConverging] = useState(false)
  const [workspaceLocked, setWorkspaceLocked] = useState(false)
  const [workspaceLockReason, setWorkspaceLockReason] = useState<string | null>(null)
  const accountReadSeqRef = useRef(0)

  const refreshAccount = async () => {
    const seq = ++accountReadSeqRef.current
    setAccountRead({ kind: 'loading' })
    const next = await readBootstrap().catch((): DesktopBootstrapRead => ({ kind: 'unavailable', code: null }))
    if (seq !== accountReadSeqRef.current) return
    setAccountRead(next)
  }

  useEffect(() => { void refreshAccount() }, [readBootstrap])

  // Wave D8.5 (69b): hydrate persisted workspace lock state from main process on mount/reload.
  useEffect(() => {
    let active = true
    void postWorkspaceLock({ op: 'read' }).then((outcome) => {
      if (!active || outcome.kind !== 'ok') return
      setWorkspaceLocked(outcome.locked)
      setWorkspaceLockReason(outcome.reason)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!loginConverging) return undefined
    let attempts = 0
    const timer = setInterval(() => {
      attempts += 1
      if (attempts > ACCOUNT_CONVERGENCE_MAX_ATTEMPTS) {
        clearInterval(timer)
        setLoginConverging(false)
        setNotice('登录未完成：没有收到授权结果，请重试。')
        return
      }
      const pollSeq = ++accountReadSeqRef.current
      void readBootstrap()
        .then((next) => {
          if (pollSeq !== accountReadSeqRef.current) return
          if (next.kind === 'read') {
            setAccountRead(next)
            if (next.state.auth === 'signed-in') {
              clearInterval(timer)
              setLoginConverging(false)
              refreshNow()
            }
          }
        })
        .catch(() => undefined)
    }, ACCOUNT_CONVERGENCE_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [loginConverging, readBootstrap, refreshNow, setNotice])

  // Event-driven lock screen driven by Electron `main` `powerMonitor` / window focus events.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onIdleLock = (event: Event): void => {
      const detail = (event as CustomEvent<{ readonly reason?: string }>).detail
      const reason = typeof detail?.reason === 'string' ? detail.reason : 'idle-timeout'
      setWorkspaceLockReason(reason)
      setWorkspaceLocked(true)
      void postWorkspaceLock({ op: 'lock', reason })
    }
    window.addEventListener('sage-idle-lock', onIdleLock)
    return () => window.removeEventListener('sage-idle-lock', onIdleLock)
  }, [])

  const actOnAccount = async (action: 'login' | 'logout' | 'local-byok' | 'trial') => {
    if (accountBusy) return
    await runDesktopAccountAction({ action, setAccountBusy, setLoginConverging, setNotice, withdraw, refreshAccount })
  }

  const lockWorkspace = (reason = 'manual', passphrase?: string): void => {
    setWorkspaceLockReason(reason)
    setWorkspaceLocked(true)
    void postWorkspaceLock({ op: 'lock', reason, ...(passphrase === undefined ? {} : { passphrase }) }).then((outcome) => {
      if (outcome.kind === 'ok') {
        setWorkspaceLocked(outcome.locked)
        setWorkspaceLockReason(outcome.reason)
      }
    })
  }

  const unlockWorkspace = async (passphrase = ''): Promise<WorkspaceUnlockResult> => {
    const outcome = await postWorkspaceLock({ op: 'unlock', passphrase })
    if (outcome.kind === 'ok') {
      setWorkspaceLocked(outcome.locked)
      setWorkspaceLockReason(outcome.reason)
      return { ok: true }
    }
    if (outcome.kind === 'refused') {
      const message = outcome.code === 'workspace-lock-passphrase-required'
        ? '请输入解锁口令。'
        : '解锁口令不正确，工作区保持锁定。'
      return { ok: false, code: outcome.code, message }
    }
    // Fixture/preview mode without main workspace-lock backend: preserve interactive preview unlock.
    setWorkspaceLocked(false)
    setWorkspaceLockReason(null)
    return { ok: true }
  }

  return {
    accountRead,
    accountBusy,
    loginConverging,
    refreshAccount,
    actOnAccount,
    workspaceLocked,
    workspaceLockReason,
    lockWorkspace,
    unlockWorkspace,
  }
}
