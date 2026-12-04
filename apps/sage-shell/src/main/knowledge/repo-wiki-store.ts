/**
 * A07 / E2E-02: On-demand controlled `repoWiki` repository scanner & persistent index.
 *
 * Security & performance bounds:
 * - Never auto-scans on read paths; only scans on explicit `generate()`.
 * - Ignores `node_modules`, `.git`, `dist`, `.venv`.
 * - Rejects symlinked repository roots and skips inner symlink entries (`lstatSync` + `O_NOFOLLOW`).
 * - Bounds scan count to `REPO_WIKI_MAX_FILES` (256) and reads to `REPO_WIKI_MAX_FILE_BYTES` (64 KiB).
 * - Corrupt index refuses overwrites unless `recoverCorrupt: true` backs up the damaged file first.
 */
import {
  closeSync,
  constants,
  copyFileSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
} from 'node:fs'
import { extname, join, posix } from 'node:path'

import type { RepoWikiPageKind } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const REPO_WIKI_SCHEMA = 'sage.knowledge.repo-wiki.v1'
export const REPO_WIKI_MAX_FILES = 256
export const REPO_WIKI_MAX_FILE_BYTES = 64 * 1024

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', '.venv'])
const KEY_ENTRY_NAMES = new Set([
  'package.json',
  'tsconfig.json',
  'readme.md',
  'agents.md',
  'index.ts',
  'index.tsx',
  'index.js',
  'main.ts',
  'main.py',
  'app.ts',
  'app.tsx',
  'cargo.toml',
  'pyproject.toml',
  'go.mod',
])

export interface RepoWikiPage {
  readonly id: RepoWikiPageKind
  readonly kind: RepoWikiPageKind
  readonly title: string
  readonly summary: string
  readonly body: string
}

export interface RepoWikiCard {
  readonly modulePath: string
  readonly fileCount: number
  readonly sampleFiles: readonly string[]
  readonly summary: string
}

export interface RepoWikiRecord {
  readonly workspaceId: string
  readonly title: string
  readonly status: 'generated' | 'failed'
  readonly failureCode?: string
  readonly pageCount: number
  readonly cardCount: number
  readonly scannedFiles: number
  readonly skippedSymlinks: number
  readonly truncated: boolean
  readonly updatedAt: string
  readonly pages: readonly RepoWikiPage[]
  readonly cards: readonly RepoWikiCard[]
}

export type RepoWikiSnapshot =
  | { readonly state: 'read'; readonly projects: readonly RepoWikiRecord[] }
  | { readonly state: 'unavailable'; readonly reason: 'repo-wiki-store-unavailable' }

export interface RepoWikiGenerateInput {
  readonly workspaceId: string
  readonly title: string
  readonly repoRoot: string
  readonly now?: string
  readonly recoverCorrupt?: boolean
}

export type RepoWikiStoreGenerateOutcome =
  | { readonly state: 'generated'; readonly project: RepoWikiRecord }
  | { readonly state: 'failed'; readonly code: string; readonly project: RepoWikiRecord }
  | { readonly state: 'unavailable'; readonly reason: 'repo-wiki-store-unavailable' }

export interface RepoWikiStore {
  readonly read: () => RepoWikiSnapshot
  readonly generate: (input: RepoWikiGenerateInput) => RepoWikiStoreGenerateOutcome
}

export function repoWikiIndexPath(root: string): string {
  return join(root, DATA_FILES.repoWikiIndex)
}

function isPageKind(value: unknown): value is RepoWikiPageKind {
  return value === 'overview' || value === 'module-tree' || value === 'key-entries' || value === 'tech-stack'
}

function parsePage(value: unknown): RepoWikiPage | null {
  if (!isRecord(value)) return null
  if (!isPageKind(value.kind) || typeof value.id !== 'string' || typeof value.title !== 'string') return null
  if (typeof value.summary !== 'string' || typeof value.body !== 'string') return null
  return { id: value.kind, kind: value.kind, title: value.title, summary: value.summary, body: value.body }
}

