/**
 * PM06 (ADR-0532): Two-Phase Zero-Trust Install Preview & Single-Use Confirmation Token Service.
 *
 * Mirrors `dsh-community-market`'s install security boundary:
 * 1. Renderer submits only `(sourceId, itemId)` — never raw package specs or shell commands.
 * 2. Main resolves the item from its own observed catalog index, verifies blacklist & Desktop
 *    self-owned protection, fetches `https://registry.npmjs.org/<pkg>/latest`, checks exact
 *    stable version, safe relative `dsh.bundle.patch` path, and `0.2.2-rc.5` peer compatibility.
 * 3. Mints a 5-minute single-use `previewId` bound to the current `activeGeneration`.
 * 4. `consume()` immediately burns `previewId` (anti-replay) and rejects generation drift
 *    (`stale-preview`) before handing exact `{ name, spec, mountId }` to the install pipeline.
 */
import { randomBytes } from 'node:crypto'

import { dshPeerOk, type DshPeerStatus } from '../../profile/dsh-peer-compat.js'
import { SAGE_PLUGIN_BLACKLIST, type MarketCatalogItem } from './catalog-service.js'
import { safeFetchJson, safeFetchText, type MarketFetchImpl } from './safe-fetch.js'
import { isRecord } from '../../base/record.js'
import { SAGE_DSH_PEER_VERSION } from '../../base/dsh-peer-version.js'

const PREVIEW_TTL_MS = 5 * 60_000
const MAX_SKILL_MD_BYTES = 256 * 1024
const STABLE_SEMVER = /^\d+\.\d+\.\d+$/u
const SELF_OWNED_BUNDLES = new Set([
  'dsh-plugin-desktop',
  'dsh-plugin-desktop-beta',
  'dsh-community-market',
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
])

export interface InstallPreviewRecord {
  readonly previewId: string
  readonly kind: 'plugin' | 'skill'
  readonly sourceId: string
  readonly itemId: string
  readonly packageName: string
  readonly displayName: string
  readonly resolvedVersion: string
  readonly installSpec: string
  readonly mountId: string
  readonly bundlePatchPath: string | null
  readonly peerStatus: DshPeerStatus
  readonly peerRange: string | null
  readonly exclusiveOwnerWarning: string | null
  readonly permissions: string
  readonly activeGeneration: string | null
  readonly expiresAt: string
  readonly skillFiles?: readonly { readonly path: string; readonly content: string }[]
}

export type InstallPreviewOutcome =
  | { readonly ok: true; readonly preview: InstallPreviewRecord }
  | { readonly ok: false; readonly code: string; readonly message: string }

export type InstallPreviewConsumeOutcome =
  | { readonly ok: true; readonly preview: InstallPreviewRecord }
  | { readonly ok: false; readonly code: 'preview-not-found' | 'preview-expired' | 'stale-preview'; readonly message: string }

/** Safe relative `dsh.bundle.patch` validation: no leading `/`, no `..`, no NUL or backslashes. */
export function isSafeRelativeBundlePatch(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > 200 || trimmed.startsWith('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return false
  }
  const segments = trimmed.split('/')
  return segments.every((seg) => seg !== '' && seg !== '..')
}

