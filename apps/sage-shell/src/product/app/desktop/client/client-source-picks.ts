import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** BR-65: ask main to pick one import source. Main owns the dialog, the
 *  admission and the token; the renderer only echoes the pick outcome. */
export type DesktopImportPick =
  | { readonly ok: true, readonly fileName: string, readonly text: string, readonly token: string }
  | { readonly ok: false, readonly cancelled: boolean, readonly code: string | null }

export async function pickDesktopImportSource(): Promise<DesktopImportPick> {
  try {
    const response = await fetch('/.sage/knowledge/import-source-pick', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    if (isRecord(result) && result.state === 'picked'
      && typeof result.fileName === 'string' && typeof result.text === 'string' && typeof result.token === 'string') {
      return { ok: true, fileName: result.fileName, text: result.text, token: result.token }
    }
    if (isRecord(result) && result.state === 'cancelled') return { ok: false, cancelled: true, code: null }
    return {
      ok: false, cancelled: false,
      code: isRecord(result) && typeof result.code === 'string' && result.code !== '' ? result.code : 'source-pick-unavailable',
    }
  } catch {
    return { ok: false, cancelled: false, code: 'source-pick-unavailable' }
  }
}

/** BR-65: ask main to pick one skill bundle directory. */
export type DesktopSkillPick =
  | {
      readonly ok: true
      readonly dirName: string
      readonly id: string | null
      readonly version: string
      readonly fileCount: number
      readonly skipped: readonly string[]
      readonly token: string
    }
  | { readonly ok: false, readonly cancelled: boolean, readonly code: string | null }

export async function pickDesktopSkillSource(): Promise<DesktopSkillPick> {
  try {
    const response = await fetch('/.sage/extensions/skill-source-pick', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    if (isRecord(result) && result.state === 'picked'
      && typeof result.dirName === 'string' && typeof result.version === 'string'
      && typeof result.token === 'string' && typeof result.fileCount === 'number'
      && Array.isArray(result.skipped)) {
      return {
        ok: true,
        dirName: result.dirName,
        id: typeof result.id === 'string' ? result.id : null,
        version: result.version,
        fileCount: result.fileCount,
        skipped: result.skipped.filter((item): item is string => typeof item === 'string'),
        token: result.token,
      }
    }
    if (isRecord(result) && result.state === 'cancelled') return { ok: false, cancelled: true, code: null }
    return {
      ok: false, cancelled: false,
      code: isRecord(result) && typeof result.code === 'string' && result.code !== '' ? result.code : 'source-pick-unavailable',
    }
  } catch {
    return { ok: false, cancelled: false, code: 'source-pick-unavailable' }
  }
}