function parseCard(value: unknown): RepoWikiCard | null {
  if (!isRecord(value) || typeof value.modulePath !== 'string' || typeof value.summary !== 'string') return null
  if (typeof value.fileCount !== 'number' || !Number.isSafeInteger(value.fileCount) || value.fileCount < 0) return null
  if (!Array.isArray(value.sampleFiles) || value.sampleFiles.some((f) => typeof f !== 'string')) return null
  return {
    modulePath: value.modulePath,
    fileCount: value.fileCount,
    sampleFiles: value.sampleFiles as string[],
    summary: value.summary,
  }
}

function parseRecord(value: unknown): RepoWikiRecord | null {
  if (!isRecord(value)) return null
  const { workspaceId, title, status, pageCount, cardCount, scannedFiles, skippedSymlinks, truncated, updatedAt } = value
  if (typeof workspaceId !== 'string' || workspaceId === '') return null
  if (typeof title !== 'string' || title === '') return null
  if (status !== 'generated' && status !== 'failed') return null
  if (value.failureCode !== undefined && typeof value.failureCode !== 'string') return null
  if (typeof pageCount !== 'number' || !Number.isSafeInteger(pageCount) || pageCount < 0) return null
  if (typeof cardCount !== 'number' || !Number.isSafeInteger(cardCount) || cardCount < 0) return null
  if (typeof scannedFiles !== 'number' || !Number.isSafeInteger(scannedFiles) || scannedFiles < 0) return null
  if (typeof skippedSymlinks !== 'number' || !Number.isSafeInteger(skippedSymlinks) || skippedSymlinks < 0) return null
  if (typeof truncated !== 'boolean' || typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  if (!Array.isArray(value.pages) || !Array.isArray(value.cards)) return null
  const pages: RepoWikiPage[] = []
  for (const p of value.pages) {
    const parsed = parsePage(p)
    if (parsed === null) return null
    pages.push(parsed)
  }
  const cards: RepoWikiCard[] = []
  for (const c of value.cards) {
    const parsed = parseCard(c)
    if (parsed === null) return null
    cards.push(parsed)
  }
  return {
    workspaceId,
    title,
    status,
    ...(typeof value.failureCode === 'string' ? { failureCode: value.failureCode } : {}),
    pageCount,
    cardCount,
    scannedFiles,
    skippedSymlinks,
    truncated,
    updatedAt,
    pages,
    cards,
  }
}

function readIndexRecords(file: string): { readonly state: 'absent' | 'ok'; readonly records: readonly RepoWikiRecord[] } | { readonly state: 'corrupt' } {
  let stat
  try {
    stat = lstatSync(file)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { state: 'absent', records: [] }
      : { state: 'corrupt' }
  }
  if (stat.isSymbolicLink() || !stat.isFile()) return { state: 'corrupt' }
  try {
    const fd = openSync(file, O_RDONLY | O_NOFOLLOW)
    let raw = ''
    try {
      const bytes = readFileSync(fd)
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) return { state: 'corrupt' }
      raw = decoded
    } finally {
      closeSync(fd)
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== REPO_WIKI_SCHEMA || !Array.isArray(parsed.projects)) {
      return { state: 'corrupt' }
    }
    const records: RepoWikiRecord[] = []
    for (const entry of parsed.projects) {
      const rec = parseRecord(entry)
      if (rec === null) return { state: 'corrupt' }
      records.push(rec)
    }
    return { state: 'ok', records }
  } catch {
    return { state: 'corrupt' }
  }
}

function readBoundedText(absPath: string): { readonly kind: 'text'; readonly content: string } | { readonly kind: 'binary' | 'error' } {
  try {
    const fd = openSync(absPath, O_RDONLY | O_NOFOLLOW)
    try {
      const buf = Buffer.allocUnsafe(REPO_WIKI_MAX_FILE_BYTES)
      const bytesRead = readSync(fd, buf, 0, REPO_WIKI_MAX_FILE_BYTES, 0)
      const slice = buf.subarray(0, bytesRead)
      if (slice.includes(0)) return { kind: 'binary' }
      return { kind: 'text', content: slice.toString('utf8') }
    } finally {
      closeSync(fd)
    }
  } catch {
    return { kind: 'error' }
  }
}

interface ScannedFile {
  readonly relPath: string
  readonly content: string | null
}

