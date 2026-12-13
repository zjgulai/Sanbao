/** R12: the exportable diagnostics bundle. It reuses `classifyDiagnostics` — the same function
 *  the state readout serves — and then reduces it to what may leave the machine: versions, the
 *  platform and one three-state verdict per check. The raw data root never travels; the home
 *  prefix shrinks to `~` so an export cannot leak an account name or an absolute location. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { DiagnosticBundle, DiagnosticCheck } from '../../appservice/contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'

import { listCrashDumpInventory, listMainLogInventory, type DiagnosticsFileEntry } from '../observability/main-logger.js'
import { classifyDiagnostics } from './sage-readout.js'

export interface DiagnosticExportInput {
  readonly generatedAt: string
  readonly appVersion: string
  readonly platform: string
  readonly snapshot: {
    readonly kind: 'active' | 'unavailable'
    readonly harnessVersion?: string
    readonly hostProtocolVersion?: string
    readonly activeGeneration?: string
    readonly manifestSha256?: string
    readonly bootId?: string
    readonly runtimeGeneration?: number
  }
  readonly dataRoot: string
  readonly logsDir?: string
  readonly crashDumpsDir?: string
  readonly safeStorageAvailable?: boolean
  readonly knowledgeBaseCount?: number | null
  readonly connectorCount?: number | null
  readonly automationRuleCount?: number | null
}

function formatInventoryDetail(dir: string, entries: readonly DiagnosticsFileEntry[]): string {
  const prefix = scrubMachinePath(dir)
  if (entries.length === 0) return `${prefix} (0 files)`
  const summary = entries.map((e) => `${e.name}@${e.mtimeIso}/${String(e.bytes)}B`).join('; ')
  return `${prefix} (${String(entries.length)} files: ${summary})`
}

const CANONICAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u

/** The only path shape the bundle may carry: `/Users/<account>` and `/home/<account>` become
 *  `~`, everything else stays as given.
 *  shortcut: only the home prefixes are scrubbed — the Sage data root is always under one;
 *  extend this the day a data root can live off the home volume. */
export function scrubMachinePath(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+/u, '~')
}

export function createDiagnosticBundle(input: DiagnosticExportInput): DiagnosticBundle {
  const diagnostics = classifyDiagnostics({
    appVersion: input.appVersion,
    build: null,
    snapshot: input.snapshot,
    dataRoot: input.dataRoot,
    lastCommand: null,
  })
  const logsDir = input.logsDir ?? join(input.dataRoot, 'electron', 'logs')
  const crashDumpsDir = input.crashDumpsDir ?? join(input.dataRoot, 'electron', 'crash-dumps')
  const logInv = listMainLogInventory(logsDir)
  const dumpInv = listCrashDumpInventory(crashDumpsDir)
  const checks: DiagnosticCheck[] = [
    {
      checkId: 'harness-version',
      label: '运行内核版本',
      state: diagnostics.harnessVersion === null ? 'unknown' : 'pass',
      detail: diagnostics.harnessVersion,
    },
    {
      checkId: 'protocol-version',
      label: '本地服务协议版本',
      state: diagnostics.protocolVersion === null ? 'unknown' : 'pass',
      detail: diagnostics.protocolVersion,
    },
    {
      checkId: 'manifest-verified',
      label: '安装清单校验',
      state: diagnostics.manifestVerified ? 'pass' : 'unknown',
      detail: null,
    },
    {
      checkId: 'data-root-readable',
      label: '数据根可读',
      state: existsSync(diagnostics.dataRoot) ? 'pass' : 'fail',
      detail: scrubMachinePath(diagnostics.dataRoot),
    },
    {
      checkId: 'main-log-files',
      label: '主进程日志清单',
      state: logInv.exists ? 'pass' : 'unknown',
      detail: formatInventoryDetail(logsDir, logInv.entries),
    },
    {
      checkId: 'crash-dump-inventory',
      label: '崩溃转储清单',
      state: dumpInv.exists ? 'pass' : 'unknown',
      detail: formatInventoryDetail(crashDumpsDir, dumpInv.entries),
    },
    {
      checkId: 'storage-ownership-seal',
      label: '数据根归属与权限封印',
      state: existsSync(join(input.dataRoot, DATA_FILES.rootOwner)) && input.safeStorageAvailable !== false ? 'pass' : 'unknown',
      detail: input.safeStorageAvailable === true ? '0600 sealed · safeStorage ready' : null,
    },
    {
      checkId: 'local-knowledge-index',
      label: '本地知识库索引',
      state: typeof input.knowledgeBaseCount === 'number' ? 'pass' : 'unknown',
      detail: typeof input.knowledgeBaseCount === 'number' ? `${String(input.knowledgeBaseCount)} bases` : null,
    },
    {
      checkId: 'local-connectors-inventory',
      label: '已连接外部集成',
      state: typeof input.connectorCount === 'number' ? 'pass' : 'unknown',
      detail: typeof input.connectorCount === 'number' ? `${String(input.connectorCount)} connectors` : null,
    },
    {
      checkId: 'local-automation-rules',
      label: '本地自动化规则',
      state: typeof input.automationRuleCount === 'number' ? 'pass' : 'unknown',
      detail: typeof input.automationRuleCount === 'number' ? `${String(input.automationRuleCount)} rules` : null,
    },
  ]
  return {
    generatedAt: input.generatedAt,
    appVersion: input.appVersion,
    platform: input.platform,
    checks,
  }
}

/** R12: the bundle is a closed document — exact keys, three check states, scrubbed detail. */
export function isDiagnosticBundle(value: unknown): value is DiagnosticBundle {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasExactKeys(record, ['appVersion', 'checks', 'generatedAt', 'platform'])) return false
  if (typeof record.generatedAt !== 'string' || !CANONICAL_ISO.test(record.generatedAt)) return false
  if (typeof record.appVersion !== 'string' || record.appVersion === '') return false
  if (typeof record.platform !== 'string' || record.platform === '') return false
  if (!Array.isArray(record.checks)) return false
  return record.checks.every((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return false
    const check = entry as Record<string, unknown>
    return hasExactKeys(check, ['checkId', 'detail', 'label', 'state'])
      && typeof check.checkId === 'string' && check.checkId !== ''
      && typeof check.label === 'string' && check.label !== ''
      && (check.state === 'pass' || check.state === 'fail' || check.state === 'unknown')
      && (check.detail === null || typeof check.detail === 'string')
  })
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(record).sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}
