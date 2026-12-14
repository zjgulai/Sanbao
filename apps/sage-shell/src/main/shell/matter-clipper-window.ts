/** SAGE-W4-03: the Instant Clipper HUD window and its matter-inbox archive writer.
 *
 * One home for both halves, because the window is the writer's only caller. The window is a real
 * second OS window over the privileged `dsh-app` document, pinned to `#matter-clipper`, built by
 * `createIsolatedSageWindow` so the webPreferences / window-open / navigation invariants stay in
 * one place. The writer is the DATA_FILES closed writer `matterClipperInboxByMatter` (ADR-0582):
 * two 0600 files in a 0700 inbox under `$SAGE_ROOT/matters/<matterId>/inbox/`, guarded by the path
 * jail (ADR-0652 D7), plus a best-effort row in the disposable recall index (ADR-0667). Zero
 * `process.env`, zero writes outside the root, nothing thrown at the caller — every refusal is a
 * coded result the renderer can word in plain Chinese.
 */
import { chmodSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { BrowserWindow } from 'electron'

import type { MatterClipperSnapshot } from '../../appservice/contracts.js'
import { SAGE_APP_ORIGIN, SAGE_MATTER_CLIPPER_HASH } from '../../product/contracts.js'
import { sha256Hex } from '../../profile/digest.js'
import { isUnderRoot } from '../../profile/root-identity.js'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import type { RecallIndexSqlite } from '../../persistence/recall-index-sqlite.js'
import { assertSafePath } from '../security/path-jail.js'
import { createIsolatedSageWindow } from './window.js'


export const MATTER_CLIPPER_HASH = SAGE_MATTER_CLIPPER_HASH


type ClipArchiveResult =
  | { readonly ok: true; readonly relPath: string; readonly absolutePath: string }
  | { readonly ok: false; readonly code: 'ERR_CLIPPER_MATTER_ID_INVALID' | 'ERR_CLIPPER_TARGET_OUTSIDE_ROOT' | 'ERR_CLIPPER_PERSISTENCE_FAILED' }

export function matterClipperDocumentUrl(): string {
  return `${SAGE_APP_ORIGIN}/index.html#matter-clipper`
}

/** Only the exact clipper document is a legal navigation target for this window. */
export function isMatterClipperNavigation(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'dsh-app:' && parsed.hostname === 'app' && parsed.port === ''
      && parsed.search === '' && (parsed.pathname === '/' || parsed.pathname === '/index.html')
      && parsed.hash === MATTER_CLIPPER_HASH
  } catch {
    return false
  }
}

export function createMatterClipperWindow(options: {
  readonly parent: () => BrowserWindow | null
}): { readonly open: () => boolean; readonly current: () => BrowserWindow | null; readonly close: () => void } {
  let window: BrowserWindow | null = null
  let firstReveal = true

  const close = (): void => {
    if (window !== null && !window.isDestroyed()) window.destroy()
    window = null; firstReveal = true
  }

  const open = (): boolean => {
    if (window !== null && !window.isDestroyed()) { window.show(); window.focus(); return true }
    const parent = options.parent()
    if (parent === null || parent.isDestroyed()) return false
    window = createIsolatedSageWindow({
      parent,
      width: 560,
      height: 460,
      minWidth: 380,
      minHeight: 280,
      allowNavigation: isMatterClipperNavigation,
    })
    const created = window
    created.once('ready-to-show', () => {
      if (!created.isDestroyed() && firstReveal) {
        firstReveal = false
        created.show()
      }
    })
    created.on('closed', () => { window = null; firstReveal = true })
    void created.loadURL(matterClipperDocumentUrl()).catch(() => undefined)
    return true
  }

  return { open, current: () => (window !== null && !window.isDestroyed() ? window : null), close }
}

const MATTER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u
const canonicalRoot = (path: string): string => {
  try { return realpathSync.native(path) } catch { return resolve(path) }
}

