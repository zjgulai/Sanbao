import type { ReactNode } from 'react'
import { useDesktopCopy } from './ui/i18n.js'
import { SageBrandLogo } from './ui/icons.js'

/** Stitch 2.7 (`app_01` / `app_02`, DESIGN.md §first-run): centered single-card first-run frame
 *  shared by 登录 (S001) and 首次引导 (S002), with zero left `<aside>` rail. */
export function FirstRunFrame({ screen, className, footer, children }: {
  readonly screen: 'S001' | 'S002'
  readonly className: string
  readonly footer?: ReactNode
  readonly children: ReactNode
}): ReactNode {
  const copy = useDesktopCopy()
  return <div className={`sage-desktop first-run ${className}`} data-sage-screen={screen}>
    <main className="first-run-main">
      <header className="first-run-brand" aria-label="Sage 简介">
        <SageBrandLogo width={96} height={42} />
        {/* Two spans keep the sentence contiguous in text while breaking it at a phrase boundary. */}
        <p className="first-run-tagline"><span>{copy.firstRun.brandTaglineTop}</span><span>{copy.firstRun.brandTaglineBottom}</span></p>
      </header>
      {children}
    </main>
    {footer === undefined ? null : <footer className="first-run-footer">{footer}</footer>}
  </div>
}
