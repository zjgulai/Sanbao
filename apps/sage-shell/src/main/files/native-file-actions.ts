/**
 * Wave D9.7 (ADR-0734): Safe native Finder reveal, system app open, and startDrag file export.
 *
 * Every path is strictly validated through `assertSafePath` (plus explicit traversal, null-byte,
 * and sensitive-system-root checks). Electron is loaded lazily via `createRequire` so pure Node
 * unit tests can inject mocks without importing Electron at module load time.
 */
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, normalize } from 'node:path'

import { assertSafePath, PathJailError } from '../security/path-jail.js'

const runtimeRequire = createRequire(import.meta.url)

// Minimal 16x16 single-color monochrome template PNG icon for native drag preview.
const DRAG_TEMPLATE_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAJ0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const SENSITIVE_ABS_PREFIXES = [
  '/etc',
  '/private/etc',
  '/var/root',
  '/private/var/root',
  '/System',
  '/Library/Keychains',
  '/proc',
  '/sys',
  '/dev',
  '/bin',
  '/sbin',
  '/usr/bin',
  '/usr/sbin',
  'C:\\Windows',
  'c:\\windows',
] as const

const SENSITIVE_SEGMENTS = new Set(['.ssh', '.gnupg', '.aws', '.kube', 'Keychains'])
const BLOCKED_EXECUTABLE_EXTENSIONS = new Set(['.app', '.sh', '.command', '.dmg', '.pkg', '.scpt', '.exe', '.bat', '.cmd', '.msi'])

export function isBlockedExecutablePath(filePath: string): boolean {
  const posix = filePath.replaceAll('\\', '/').trim().toLowerCase()
  const base = posix.split('/').filter(Boolean).pop() ?? ''
  for (const ext of BLOCKED_EXECUTABLE_EXTENSIONS) {
    if (base.endsWith(ext) || posix.includes(`${ext}/`)) return true
  }
  return false
}

export interface D97OfficeNativeShellApi {
  readonly showItemInFolder: (fullPath: string) => void
  readonly openPath: (fullPath: string) => Promise<string>
}

export interface D97OfficeNativeImageLike {
  readonly setTemplateImage?: (option: boolean) => void
}

export interface D97OfficeNativeImageApi {
  readonly createFromDataURL: (dataUrl: string) => D97OfficeNativeImageLike
}

export interface D97OfficeDragWebContents {
  readonly startDrag: (item: { readonly file: string; readonly icon: unknown }) => void
}

export interface D97OfficePathOptions {
  readonly allowedRoots?: readonly string[] | undefined
  readonly realpath?: ((path: string) => string) | undefined
}

export interface D97OfficeActionResult {
  readonly ok: boolean
  readonly action: 'reveal' | 'open' | 'start-drag'
  readonly path?: string | undefined
  readonly code?: string | undefined
  readonly error?: string | undefined
}

export interface D97OfficeActionRequest {
  readonly op?: string | undefined
  readonly action?: string | undefined
  readonly path?: string | undefined
  readonly filePath?: string | undefined
  readonly allowedRoots?: readonly string[] | undefined
}

function defaultAllowedRoots(): readonly string[] {
  const roots: string[] = []
  try {
    const home = homedir()
    if (home !== '') roots.push(home)
  } catch { /* ignore */ }
  try {
    const tmp = tmpdir()
    if (tmp !== '') roots.push(tmp)
  } catch { /* ignore */ }
  return roots
}

function isSensitiveSystemPath(rawPath: string): boolean {
  const posixForm = rawPath.replaceAll('\\', '/')
  for (const prefix of SENSITIVE_ABS_PREFIXES) {
    const normPrefix = prefix.replaceAll('\\', '/')
    if (posixForm === normPrefix || posixForm.startsWith(`${normPrefix}/`)) return true
  }
  for (const seg of posixForm.split('/')) {
    if (SENSITIVE_SEGMENTS.has(seg)) return true
  }
  return false
}

/** Validate a user/renderer-supplied file path before handing it to native OS shell APIs. */
function validateSafeNativeFilePath(
  filePath: unknown,
  opts?: D97OfficePathOptions,
): { readonly ok: true; readonly canonical: string } | { readonly ok: false; readonly code: string; readonly error: string } {
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    return { ok: false, code: 'path-empty', error: '文件路径为空' }
  }
  if (filePath.includes('\0')) {
    return { ok: false, code: 'path-null-byte', error: '文件路径包含非法空字节' }
  }
  const trimmed = filePath.trim()
  if (trimmed.split(/[/\\]+/u).includes('..')) {
    return { ok: false, code: 'path-traversal', error: '拒绝包含上级目录跳转的路径' }
  }
  if (!isAbsolute(trimmed)) {
    return { ok: false, code: 'path-not-absolute', error: '仅允许绝对路径' }
  }
  const normalized = normalize(trimmed)
  if (isBlockedExecutablePath(trimmed) || isBlockedExecutablePath(normalized)) {
    return { ok: false, code: 'blocked-executable-extension', error: '拒绝操作可执行或安装类文件' }
  }
  if (isSensitiveSystemPath(trimmed) || isSensitiveSystemPath(normalized)) {
    return { ok: false, code: 'path-sensitive-root', error: '拒绝访问系统敏感路径' }
  }
  const allowedRoots = opts?.allowedRoots !== undefined && opts.allowedRoots.length > 0
    ? opts.allowedRoots
    : defaultAllowedRoots()
  try {
    const canonical = assertSafePath(normalized, {
      allowedRoots,
      realpath: opts?.realpath ?? realpathSync,
    })
    if (isBlockedExecutablePath(canonical)) {
      return { ok: false, code: 'blocked-executable-extension', error: '拒绝操作可执行或安装类文件' }
    }
    if (isSensitiveSystemPath(canonical)) {
      return { ok: false, code: 'path-sensitive-root', error: '拒绝访问系统敏感路径' }
    }
    return { ok: true, canonical }
  } catch (err) {
    if (err instanceof PathJailError) {
      return { ok: false, code: err.code, error: '路径不在允许访问的工作区内' }
    }
    return { ok: false, code: 'path-jail-failed', error: '路径安全校验失败' }
  }
}

