/** Wave M4 (ADR-0695): Account bootstrap/convergence + event-driven workspace lock state,
 *  extracted from `page.tsx` to relieve line pressure (`<= 670L`) with zero idle timers. */
import { useEffect, useRef, useState } from 'react'

import type { DesktopBootstrapRead } from '../client/client.js'
import { runDesktopAccountAction } from '../login-page.js'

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
      setWorkspaceLockReason(typeof detail?.reason === 'string' ? detail.reason : 'idle-timeout')
      setWorkspaceLocked(true)
    }
    window.addEventListener('sage-idle-lock', onIdleLock)
    return () => window.removeEventListener('sage-idle-lock', onIdleLock)
  }, [])

  const actOnAccount = async (action: 'login' | 'logout' | 'local-byok' | 'trial') => {
    if (accountBusy) return
    await runDesktopAccountAction({ action, setAccountBusy, setLoginConverging, setNotice, withdraw, refreshAccount })
  }

  const lockWorkspace = (reason = 'manual'): void => {
    setWorkspaceLockReason(reason)
    setWorkspaceLocked(true)
  }

  const unlockWorkspace = (): void => {
    setWorkspaceLocked(false)
    setWorkspaceLockReason(null)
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
