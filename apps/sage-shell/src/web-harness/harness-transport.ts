import { isRecord } from '../base/record.js'
import type { HarnessFixtureStore } from './harness-fixtures.js'
import { HARNESS_OFFLINE_LOCKED, type HarnessUrlState } from './url-state.js'

export interface HarnessTransportController {
  readonly updateState: (next: HarnessUrlState) => void
  readonly replayScenario: () => void
  readonly getStore: () => HarnessFixtureStore
  readonly uninstall: () => void
}

function resolveRequestUrl(input: RequestInfo | URL): URL | null {
  const origin = typeof window !== 'undefined' && typeof window.location?.href === 'string'
    ? window.location.href
    : 'http://127.0.0.1/'
  try {
    if (typeof input === 'string') return new URL(input, origin)
    if (input instanceof URL) return input
    return new URL(input.url, origin)
  } catch {
    return null
  }
}

async function readRequestBody(input: RequestInfo | URL, init?: RequestInit): Promise<string | null> {
  if (typeof init?.body === 'string') return init.body
  if (init?.body !== undefined && init.body !== null) return null
  if (typeof Request !== 'undefined' && input instanceof Request) {
    try {
      return await input.clone().text()
    } catch {
      return null
    }
  }
  return null
}

export function installHarnessTransport(options: {
  readonly store: HarnessFixtureStore
  readonly initialState: HarnessUrlState
  readonly nativeFetch?: typeof fetch
}): HarnessTransportController {
  const nativeFetch = options.nativeFetch ?? globalThis.fetch.bind(globalThis)
  let current = options.initialState

  const wrappedFetch: typeof fetch = async (input, init) => {
    const parsedUrl = resolveRequestUrl(input)
    if (parsedUrl === null || !parsedUrl.pathname.startsWith('/.sage/')) {
      if (
        HARNESS_OFFLINE_LOCKED
        && typeof window !== 'undefined'
        && parsedUrl !== null
        && parsedUrl.origin !== window.location.origin
      ) {
        return new Response(null, { status: 403, statusText: 'Offline Locked' })
      }
      return nativeFetch(input, init)
    }

    if (!HARNESS_OFFLINE_LOCKED && current.mode === 'live') {
      const target = current.apiOrigin !== ''
        ? `${current.apiOrigin}${parsedUrl.pathname}${parsedUrl.search}`
        : `./_live_proxy${parsedUrl.pathname}${parsedUrl.search}`
      const method = init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
      const forwardInit: RequestInit = {
        method,
        ...(init?.headers !== undefined ? { headers: init.headers } : {}),
        ...(init?.body !== undefined ? { body: init.body } : {}),
        ...(init?.signal !== undefined ? { signal: init.signal } : {}),
        ...(init?.cache !== undefined ? { cache: init.cache } : {}),
      }
      return nativeFetch(target, forwardInit)
    }

    const method = (init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase()
    const rawBody = method === 'GET' || method === 'HEAD' ? null : await readRequestBody(input, init)
    let jsonBody: Record<string, unknown> | null = null
    if (rawBody !== null && rawBody.trim() !== '') {
      try {
        const parsed: unknown = JSON.parse(rawBody)
        if (isRecord(parsed)) jsonBody = parsed
      } catch {
        jsonBody = null
      }
    }
    return options.store.handleRequest(parsedUrl, {
      method,
      body: jsonBody,
      ...(init?.signal == null ? {} : { signal: init.signal }),
    })
  }

  globalThis.fetch = wrappedFetch

  return {
    updateState: (next) => {
      current = next
      options.store.syncState(next)
    },
    replayScenario: () => {
      options.store.resetScenarioStream()
    },
    getStore: () => options.store,
    uninstall: () => {
      globalThis.fetch = nativeFetch
    },
  }
}
