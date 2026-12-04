import type { ReactNode } from 'react'
import { DESKTOP_COPY } from './ui/copy-catalog.js'
import { Icon, SageBrandLogo, type DesktopIconName } from './ui/icons.js'

/** What Sage does, in the user's words. Each line is backed by a shipped capability: the
 *  kickoff confirmation card, the 53-seat expert catalogue (a catalogue, not a multi-expert
 *  runtime — so the line says "find", not "collaborate"), and the approval / acceptance flow. */
const POINTS: readonly { readonly icon: DesktopIconName, readonly title: string, readonly detail: string }[] = [
  { icon: 'compose', title: '交办一件事', detail: '写下目标，Sage 先和你核对方案再开始做。' },
  { icon: 'team', title: '按岗位找专家', detail: '53 位内置专家，覆盖选品、广告、供应链与合规。' },
  { icon: 'check', title: '关键步骤你拍板', detail: '拿不准的决定会停下来问你，成果确认后再收尾。' },
]

/** The first-run frame shared by 登录 (S001) and 首次引导 (S002): a brand column that says what
 *  the product does, and a task column that holds the one thing to do next. The brand column
 *  doubles as the window's drag handle (the native title bar is hidden). */
export function FirstRunFrame({ screen, className, children }: {
  readonly screen: 'S001' | 'S002'
  readonly className: string
  readonly children: ReactNode
}): ReactNode {
  return <div className={`sage-desktop first-run ${className}`} data-sage-screen={screen}>
    <aside className="first-run-brand" aria-label="Sage 简介">
      <SageBrandLogo width={110} height={48} />
      {/* Two spans keep the sentence contiguous in text while breaking it at a phrase boundary. */}
      <p className="first-run-tagline"><span>{DESKTOP_COPY.firstRun.brandTaglineTop}</span><span>{DESKTOP_COPY.firstRun.brandTaglineBottom}</span></p>
      <ul className="first-run-points">
        {POINTS.map((point) => <li key={point.title}>
          <Icon name={point.icon} size={18} />
          <div><strong>{point.title}</strong><span>{point.detail}</span></div>
        </li>)}
      </ul>
    </aside>
    <main className="first-run-main">{children}</main>
  </div>
}
