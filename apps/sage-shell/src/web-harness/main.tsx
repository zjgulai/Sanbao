import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { DesktopPage } from '../product/app/desktop/page.js'
import { ExcelDiffPanel } from '../product/app/desktop/windows/excel-diff-panel.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import { SAGE_DESKTOP_CSS } from '../product/app/desktop/styles.js'
import { DesktopErrorBoundary } from '../product/app/desktop/ui/error-boundary.js'
import { HarnessInspectorBar } from './HarnessInspectorBar.js'
import { HarnessOnionSkinLayer } from './HarnessOnionSkinOverlay.js'
import { M4_SETTINGS_INITIAL_PANE, type M4ScenarioId } from './harness-scenario-presets-m4.js'
import { createHarnessFixtureStore } from './harness-fixtures.js'
import { H2_EXCEL_DIFF_REVIEW_FIXTURE } from './harness-scenario-presets-h2.js'
import { M5_EXCEL_DIFF_REVIEW_FIXTURE } from './harness-scenario-presets-m5.js'
import { HARNESS_STYLES_CSS } from './harness-styles.js'
import { installHarnessTransport } from './harness-transport.js'
import {
  applyHarnessDocumentAttrs,
  readHarnessUrlState,
  resolveHarnessViewportSpec,
  serializeHarnessUrlState,
  syncHarnessUrlState,
  type HarnessUrlState,
} from './url-state.js'

interface GlobalWithSageWebAssetBase {
  __SAGE_WEB_ASSET_BASE__?: string
}
;(globalThis as unknown as GlobalWithSageWebAssetBase).__SAGE_WEB_ASSET_BASE__ = '.'

const INITIAL_URL_STATE = readHarnessUrlState(typeof window !== 'undefined' ? window.location.search : '')

if (typeof document !== 'undefined') {
  applyHarnessDocumentAttrs(document.documentElement, INITIAL_URL_STATE)
}

let notifyExternalPreferenceSync: ((patch: Partial<HarnessUrlState>) => void) | null = null

const fixtureStore = createHarnessFixtureStore({
  initialState: INITIAL_URL_STATE,
  onPreferencesUpdated: (patch) => {
    notifyExternalPreferenceSync?.(patch)
  },
})

const transport = installHarnessTransport({
  store: fixtureStore,
  initialState: INITIAL_URL_STATE,
})

