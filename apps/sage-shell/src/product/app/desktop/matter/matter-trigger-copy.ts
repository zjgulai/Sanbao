/** W2 (2026-11-20): the one home for matter-trigger display copy. The same map was written
 *  twice — `MATTER_TRIGGER_LABEL` in workspace-and-matter-pages.tsx and `TRIGGER_LABEL` in
 *  matter-partition-page.tsx — equal only by luck (ADR-0009). Keyed by the contract kind so a
 *  new `DesktopMatterTrigger['kind']` fails typecheck here instead of silently rendering a raw
 *  enum inside a badge. */
import type { DesktopMatterTrigger } from '../client/client.js'

export const MATTER_TRIGGER_LABEL: Record<DesktopMatterTrigger['kind'], string> = {
  'attempt-unknown': '尝试结果未知',
  'attempt-failed': '尝试失败',
  'pending-inputs': '待继续输入',
}

/** `待继续输入×2 · 尝试失败` — the compact form list rows use; `count: null` stays bare. */
export function matterTriggerText(triggers: readonly DesktopMatterTrigger[]): string | null {
  if (triggers.length === 0) return null
  return triggers
    .map((trigger) => MATTER_TRIGGER_LABEL[trigger.kind] + (trigger.count === null ? '' : `×${String(trigger.count)}`))
    .join(' · ')
}
