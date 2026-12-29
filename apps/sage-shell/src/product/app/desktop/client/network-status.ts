/**
 * UX-W3-3 (ADR-0638): Reactive browser/renderer network status hook.
 *
 * Tracks `navigator.onLine` and `online`/`offline` window events so the desktop shell can
 * switch to read-only offline presentation immediately and re-sync automatically on reconnect.
 */
import { useEffect, useState } from 'react'

export interface DesktopNetworkStatus {
  readonly online: boolean
}

const NETWORK_ERROR_TOAST_RE = /网络|断网|离线|offline|enotfound|err_internet_disconnected|fetch failed|unreachable|timeout|超时|无法连接|连接中断/iu

function readNavigatorOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return true
  return navigator.onLine
}

export function isOfflineModeActive(): boolean {
  return !readNavigatorOnline()
}

/** Quiet-flight offline guard: suppress noisy red network-error toasts while offline. */
export function shouldSuppressNetworkErrorToast(message: string, offline: boolean = isOfflineModeActive()): boolean {
  if (!offline) return false
  return NETWORK_ERROR_TOAST_RE.test(message)
}

export function useNetworkStatus(onReconnect?: () => void): DesktopNetworkStatus {
  const [online, setOnline] = useState<boolean>(readNavigatorOnline)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleOnline = () => {
      setOnline(true)
      onReconnect?.()
    }
    const handleOffline = () => {
      setOnline(false)
    }
    setOnline(readNavigatorOnline())
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [onReconnect])

  return { online }
}