function HarnessShell(): ReactNode {
  const [urlState, setUrlState] = useState<HarnessUrlState>(INITIAL_URL_STATE)
  const [replayNonce, setReplayNonce] = useState(0)
  const [navResetNonce, setNavResetNonce] = useState(0)
  const [onionBlinking, setOnionBlinking] = useState(false)
  const prevScenarioRef = useRef(INITIAL_URL_STATE.scenario)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  const applyPatch = useCallback((patch: Partial<HarnessUrlState>) => {
    let pageChangedExternally = false
    setUrlState((prev) => {
      pageChangedExternally = patch.page !== undefined && patch.page !== prev.page
      const next: HarnessUrlState = { ...prev, ...patch }
      transport.updateState(next)
      syncHarnessUrlState(next)
      if (typeof document !== 'undefined') {
        applyHarnessDocumentAttrs(document.documentElement, next)
      }
      return next
    })
    if (pageChangedExternally) {
      setNavResetNonce((n) => n + 1)
    }
  }, [])

  useEffect(() => {
    notifyExternalPreferenceSync = (patch) => {
      setUrlState((prev) => {
        if (prev.theme === (patch.theme ?? prev.theme) && prev.colorMode === (patch.colorMode ?? prev.colorMode)) {
          return prev
        }
        const next: HarnessUrlState = { ...prev, ...patch }
        syncHarnessUrlState(next)
        if (typeof document !== 'undefined') {
          applyHarnessDocumentAttrs(document.documentElement, next)
        }
        return next
      })
    }
    return () => {
      notifyExternalPreferenceSync = null
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    if (!urlState.embedded) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'sage-wh:onion-blink', blinking: onionBlinking },
        window.location.origin,
      )
      return undefined
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const payload = event.data as { type?: unknown; blinking?: unknown } | null
      if (payload?.type === 'sage-wh:onion-blink') {
        setOnionBlinking(payload.blinking === true)
      }
    }
    window.addEventListener('message', onMessage)
    return () => { window.removeEventListener('message', onMessage) }
  }, [onionBlinking, urlState.embedded])

  const handleDesktopPageChange = useCallback((page: Page) => {
    setUrlState((prev) => {
      if (prev.page === page) return prev
      const next: HarnessUrlState = { ...prev, page }
      transport.updateState(next)
      syncHarnessUrlState(next)
      return next
    })
  }, [])

  const handleReplay = useCallback(() => {
    transport.replayScenario()
    setReplayNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    if (prevScenarioRef.current !== urlState.scenario) {
      prevScenarioRef.current = urlState.scenario
      transport.replayScenario()
      setReplayNonce((n) => n + 1)
    }
  }, [urlState.scenario])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
    const timers: Array<ReturnType<typeof setTimeout>> = []
    if (urlState.scenario === 'a20c-store-access-plan') {
      timers.push(setTimeout(() => {
        window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
          detail: { planCode: 'AP-20261219-DEMO1' },
        }))
      }, 60))
    } else if (urlState.scenario === 'A11-companion-browser') {
      timers.push(setTimeout(() => {
        const closedRail = document.querySelector('[data-rail="closed"] button.side-panel-toggle')
        if (closedRail instanceof HTMLButtonElement) closedRail.click()
        timers.push(setTimeout(() => {
          const tabs = Array.from(document.querySelectorAll<HTMLElement>('.artifact-rail [role="tab"]'))
          const browserTab = tabs.find((el) => el.textContent?.trim() === '浏览器')
          if (browserTab instanceof HTMLElement) browserTab.click()
        }, 40))
      }, 60))
    } else if (urlState.scenario === '16c-workspace-undo-stack') {
      let step = 0
      let attempts = 0
      const maxAttempts = 15
      const poll = (): void => {
        attempts += 1
        if (step === 0) {
          const openBtn = document.querySelector<HTMLButtonElement>('[data-workspace-id="workspace:demo"] button[aria-label^="进入工作区 "]')
          if (openBtn instanceof HTMLElement) {
            openBtn.click()
            step = 1
          }
        }
        if (step === 1) {
          const filesTab = document.getElementById('ws-detail-tab-files')
          if (filesTab instanceof HTMLElement) {
            filesTab.click()
            step = 2
          }
        }
        if (step === 2) {
          const stackBtn = document.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')
          if (stackBtn !== null) {
            if (stackBtn.getAttribute('aria-expanded') === 'false') stackBtn.click()
            return
          }
        }
        if (attempts < maxAttempts) {
          timers.push(setTimeout(poll, 40))
        }
      }
      timers.push(setTimeout(poll, 40))
    } else if (urlState.scenario === 'm5-41-kb-graph') {
      timers.push(setTimeout(() => {
        const tab = document.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="知识图谱"]')
        if (tab !== null) tab.click()
      }, 60))
    } else if (urlState.scenario === 'm5-42-kb-auth-scope') {
      timers.push(setTimeout(() => {
        const tab = document.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="授权范围"]')
        if (tab !== null) tab.click()
      }, 60))
    } else if (urlState.scenario === 'm5-39b-kb-dualmode-5state') {
      timers.push(setTimeout(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="创建外部连接知识库"]')
        if (btn !== null) btn.click()
      }, 60))
    } else if (urlState.scenario === 'm5-32b-wizard-step6-sandbox') {
      let step = 0
      let attempts = 0
      const poll = (): void => {
        attempts += 1
        if (step === 0) {
          const btn = document.querySelector<HTMLButtonElement>('button[aria-label="新建专家"]')
          if (btn !== null) {
            btn.click()
            step = 1
          }
        } else {
          const stepBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
            .find((el) => el.textContent?.includes('测试验证') === true)
          if (stepBtn !== undefined) {
            stepBtn.click()
            return
          }
        }
        if (attempts < 15) timers.push(setTimeout(poll, 40))
      }
      timers.push(setTimeout(poll, 40))
    } else if (urlState.scenario === 'm5-33-expert-profile') {
      let attempts = 0
      const poll = (): void => {
        attempts += 1
        const cards = Array.from(document.querySelectorAll<HTMLButtonElement>('.experts-page button'))
        const target = cards.find((el) => el.textContent?.includes('律衡') === true)
          ?? cards.find((el) => el.getAttribute('aria-label')?.startsWith('查看专家 ') === true)
        if (target !== undefined) {
          target.click()
          return
        }
        if (attempts < 15) timers.push(setTimeout(poll, 40))
      }
      timers.push(setTimeout(poll, 40))
    } else if (urlState.scenario === 'm5-a14c-ext-refresh-failed') {
      let attempts = 0
      const poll = (): void => {
        attempts += 1
        if (document.body.innerText.includes('PPT 生成')) {
          const refreshBtn = document.querySelector<HTMLButtonElement>('button[aria-label="刷新扩展"]')
            ?? Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((el) => el.textContent?.trim() === '刷新')
          if (refreshBtn !== undefined) {
            refreshBtn.click()
            return
          }
        }
        if (attempts < 15) timers.push(setTimeout(poll, 40))
      }
      timers.push(setTimeout(poll, 40))
    } else if (urlState.scenario === 'm5-a16b-uninstall-impact') {
      let attempts = 0
      const poll = (): void => {
        attempts += 1
        const target = Array.from(document.querySelectorAll<HTMLButtonElement>('.extensions-page button'))
          .find((el) => el.textContent?.includes('Nexscope') === true)
        if (target !== undefined) {
          target.click()
          return
        }
        if (attempts < 15) timers.push(setTimeout(poll, 40))
      }
      timers.push(setTimeout(poll, 40))
    } else if (urlState.scenario === 'm5-a01p-market-prelaunch' || urlState.scenario === 'm5-a20b-market-install-toast' || urlState.scenario === 'm5-a21b-drawer-install-inline') {
      let step = 0
      let attempts = 0
      const poll = (): void => {
        attempts += 1
        if (step === 0) {
          const tab = document.getElementById('extensions-management-tab-市场')
          if (tab instanceof HTMLElement) {
            tab.click()
            step = 1
            if (urlState.scenario !== 'm5-a21b-drawer-install-inline') return
          }
        } else {
          const cardBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.extensions-page button'))
            .find((el) => el.textContent?.includes('BrowserSkill') === true || el.textContent?.trim() === '查看详情')
          if (cardBtn !== undefined) {
            cardBtn.click()
            return
          }
        }
        if (attempts < 15) timers.push(setTimeout(poll, 40))
      }
      timers.push(setTimeout(poll, 40))
    } else if (urlState.scenario === 'm5-55-preview-relay') {
      timers.push(setTimeout(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label^="查看成果详情 "]')
        if (btn !== null) btn.click()
      }, 60))
    }
    return () => {
      for (const timer of timers) clearTimeout(timer)
    }
  }, [urlState.scenario, replayNonce])

  const desktopKey = `${urlState.scenario}:${String(navResetNonce)}:${String(replayNonce)}`

  const g = globalThis as {
    __SAGE_SESSION_MEMORY_HINTS__?: readonly string[]
    __SAGE_SESSION_NEW_MEMORY_RECEIPT__?: { readonly memoryId: string; readonly summary: string } | null
  }
  if (urlState.scenario === 'm4-a06-memory-plan') {
    g.__SAGE_SESSION_MEMORY_HINTS__ = ['欧盟 EUR 结算并预留 19% VAT', '主图优先过律衡合规复核']
  } else {
    delete g.__SAGE_SESSION_MEMORY_HINTS__
  }
  if (urlState.scenario === 'm4-a08-memory-receipt') {
    g.__SAGE_SESSION_NEW_MEMORY_RECEIPT__ = { memoryId: 'mem-m4-1', summary: '默认按 EUR 结算并预留 19% VAT' }
  } else {
    delete g.__SAGE_SESSION_NEW_MEMORY_RECEIPT__
  }

  const m4InitialPane = M4_SETTINGS_INITIAL_PANE[urlState.scenario as M4ScenarioId]
  const h1PageProps = {
    ...(m4InitialPane !== undefined ? { initialSettingsPane: m4InitialPane } : {}),
    ...(urlState.scenario === '81-enterprise-offboarding' ? { initialSettingsPane: 'enterprise-offboarding' as const } : {}),
    ...(urlState.scenario === '68b-appearance-switched' ? { initialSettingsPane: 'appearance' as const } : {}),
    ...(urlState.scenario === '01b-startup-gate'
      ? {
          startupSecurityGate: {
            code: 'non-empty-unbound-dir' as const,
            rootPath: '~/Library/Application Support/Sage',
            onConfirmBind: () => undefined,
            onPickEmptyDir: () => undefined,
            onExit: () => undefined,
          },
        }
      : {}),
  }

  const renderCanvasSurface = () => {
    if ((urlState.scenario === '55b-excel-cell-diff' || urlState.scenario === 'm5-55b-excel-diff-5col') && urlState.page === '成果') {
      const review = urlState.scenario === 'm5-55b-excel-diff-5col' ? M5_EXCEL_DIFF_REVIEW_FIXTURE : H2_EXCEL_DIFF_REVIEW_FIXTURE
      return (
        <div className="sage-wh-55b-wrap">
          <ExcelDiffPanel
            key={desktopKey}
            reviewId={review.reviewId}
            initialReview={review}
            embedded={true}
            onClose={() => applyPatch({ scenario: 'streaming-chat', page: '新任务' })}
          />
        </div>
      )
    }
    return (
      <DesktopPage
        key={desktopKey}
        initialPage={urlState.page}
        onPageChange={handleDesktopPageChange}
        {...h1PageProps}
      />
    )
  }

  if (urlState.embedded) {
    return (
      <div className="sage-wh-canvas" data-onion-blink={onionBlinking ? 'true' : 'false'}>
        <DesktopErrorBoundary>
          {renderCanvasSurface()}
        </DesktopErrorBoundary>
        <HarnessOnionSkinLayer state={urlState} blinking={onionBlinking} />
      </div>
    )
  }

  const viewportSpec = resolveHarnessViewportSpec(urlState.viewport)
  const iframeSrc = viewportSpec.width !== null && typeof window !== 'undefined'
    ? serializeHarnessUrlState({ ...urlState, embedded: true, hud: 'hidden' }, window.location.href)
    : null

  return (
    <div className="sage-wh-shell" data-harness-mode={urlState.mode}>
      <HarnessInspectorBar
        state={urlState}
        onChange={applyPatch}
        onReplayScenario={handleReplay}
        blinking={onionBlinking}
        onBlinkChange={setOnionBlinking}
      />
      <div className="sage-wh-body">
        {iframeSrc !== null && viewportSpec?.width != null && viewportSpec?.height != null
          ? (
              <div className="sage-wh-stage">
                <iframe
                  ref={iframeRef}
                  className="sage-wh-iframe"
                  src={iframeSrc}
                  title={`Sage 视口断点模拟 ${viewportSpec.label}`}
                  style={{ width: `${String(viewportSpec.width)}px`, height: `${String(viewportSpec.height)}px` }}
                />
              </div>
            )
          : (
              <div className="sage-wh-canvas" data-onion-blink={onionBlinking ? 'true' : 'false'}>
                <DesktopErrorBoundary>
                  {renderCanvasSurface()}
                </DesktopErrorBoundary>
                <HarnessOnionSkinLayer state={urlState} blinking={onionBlinking} />
              </div>
            )}
      </div>
    </div>
  )
}

const container = typeof document !== 'undefined' ? document.getElementById('sage-desktop-root') : null
if (container !== null) {
  const desktopStyle = document.createElement('style')
  desktopStyle.dataset.sageDesktopStyles = 'true'
  desktopStyle.textContent = SAGE_DESKTOP_CSS
  document.head.append(desktopStyle)

  const harnessStyle = document.createElement('style')
  harnessStyle.dataset.webHarnessStyles = 'true'
  harnessStyle.textContent = HARNESS_STYLES_CSS
  document.head.append(harnessStyle)

  createRoot(container).render(<HarnessShell />)
}