function deriveMountId(packageName: string, fallbackId: string): string {
  const cleaned = (fallbackId || packageName)
    .toLowerCase()
    .replace(/^@[^/]+\//u, '')
    .replace(/^dsh-(?:plugin-)?/u, '')
    .replace(/[^a-z0-9-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48)
  return /^[a-z0-9][a-z0-9-]{0,63}$/u.test(cleaned) ? cleaned : `ext-${randomBytes(4).toString('hex')}`
}

export function createInstallPreviewService(deps: {
  readonly lookupObservedItem: (sourceId: string, itemId: string) => MarketCatalogItem | undefined
  readonly getActiveGeneration: () => string | null
  readonly fetchImpl?: MarketFetchImpl
  readonly nowMs?: () => number
}) {
  const nowMs = deps.nowMs ?? (() => Date.now())
  const pending = new Map<string, { readonly record: InstallPreviewRecord; readonly expiresAtMs: number }>()

  const pruneExpired = () => {
    const now = nowMs()
    for (const [id, entry] of pending) {
      if (entry.expiresAtMs <= now) pending.delete(id)
    }
  }

  return {
    async preview(input: { readonly sourceId: string; readonly itemId: string }): Promise<InstallPreviewOutcome> {
      pruneExpired()
      const item = deps.lookupObservedItem(input.sourceId, input.itemId)
      if (item === undefined) {
        return { ok: false, code: 'preview-item-unobserved', message: '未在当前已观测目录中找到该条目，请刷新目录后重试。' }
      }
      if (item.blacklistedReason !== null || SAGE_PLUGIN_BLACKLIST[item.name] !== undefined) {
        return {
          ok: false,
          code: 'plugin-blacklisted',
          message: item.blacklistedReason ?? SAGE_PLUGIN_BLACKLIST[item.name]!,
        }
      }
      if (!item.installable) {
        return {
          ok: false,
          code: 'item-not-auto-installable',
          message: item.nonInstallableReason ?? '该条目不满足自动安装条件。',
        }
      }

      const activeGeneration = deps.getActiveGeneration()
      const expiresAtMs = nowMs() + PREVIEW_TTL_MS
      const expiresAt = new Date(expiresAtMs).toISOString()

      // Skill preview path: validate bundled or fetched SKILL.md (<= 256 KB, UTF-8)
      if (item.kind === 'skill') {
        let skillFiles = item.skillFiles
        if (skillFiles === undefined || skillFiles.length === 0) {
          if (item.skillMdUrl === undefined || item.skillMdUrl === null) {
            return { ok: false, code: 'skill-payload-missing', message: '该技能条目缺少 SKILL.md 载荷。' }
          }
          const fetched = await safeFetchText(item.skillMdUrl, {
            ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
            maxBytes: MAX_SKILL_MD_BYTES,
            accept: 'text/markdown, text/plain;q=0.9',
          })
          if (!fetched.ok) return { ok: false, code: fetched.code, message: fetched.message }
          skillFiles = [{ path: 'SKILL.md', content: fetched.data }]
        }
        const previewId = `prv_${randomBytes(16).toString('hex')}`
        const record: InstallPreviewRecord = {
          previewId,
          kind: 'skill',
          sourceId: item.sourceId,
          itemId: item.id,
          packageName: item.name,
          displayName: item.displayName,
          resolvedVersion: item.version ?? '1.0.0',
          installSpec: item.name,
          mountId: deriveMountId(item.name, item.id),
          bundlePatchPath: null,
          peerStatus: 'ok',
          peerRange: null,
          exclusiveOwnerWarning: null,
          permissions: item.permissions,
          activeGeneration,
          expiresAt,
          skillFiles,
        }
        pending.set(previewId, { record, expiresAtMs })
        return { ok: true, preview: record }
      }

      // Plugin preview path
      if (SELF_OWNED_BUNDLES.has(item.name)) {
        return { ok: false, code: 'plugin-self-owned-protected', message: '不能通过社区市场覆盖核心宿主内置包。' }
      }

      // Curated verified GitHub pin (e.g. seller-protocol)
      if (item.installSpec !== null && item.installSpec.startsWith('github:') && item.sourceId === 'sage-curated-plugins') {
        const previewId = `prv_${randomBytes(16).toString('hex')}`
        const record: InstallPreviewRecord = {
          previewId,
          kind: 'plugin',
          sourceId: item.sourceId,
          itemId: item.id,
          packageName: item.name,
          displayName: item.displayName,
          resolvedVersion: 'curated-pin',
          installSpec: item.installSpec,
          mountId: deriveMountId(item.name, item.id),
          bundlePatchPath: './cordis.patch.yml',
          peerStatus: item.peerStatus,
          peerRange: item.version,
          exclusiveOwnerWarning: item.exclusiveOwnerWarning,
          permissions: item.permissions,
          activeGeneration,
          expiresAt,
        }
        pending.set(previewId, { record, expiresAtMs })
        return { ok: true, preview: record }
      }

      // Standard npm `latest` manifest inspection (exact dsh-community-market security contract)
      const encodedName = item.name.split('/').map((seg, idx) =>
        idx === 0 && seg.startsWith('@') ? `@${encodeURIComponent(seg.slice(1))}` : encodeURIComponent(seg),
      ).join('/')
      const registryUrl = `https://registry.npmjs.org/${encodedName}/latest`
      const fetched = await safeFetchJson(registryUrl, deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl })
      if (!fetched.ok) return { ok: false, code: fetched.code, message: `无法从 npm 核验 ${item.name}：${fetched.message}` }
      if (!isRecord(fetched.data)) {
        return { ok: false, code: 'npm-manifest-invalid', message: 'npm 返回的包清单格式无效。' }
      }
      if (fetched.data.name !== item.name) {
        return { ok: false, code: 'npm-name-mismatch', message: `npm 返回包名 ${String(fetched.data.name)} 与目标 ${item.name} 不一致。` }
      }
      const version = typeof fetched.data.version === 'string' ? fetched.data.version.trim() : ''
      if (!STABLE_SEMVER.test(version)) {
        return { ok: false, code: 'npm-version-not-stable', message: `npm latest 版本「${version || '空'}」不是精确稳定版本号。` }
      }
      const dshMeta = isRecord(fetched.data.dsh) && isRecord(fetched.data.dsh.bundle) ? fetched.data.dsh.bundle : null
      const patchPath = dshMeta?.patch
      if (!isSafeRelativeBundlePatch(patchPath)) {
        return { ok: false, code: 'npm-bundle-patch-missing', message: '该 npm 包未声明合法的相对路径 dsh.bundle.patch，拒绝自动安装。' }
      }
      const enginesDsh = isRecord(fetched.data.engines) && typeof fetched.data.engines.dsh === 'string'
        ? fetched.data.engines.dsh.trim()
        : null
      const peerStatus = dshPeerOk(enginesDsh)
      if (peerStatus === 'incompatible') {
        return { ok: false, code: 'incompatible-version', message: `包 ${item.name}@${version} 声明的 engines.dsh（${enginesDsh ?? ''}）与当前基座 ${SAGE_DSH_PEER_VERSION} 不兼容。` }
      }

      const previewId = `prv_${randomBytes(16).toString('hex')}`
      const record: InstallPreviewRecord = {
        previewId,
        kind: 'plugin',
        sourceId: item.sourceId,
        itemId: item.id,
        packageName: item.name,
        displayName: item.displayName,
        resolvedVersion: version,
        installSpec: version,
        mountId: deriveMountId(item.name, item.id),
        bundlePatchPath: patchPath.trim(),
        peerStatus,
        peerRange: enginesDsh,
        exclusiveOwnerWarning: item.exclusiveOwnerWarning,
        permissions: item.permissions,
        activeGeneration,
        expiresAt,
      }
      pending.set(previewId, { record, expiresAtMs })
      return { ok: true, preview: record }
    },

    consume(previewId: string): InstallPreviewConsumeOutcome {
      const entry = pending.get(previewId)
      // Single-use burn: always delete immediately on lookup!
      pending.delete(previewId)
      if (entry === undefined) {
        return { ok: false, code: 'preview-not-found', message: '安装确认令牌不存在或已被使用。' }
      }
      if (entry.expiresAtMs <= nowMs()) {
        return { ok: false, code: 'preview-expired', message: '安装确认令牌已过期，请重新触发安装预检。' }
      }
      const currentGen = deps.getActiveGeneration()
      if (entry.record.activeGeneration !== currentGen) {
        return { ok: false, code: 'stale-preview', message: '确认期间运行世代已变更，请重新触发安装预检。' }
      }
      return { ok: true, preview: entry.record }
    },
  }
}
