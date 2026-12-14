/** Quit-activity classifier extracted from main/index.ts (line-budget contract). */
import { projectBusinessMatter } from '../../domain/business-matter.js'
import type { SessionChannelStatus } from '../../appservice/contracts.js'
import type { SessionPromptMatterRead } from '../session/session-prompt-attempt-store.js'
import { classifyQuitMatter, type QuitActivity } from '../main-boot-resilience.js'

export function createReadQuitActivity(deps: {
  readonly selectedMatterRef: () => string | undefined
  readonly readMatter: (matterRef: string) => SessionPromptMatterRead | undefined
  readonly readSessionChannel: (matterRef: string) => Promise<SessionChannelStatus>
}): () => Promise<QuitActivity> {
  return async () => {
    try {
      const matterRef = deps.selectedMatterRef()
      if (matterRef === undefined) return classifyQuitMatter({ kind: 'absent' })
      const quitMatterRead = deps.readMatter(matterRef)
      if (quitMatterRead === undefined) return classifyQuitMatter({ kind: 'unreadable' })
      if ('denied' in quitMatterRead) return classifyQuitMatter({ kind: 'absent' })
      const projection = projectBusinessMatter(quitMatterRead.matter)
      let execution: 'idle' | 'executing' | undefined
      try {
        const status = await deps.readSessionChannel(matterRef)
        if (status.state === 'read') execution = status.execution
        else if (status.state === 'no-session') execution = 'idle'
      } catch {
        execution = undefined
      }
      return classifyQuitMatter({
        kind: 'present',
        activeAttemptId: projection.activeAttemptId,
        attempts: projection.attempts,
        execution,
      })
    } catch {
      return { kind: 'unknown', code: 'session-attempt-status-unavailable' }
    }
  }
}
