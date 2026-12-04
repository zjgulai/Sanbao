/**
 * A27: Scrubbed Trajectory JSONL Exporter for Model Distillation & Offline Replay (any2skill Ch10).
 *
 * Exports only completed/accepted high-signal turns as OpenAI-compatible `.jsonl` lines while
 * scrubbing home paths, API keys, Bearer tokens, email addresses, and phone numbers.
 */
import { redactOutboundSecrets } from '../../product/models/relay-hub-engine.js'
import { scrubMachinePath } from '../settings/diagnostics-bundle.js'

export interface ExportableTrajectoryMessage {
  readonly role: 'system' | 'user' | 'assistant'
  readonly content: string
}

export interface ExportableTrajectorySession {
  readonly sessionId: string
  readonly preset?: string | null
  readonly status: 'completed' | 'accepted' | 'failed' | 'aborted'
  readonly messages: readonly ExportableTrajectoryMessage[]
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gu
const CN_PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/gu
const ABS_USER_PATH_RE = /\/(?:Users|home)\/[^\s"'<>]+/gu

export function scrubTrajectoryText(text: string): string {
  const secretRedacted = redactOutboundSecrets(text).redactedText
  const pathScrubbed = secretRedacted.replace(ABS_USER_PATH_RE, (m: string) => scrubMachinePath(m))
  return pathScrubbed
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(CN_PHONE_RE, '[REDACTED_PHONE]')
}

export function exportScrubbedTrajectoryJsonl(
  sessions: readonly ExportableTrajectorySession[],
): { readonly jsonl: string; readonly exportedCount: number; readonly skippedCount: number } {
  const lines: string[] = []
  let skippedCount = 0

  for (const session of sessions) {
    if ((session.status !== 'completed' && session.status !== 'accepted') || session.messages.length < 2) {
      skippedCount += 1
      continue
    }
    const cleaned = session.messages
      .filter((m) => m.content.trim() !== '')
      .map((m) => ({
        role: m.role,
        content: scrubTrajectoryText(m.content),
      }))
    if (cleaned.length < 2) {
      skippedCount += 1
      continue
    }
    lines.push(JSON.stringify({
      schema: 'sage.trajectory.distill.v1',
      preset: session.preset ?? 'default',
      messages: cleaned,
    }))
  }

  return {
    jsonl: lines.length === 0 ? '' : `${lines.join('\n')}\n`,
    exportedCount: lines.length,
    skippedCount,
  }
}
