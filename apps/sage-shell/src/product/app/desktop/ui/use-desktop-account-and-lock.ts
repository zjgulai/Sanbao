/** Wave M4 (ADR-0695): Account bootstrap/convergence + event-driven workspace lock state,
 *  extracted from `page.tsx` to relieve line pressure (`<= 670L`) with zero idle timers. */
import { useEffect, useRef, useState } from 'react'

import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

const KNOWLEDGE_BASES_PATH = '/.sage/knowledge/bases'
import type { DesktopBootstrapRead } from '../client/client.js'
import { runDesktopAccountAction } from '../login-page.js'
import {
  CLOUD_AUTH_INVALIDATED_EVENT,
  dispatchCloudAuthInvalidated,
  isAuthInvalidationCode,
  resolveProjectionAuthInvalidationCode,
} from '../settings/cloud-account-section.js'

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
  | { readonly kind: 'refused'; readonly code: string; readonly message?: string }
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
    if (response.ok && parsed.state === 'saved' && isRecord(parsed.workspaceLock)) {
      const lock = parsed.workspaceLock
      return {
        kind: 'ok',
        locked: lock.locked === true,
        reason: typeof lock.reason === 'string' ? lock.reason : null,
        hasPassphrase: lock.hasPassphrase === true,
      }
    }
    if (typeof parsed.code === 'string' && parsed.code.startsWith('workspace-lock-')) {
      return {
        kind: 'refused',
        code: parsed.code,
        ...(typeof parsed.message === 'string' && parsed.message !== '' ? { message: parsed.message } : {}),
      }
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

export interface ProjectedWorkspaceLock {
  readonly locked: boolean
  readonly reason: string | null
  readonly lockedAt: string | null
  readonly hasPassphrase: boolean
}

export {
  CLOUD_AUTH_INVALIDATED_EVENT,
  dispatchCloudAuthInvalidated,
  isAuthInvalidationCode,
  resolveProjectionAuthInvalidationCode,
}

export function useDesktopAccountAndLock({
  readBootstrap,
  withdraw,
  refreshNow,
  setNotice,
  desktopBlockedCode,
  projectedWorkspaceLock,
}: {
  readonly readBootstrap: () => Promise<DesktopBootstrapRead>
  readonly withdraw: () => void
  readonly refreshNow: () => void
  readonly setNotice: (text: string) => void
  readonly desktopBlockedCode?: string | null | undefined
  readonly projectedWorkspaceLock?: ProjectedWorkspaceLock | undefined
}) {
  const [accountRead, setAccountRead] = useState<DesktopBootstrapRead | { readonly kind: 'loading' }>({ kind: 'loading' })
  const [accountBusy, setAccountBusy] = useState(false)
  const [loginConverging, setLoginConverging] = useState(false)
  const [eventStaleCode, setEventStaleCode] = useState<string | null>(null)
  const [workspaceLocked, setWorkspaceLocked] = useState(projectedWorkspaceLock?.locked === true)
  const [workspaceLockReason, setWorkspaceLockReason] = useState<string | null>(projectedWorkspaceLock?.locked === true ? projectedWorkspaceLock.reason : null)
  const accountReadSeqRef = useRef(0)

  const refreshAccount = async (opts?: { readonly silent?: boolean; readonly preserveStale?: boolean }) => {
    const seq = ++accountReadSeqRef.current
    if (!opts?.silent) setAccountRead({ kind: 'loading' })
    const next = await readBootstrap().catch((): DesktopBootstrapRead => ({ kind: 'unavailable', code: null }))
    if (seq !== accountReadSeqRef.current) return
    setAccountRead((prev) => {
      if (
        opts?.preserveStale === true
        && prev.kind === 'read'
        && prev.state.auth === 'signed-in'
        && next.kind === 'read'
        && next.state.auth === 'signed-out'
      ) {
        return {
          kind: 'read',
          state: {
            ...prev.state,
            runtime: next.state.runtime,
            theme: next.state.theme,
            density: next.state.density,
            identityFailure: next.state.identityFailure,
            trialActive: next.state.trialActive,
          },
        }
      }
      return next
    })
    if (
      !opts?.preserveStale
      && next.kind === 'read'
      && next.state.auth === 'signed-in'
      && !next.state.identityFailure
      && (next.state as { readonly displayName?: string | null }).displayName !== '本机密钥模式'
    ) {
      setEventStaleCode(null)
    }
  }
  const refreshAccountRef = useRef(refreshAccount)
  refreshAccountRef.current = refreshAccount

  useEffect(() => { void refreshAccountRef.current() }, [readBootstrap])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onCloudAuthInvalidated = (event: Event): void => {
      const rawCode = (event as CustomEvent<{ readonly code?: unknown }>).detail?.code
      const code = typeof rawCode === 'string' && rawCode.trim() !== '' ? rawCode.trim() : 'desktop-token-revoked'
      setEventStaleCode(code)
      void refreshAccountRef.current({ silent: true, preserveStale: true })
    }
    window.addEventListener(CLOUD_AUTH_INVALIDATED_EVENT, onCloudAuthInvalidated)
    return () => window.removeEventListener(CLOUD_AUTH_INVALIDATED_EVENT, onCloudAuthInvalidated)
  }, [])

  useEffect(() => {
    if (isAuthInvalidationCode(desktopBlockedCode)) void refreshAccountRef.current({ silent: true })
  }, [desktopBlockedCode])

  // Wave D8.5 (69b): hydrate persisted workspace lock state directly from `/.sage/state`
  // (`runtimeCapabilities.workspaceLock`) with zero extra mount fetch calls.
  useEffect(() => {
    if (projectedWorkspaceLock === undefined) return
    setWorkspaceLocked(projectedWorkspaceLock.locked)
    setWorkspaceLockReason(projectedWorkspaceLock.locked ? projectedWorkspaceLock.reason : null)
  }, [projectedWorkspaceLock?.locked, projectedWorkspaceLock?.reason])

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
            if (
              next.state.auth === 'signed-in'
              && (next.state as { readonly displayName?: string | null }).displayName !== '本机密钥模式'
            ) {
              clearInterval(timer)
              setLoginConverging(false)
              setEventStaleCode(null)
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
    if (action === 'logout' || action === 'local-byok') setEventStaleCode(null)
    await runDesktopAccountAction({ action, setAccountBusy, setLoginConverging, setNotice, withdraw, refreshAccount })
  }

  const lockWorkspace = (reason = 'manual', passphrase?: string): void => {
    setWorkspaceLockReason(reason)
    setWorkspaceLocked(true)
    void postWorkspaceLock({ op: 'lock', reason, ...(passphrase === undefined ? {} : { passphrase }) }).then((outcome) => {
      if (outcome.kind === 'ok') {
        setWorkspaceLocked(outcome.locked)
        setWorkspaceLockReason(outcome.reason)
        refreshNow()
      }
    })
  }

  const unlockWorkspace = async (passphrase = ''): Promise<WorkspaceUnlockResult> => {
    const outcome = await postWorkspaceLock({ op: 'unlock', passphrase })
    if (outcome.kind === 'ok') {
      setWorkspaceLocked(outcome.locked)
      setWorkspaceLockReason(outcome.reason)
      if (!outcome.locked) {
        refreshNow()
        return { ok: true }
      }
      return { ok: false, code: 'workspace-lock-still-locked', message: '工作区仍处于锁定状态，请重试。' }
    }
    if (outcome.kind === 'refused') {
      const message = outcome.message
        ?? (outcome.code === 'workspace-lock-passphrase-required'
          ? '请输入解锁口令。'
          : '解锁口令不正确，工作区保持锁定。')
      return { ok: false, code: outcome.code, message }
    }
    // Fail-closed: never bypass workspace lock when main-process verification is unavailable or returns 503.
    return { ok: false, code: 'workspace-lock-unavailable', message: '安全锁服务暂不可用，无法验证口令，工作区保持锁定。' }
  }

  const authStaleCode = isAuthInvalidationCode(desktopBlockedCode) ? desktopBlockedCode : eventStaleCode

  return {
    accountRead,
    accountBusy,
    authStaleCode,
    loginConverging,
    refreshAccount,
    actOnAccount,
    workspaceLocked,
    workspaceLockReason,
    lockWorkspace,
    unlockWorkspace,
  }
}
