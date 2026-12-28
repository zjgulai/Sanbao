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
import { D85_SETTINGS_INITIAL_PANE, type D85ScenarioId } from './harness-scenario-presets-d85.js'
import { writeSessionWindowBag } from '../product/app/desktop/session/session-window-bag.js'
import { createHarnessFixtureStore } from './harness-fixtures.js'
import { H2_EXCEL_DIFF_REVIEW_FIXTURE } from './harness-scenario-presets-h2.js'
import { M5_EXCEL_DIFF_REVIEW_FIXTURE } from './harness-scenario-presets-m5.js'
import { scheduleM5ScenarioAutoDrive } from './harness-m5-autodrive.js'
import { scheduleM61ScenarioAutoDrive } from './harness-m61-autodrive.js'
import { renderM61HarnessSurface } from './harness-m61-surfaces.js'
import { renderU3HarnessSurface } from './harness-u3-surfaces.js'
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
  writeSessionWindowBag({ textScale: INITIAL_URL_STATE.scale })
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
  const prevStageModeRef = useRef(INITIAL_URL_STATE.stageMode)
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
        writeSessionWindowBag({ textScale: next.scale })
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
    } else if (urlState.stageMode !== undefined && urlState.stageMode !== '') {
      if (prevStageModeRef.current !== urlState.stageMode) {
        prevStageModeRef.current = urlState.stageMode
        const mode = urlState.stageMode
        const title = mode === 'companion-browser' ? '受控伴随浏览器' : mode === 'parallel-subruns' ? '并行执行指挥板' : '实时交付舞台'
        timers.push(setTimeout(() => {
          window.dispatchEvent(new CustomEvent('sage:open-artifact-stage', {
            detail: { kind: mode, title },
          }))
        }, 40))
      }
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
    } else if (!scheduleM5ScenarioAutoDrive(urlState.scenario, timers)) {
      scheduleM61ScenarioAutoDrive(urlState.scenario, timers)
    }
    return () => {
      for (const timer of timers) clearTimeout(timer)
    }
  }, [urlState.scenario, urlState.stageMode, replayNonce])

  const desktopKey = `${urlState.scenario}:${urlState.d4Scene ?? ''}:${String(navResetNonce)}:${String(replayNonce)}`

  const g = globalThis as {
    __SAGE_STAGE_MODE__?: string
    __SAGE_SESSION_MEMORY_HINTS__?: readonly string[]
    __SAGE_SESSION_NEW_MEMORY_RECEIPT__?: { readonly memoryId: string; readonly summary: string } | null
  }
  if (urlState.stageMode !== undefined && urlState.stageMode !== '') {
    g.__SAGE_STAGE_MODE__ = urlState.stageMode
  } else {
    delete g.__SAGE_STAGE_MODE__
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
    ?? D85_SETTINGS_INITIAL_PANE[urlState.scenario as D85ScenarioId]
  const h1PageProps = {
    ...(m4InitialPane !== undefined ? { initialSettingsPane: m4InitialPane } : {}),
    ...(urlState.scenario === '81-enterprise-offboarding' ? { initialSettingsPane: 'enterprise-offboarding' as const } : {}),
    ...(urlState.scenario === '68b-appearance-switched' || urlState.scenario === 'm61-68-settings-appearance'
      ? { initialSettingsPane: 'appearance' as const }
      : {}),
  }

  const renderCanvasSurface = () => {
    if (urlState.scenario === 'm5-55b-excel-diff-5col' && urlState.page === '成果') {
      const review = M5_EXCEL_DIFF_REVIEW_FIXTURE
      return (
        <>
          <DesktopPage
            key={desktopKey}
            initialPage={urlState.page}
            onPageChange={handleDesktopPageChange}
            {...h1PageProps}
          />
          <div
            className="sage-excel-diff-backdrop"
            onClick={() => applyPatch({ scenario: 'streaming-chat', page: '新任务' })}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label="表格差异对照"
              className="sage-excel-diff-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <ExcelDiffPanel
                key={`${desktopKey}:55b`}
                reviewId={review.reviewId}
                initialReview={review}
                embedded={true}
                onClose={() => applyPatch({ scenario: 'streaming-chat', page: '新任务' })}
              />
            </section>
          </div>
        </>
      )
    }
    if (urlState.scenario === '55b-excel-cell-diff' && urlState.page === '成果') {
      const review = H2_EXCEL_DIFF_REVIEW_FIXTURE
      return (
        <div
          className="sage-excel-diff-backdrop"
          onClick={() => applyPatch({ scenario: 'streaming-chat', page: '新任务' })}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="表格差异对照"
            className="sage-excel-diff-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <ExcelDiffPanel
              key={desktopKey}
              reviewId={review.reviewId}
              initialReview={review}
              embedded={true}
              onClose={() => applyPatch({ scenario: 'streaming-chat', page: '新任务' })}
            />
          </section>
        </div>
      )
    }
    const desktopNode = (
      <DesktopPage
        key={desktopKey}
        initialPage={urlState.page}
        onPageChange={handleDesktopPageChange}
        {...h1PageProps}
      />
    )
    const u3Surface = renderU3HarnessSurface(urlState.scenario, desktopNode, (page) => applyPatch({ page }))
    if (u3Surface !== null) return u3Surface
    return renderM61HarnessSurface(urlState.scenario, desktopNode)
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