function num(value: number, digits: number): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '—'
}

function clipMarkdown(title: string, archivedAt: string, matterId: string, s: MatterClipperSnapshot): string {
  const head = title === '' ? '# 剪贴快照' : `# 剪贴快照 · ${title}`
  return `${head}

- 事项：${matterId}
- 归档时间：${archivedAt}
- 站点：${s.market}
- 售价：${num(s.grossUnitPrice, 2)}
- 净毛利率：${num(s.netMarginPct, 2)}%
- 保本 ROAS：${num(s.breakEvenRoas, 2)}
- 建议目标拿货价：¥${num(s.recommendedTargetUnitCostCny, 2)}
- 计费重：${num(s.chargeableWeightKg, 3)} kg
- 单件净利：${num(s.netProfitUnit, 2)}

## 剪贴原文

${s.sourceText}
`
}

/** Persist one clipped snapshot into the matter inbox. The recall upsert is best-effort by design. */
export function archiveClipSnapshotToMatterInbox(options: {
  readonly sageRoot: string
  readonly matterId: string
  readonly snapshot: MatterClipperSnapshot
  readonly now?: () => string
  readonly recall?: RecallIndexSqlite | null
}): ClipArchiveResult {
  if (!MATTER_ID_RE.test(options.matterId)) return { ok: false, code: 'ERR_CLIPPER_MATTER_ID_INVALID' }
  const target = join(options.sageRoot, 'matters', options.matterId, 'inbox')
  let canonical: string
  try {
    canonical = assertSafePath(target, { allowedRoots: [options.sageRoot], realpath: realpathSync.native })
  } catch {
    return { ok: false, code: 'ERR_CLIPPER_TARGET_OUTSIDE_ROOT' }
  }
  if (!isUnderRoot(canonical, canonicalRoot(options.sageRoot))) return { ok: false, code: 'ERR_CLIPPER_TARGET_OUTSIDE_ROOT' }
  const snapshot = options.snapshot
  const archivedAt = options.now?.() ?? new Date().toISOString()
  const stamp = archivedAt.replace(/[:.]/gu, '-')
  const title = snapshot.title?.trim() ?? ''
  const jsonName = `${stamp}-clip.json`
  const jsonPath = join(target, jsonName)
  const jsonText = `${JSON.stringify({
    schema: 'sage.matter.clip-snapshot.v1',
    matterId: options.matterId,
    archivedAt,
    title: title === '' ? null : title,
    snapshot,
  }, null, 2)}\n`
  const markdown = clipMarkdown(title, archivedAt, options.matterId, snapshot)
  try {
    mkdirSync(target, { recursive: true, mode: 0o700 })
    chmodSync(target, 0o700)
    const jsonWrite = writeAtomicBytes0600(jsonPath, jsonText)
    const markdownWrite = writeAtomicBytes0600(join(target, `${stamp}-clip.md`), markdown)
    if (!jsonWrite.ok || !markdownWrite.ok) return { ok: false, code: 'ERR_CLIPPER_PERSISTENCE_FAILED' }
  } catch {
    return { ok: false, code: 'ERR_CLIPPER_PERSISTENCE_FAILED' }
  }

  const relPath = `matters/${options.matterId}/inbox/${jsonName}`
  const recall = options.recall
  if (recall !== null && recall !== undefined) {
    try {
      recall.upsertDocument({
        docId: `clip:${options.matterId}:${stamp}`,
        matterId: options.matterId,
        market: snapshot.market,
        title: title === '' ? '剪贴快照' : title,
        relPath,
        fileSha256: sha256Hex(jsonText),
        byteSize: Buffer.byteLength(jsonText, 'utf8'),
        bodyText: markdown,
      })
    } catch {
      // ADR-0667: the recall index is disposable. A failed upsert never undoes a written snapshot.
    }
  }
  return { ok: true, relPath, absolutePath: jsonPath }
}