function scanRepository(repoRoot: string): {
  readonly files: readonly ScannedFile[]
  readonly inspectedCount: number
  readonly skippedSymlinks: number
  readonly truncated: boolean
} {
  const files: ScannedFile[] = []
  let inspectedCount = 0
  let skippedSymlinks = 0
  let truncated = false

  const walk = (absDir: string, relDir: string): void => {
    if (truncated) return
    let entries
    try {
      entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))
    } catch {
      return
    }
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue
      const absPath = join(absDir, entry.name)
      const relPath = relDir === '' ? entry.name : posix.join(relDir, entry.name)
      let st
      try {
        st = lstatSync(absPath)
      } catch {
        continue
      }
      if (st.isSymbolicLink()) {
        skippedSymlinks += 1
        continue
      }
      if (st.isDirectory()) {
        walk(absPath, relPath)
        if (truncated) return
        continue
      }
      if (!st.isFile()) continue
      if (inspectedCount >= REPO_WIKI_MAX_FILES) {
        truncated = true
        return
      }
      inspectedCount += 1
      const read = readBoundedText(absPath)
      files.push({ relPath, content: read.kind === 'text' ? read.content : null })
    }
  }

  walk(repoRoot, '')
  return { files, inspectedCount, skippedSymlinks, truncated }
}

function buildWikiArtifact(
  input: { readonly workspaceId: string; readonly title: string; readonly updatedAt: string },
  scan: ReturnType<typeof scanRepository>,
): RepoWikiRecord {
  const moduleBuckets = new Map<string, string[]>()
  const extCounts = new Map<string, number>()
  const keyEntries: string[] = []
  let packageSummary = ''

  for (const file of scan.files) {
    const segs = file.relPath.split('/')
    const topGroup = segs.length > 1 ? segs[0]! : '(root)'
    const bucket = moduleBuckets.get(topGroup) ?? []
    bucket.push(file.relPath)
    moduleBuckets.set(topGroup, bucket)

    const ext = extname(file.relPath).toLowerCase() || '(no-ext)'
    extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1)

    const base = segs[segs.length - 1]!.toLowerCase()
    if (KEY_ENTRY_NAMES.has(base)) keyEntries.push(file.relPath)

    if (file.relPath === 'package.json' && file.content !== null) {
      try {
        const pkg: unknown = JSON.parse(file.content)
        if (isRecord(pkg)) {
          const deps = isRecord(pkg.dependencies) ? Object.keys(pkg.dependencies) : []
          const devDeps = isRecord(pkg.devDependencies) ? Object.keys(pkg.devDependencies) : []
          const scripts = isRecord(pkg.scripts) ? Object.keys(pkg.scripts) : []
          packageSummary = [
            typeof pkg.name === 'string' ? `包名: ${pkg.name}` : '',
            deps.length > 0 ? `运行时依赖: ${deps.slice(0, 20).join(', ')}` : '',
            devDeps.length > 0 ? `开发依赖: ${devDeps.slice(0, 20).join(', ')}` : '',
            scripts.length > 0 ? `脚本: ${scripts.slice(0, 12).join(', ')}` : '',
          ].filter(Boolean).join('\n')
        }
      } catch {
        // Ignore malformed package.json while keeping file entry
      }
    }
  }

  const cards: RepoWikiCard[] = [...moduleBuckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .slice(0, 24)
    .map(([modulePath, members]) => ({
      modulePath,
      fileCount: members.length,
      sampleFiles: members.slice(0, 6),
      summary: `包含 ${String(members.length)} 个文件：${members.slice(0, 3).join('、')}`,
    }))

  const topExtList = [...extCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([ext, count]) => `${ext} (${String(count)})`)

  const pages: readonly RepoWikiPage[] = [
    {
      id: 'overview',
      kind: 'overview',
      title: '项目概览',
      summary: `共扫描 ${String(scan.inspectedCount)} 个文件，识别 ${String(cards.length)} 个顶层模块${scan.truncated ? '（已达 256 文件上限截断）' : ''}。`,
      body: `工作区：${input.title}\n扫描文件：${String(scan.inspectedCount)}\n跳过符号链接：${String(scan.skippedSymlinks)}`,
    },
    {
      id: 'module-tree',
      kind: 'module-tree',
      title: '目录模块树',
      summary: `收录 ${String(cards.length)} 个模块分组。`,
      body: cards.map((c) => `- ${c.modulePath}: ${String(c.fileCount)} 文件`).join('\n') || '无目录结构',
    },
    {
      id: 'key-entries',
      kind: 'key-entries',
      title: '关键入口',
      summary: `识别 ${String(keyEntries.length)} 个关键配置或入口文件。`,
      body: keyEntries.slice(0, 24).map((p) => `- ${p}`).join('\n') || '未检测到标准入口文件',
    },
    {
      id: 'tech-stack',
      kind: 'tech-stack',
      title: '技术栈清单',
      summary: `文件类型分布：${topExtList.slice(0, 4).join('、') || '无'}`,
      body: [packageSummary, topExtList.length > 0 ? `语言/扩展分布：${topExtList.join('、')}` : ''].filter(Boolean).join('\n\n') || '无显式清单',
    },
  ]

  return {
    workspaceId: input.workspaceId,
    title: input.title,
    status: 'generated',
    pageCount: pages.length,
    cardCount: cards.length,
    scannedFiles: scan.inspectedCount,
    skippedSymlinks: scan.skippedSymlinks,
    truncated: scan.truncated,
    updatedAt: input.updatedAt,
    pages,
    cards,
  }
}

