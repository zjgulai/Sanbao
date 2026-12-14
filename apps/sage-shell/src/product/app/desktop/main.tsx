import { useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { excelDiffReviewIdFromHash, SAGE_MATTER_CLIPPER_HASH } from '../../contracts.js'
import { DesktopPage } from './page.js'
import { SAGE_DESKTOP_CSS } from './styles.js'
import { DesktopErrorBoundary } from './ui/error-boundary.js'
import { ExcelDiffPanel } from './windows/excel-diff-panel.js'
import { StandaloneMatterClipperWindow } from './windows/standalone-clipper-window.js'

function DesktopMount({ container }: { readonly container: HTMLElement }): ReactNode {
  useEffect(() => {
    container.dataset.sageDesktopMounted = 'true'
    return () => { delete container.dataset.sageDesktopMounted }
  }, [container])
  return <DesktopErrorBoundary><DesktopPage /></DesktopErrorBoundary>
}

const container = document.getElementById('sage-desktop-root')
if (container) {
  const reviewId = excelDiffReviewIdFromHash(window.location.hash)
  const clipperWindow = window.location.hash === SAGE_MATTER_CLIPPER_HASH
  const style = document.createElement('style')
  style.dataset.sageDesktopStyles = 'true'
  style.textContent = SAGE_DESKTOP_CSS
  document.head.append(style)
  createRoot(container).render(reviewId === null
    ? clipperWindow
      ? <DesktopErrorBoundary><StandaloneMatterClipperWindow /></DesktopErrorBoundary>
      : <DesktopMount container={container} />
    : <DesktopErrorBoundary><ExcelDiffPanel reviewId={reviewId} /></DesktopErrorBoundary>)
}