function resolveShellApi(override?: D97OfficeNativeShellApi): D97OfficeNativeShellApi | null {
  if (override !== undefined) return override
  try {
    const mod = runtimeRequire('electron') as { readonly shell?: D97OfficeNativeShellApi }
    return mod?.shell ?? null
  } catch {
    return null
  }
}

function resolveNativeImageApi(override?: D97OfficeNativeImageApi): D97OfficeNativeImageApi | null {
  if (override !== undefined) return override
  try {
    const mod = runtimeRequire('electron') as { readonly nativeImage?: D97OfficeNativeImageApi }
    return mod?.nativeImage ?? null
  } catch {
    return null
  }
}

export function revealInFinder(
  filePath: string,
  opts?: D97OfficePathOptions & { readonly shellApi?: D97OfficeNativeShellApi | undefined },
): D97OfficeActionResult {
  const checked = validateSafeNativeFilePath(filePath, opts)
  if (!checked.ok) return { ok: false, action: 'reveal', code: checked.code, error: checked.error }
  const shell = resolveShellApi(opts?.shellApi)
  if (shell === null || typeof shell.showItemInFolder !== 'function') {
    return { ok: false, action: 'reveal', code: 'electron-unavailable', error: '当前环境不支持 Finder 定位' }
  }
  shell.showItemInFolder(checked.canonical)
  return { ok: true, action: 'reveal', path: checked.canonical }
}

export async function openWithSystemApp(
  filePath: string,
  opts?: D97OfficePathOptions & { readonly shellApi?: D97OfficeNativeShellApi | undefined },
): Promise<D97OfficeActionResult> {
  const checked = validateSafeNativeFilePath(filePath, opts)
  if (!checked.ok) return { ok: false, action: 'open', code: checked.code, error: checked.error }
  const shell = resolveShellApi(opts?.shellApi)
  if (shell === null || typeof shell.openPath !== 'function') {
    return { ok: false, action: 'open', code: 'electron-unavailable', error: '当前环境不支持系统默认应用打开' }
  }
  const errorMessage = await shell.openPath(checked.canonical)
  if (typeof errorMessage === 'string' && errorMessage.trim() !== '') {
    return { ok: false, action: 'open', code: 'open-failed', error: errorMessage }
  }
  return { ok: true, action: 'open', path: checked.canonical }
}

export function startNativeFileDrag(
  webContents: D97OfficeDragWebContents | null | undefined,
  filePath: string,
  opts?: D97OfficePathOptions & { readonly nativeImageApi?: D97OfficeNativeImageApi | undefined },
): D97OfficeActionResult {
  const checked = validateSafeNativeFilePath(filePath, opts)
  if (!checked.ok) return { ok: false, action: 'start-drag', code: checked.code, error: checked.error }
  if (webContents == null || typeof webContents.startDrag !== 'function') {
    return { ok: false, action: 'start-drag', code: 'drag-unavailable', error: '当前窗口不支持原生文件外拖' }
  }
  const imageApi = resolveNativeImageApi(opts?.nativeImageApi)
  if (imageApi === null || typeof imageApi.createFromDataURL !== 'function') {
    return { ok: false, action: 'start-drag', code: 'electron-unavailable', error: '无法生成外拖图标' }
  }
  const icon = imageApi.createFromDataURL(DRAG_TEMPLATE_ICON_DATA_URL)
  icon.setTemplateImage?.(true)
  webContents.startDrag({ file: checked.canonical, icon })
  return { ok: true, action: 'start-drag', path: checked.canonical }
}

/** Dispatch handler backing `POST /.sage/diagnostics/open-crash-dumps?d97=native-file-action`. */
export async function runD97NativeFileAction(
  req: D97OfficeActionRequest,
  webContents?: D97OfficeDragWebContents | null,
  opts?: D97OfficePathOptions & {
    readonly shellApi?: D97OfficeNativeShellApi | undefined
    readonly nativeImageApi?: D97OfficeNativeImageApi | undefined
  },
): Promise<D97OfficeActionResult> {
  const rawOp = (req.op ?? req.action ?? '').trim().toLowerCase()
  const rawPath = req.path ?? req.filePath ?? ''
  const mergedOpts: D97OfficePathOptions & {
    readonly shellApi?: D97OfficeNativeShellApi | undefined
    readonly nativeImageApi?: D97OfficeNativeImageApi | undefined
  } = {
    ...opts,
    ...(req.allowedRoots !== undefined && req.allowedRoots.length > 0 ? { allowedRoots: req.allowedRoots } : {}),
  }
  if (rawOp === 'reveal' || rawOp === 'reveal-in-finder') {
    return revealInFinder(rawPath, mergedOpts)
  }
  if (rawOp === 'open' || rawOp === 'open-with-system') {
    return openWithSystemApp(rawPath, mergedOpts)
  }
  if (rawOp === 'start-drag' || rawOp === 'drag') {
    return startNativeFileDrag(webContents, rawPath, mergedOpts)
  }
  return { ok: false, action: 'reveal', code: 'unsupported-action', error: '不支持的文件操作' }
}