export function createRepoWikiStore(root: string): RepoWikiStore {
  const indexPath = repoWikiIndexPath(root)

  const writeProjects = (projects: readonly RepoWikiRecord[], updatedAt: string): boolean =>
    writeAtomicJson0600(indexPath, { schemaVersion: REPO_WIKI_SCHEMA, updatedAt, projects }).ok

  return {
    read() {
      const loaded = readIndexRecords(indexPath)
      if (loaded.state === 'corrupt') return { state: 'unavailable', reason: 'repo-wiki-store-unavailable' }
      return { state: 'read', projects: loaded.records }
    },
    generate(input) {
      const now = input.now ?? new Date().toISOString()
      const loaded = readIndexRecords(indexPath)
      if (loaded.state === 'corrupt') {
        if (input.recoverCorrupt !== true) {
          return { state: 'unavailable', reason: 'repo-wiki-store-unavailable' }
        }
        try {
          copyFileSync(indexPath, `${indexPath}.corrupt.${String(Date.now())}`)
        } catch {
          // Best-effort backup before resetting damaged index
        }
      }

      const existing = loaded.state === 'corrupt' ? [] : loaded.records
      const recordAndFail = (code: string): RepoWikiStoreGenerateOutcome => {
        const failedProject: RepoWikiRecord = {
          workspaceId: input.workspaceId.trim() || 'invalid-workspace',
          title: input.title.trim() || '未命名仓库',
          status: 'failed',
          failureCode: code,
          pageCount: 0,
          cardCount: 0,
          scannedFiles: 0,
          skippedSymlinks: 0,
          truncated: false,
          updatedAt: now,
          pages: [],
          cards: [],
        }
        if (input.workspaceId.trim() !== '') {
          const next = [...existing.filter((p) => p.workspaceId !== failedProject.workspaceId), failedProject]
          if (!writeProjects(next, now)) {
            return { state: 'unavailable', reason: 'repo-wiki-store-unavailable' }
          }
        }
        return { state: 'failed', code, project: failedProject }
      }

      if (input.workspaceId.trim() === '' || input.title.trim() === '' || !input.repoRoot.startsWith('/') || input.repoRoot.includes('\u0000')) {
        return recordAndFail('repo-wiki-root-invalid')
      }
      let rootStat
      try {
        rootStat = lstatSync(input.repoRoot)
      } catch {
        return recordAndFail('repo-wiki-root-invalid')
      }
      if (rootStat.isSymbolicLink()) return recordAndFail('repo-wiki-symlink-forbidden')
      if (!rootStat.isDirectory()) return recordAndFail('repo-wiki-root-invalid')

      const scan = scanRepository(input.repoRoot)
      const project = buildWikiArtifact({ workspaceId: input.workspaceId.trim(), title: input.title.trim(), updatedAt: now }, scan)
      const nextProjects = [...existing.filter((p) => p.workspaceId !== project.workspaceId), project]
      if (!writeProjects(nextProjects, now)) {
        return { state: 'unavailable', reason: 'repo-wiki-store-unavailable' }
      }
      return { state: 'generated', project }
    },
  }
}
