/**
 * Deterministic macOS arm64 runtime binary resolver (`MacArm64RuntimeResolver`, MCP-HOST-01).
 *
 * Uses pure `fs.statSync` / `fs.readdirSync` probing (`shell: false`, zero subshell spawning)
 * across standard Apple Silicon toolchains and version managers, builds a deduplicated clean
 * `PATH`, and returns structured Chinese remediation instructions for missing binaries.
 */
import { readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'

export type RuntimeBinaryName = 'npx' | 'node' | 'uvx' | 'uv' | 'python3'

export interface MissingRuntimeRemediation {
  readonly name: RuntimeBinaryName
  readonly remediationZh: string
}

export interface MacArm64RuntimeResolution {
  readonly binaries: Readonly<Record<RuntimeBinaryName, string | null>>
  readonly cleanPath: string
  readonly searchedDirs: readonly string[]
  readonly missing: readonly MissingRuntimeRemediation[]
}

const RUNTIME_BINARIES: readonly RuntimeBinaryName[] = ['npx', 'node', 'uvx', 'uv', 'python3']

const REMEDIATION_ZH: Readonly<Record<RuntimeBinaryName, string>> = Object.freeze({
  node: '未检测到 Node.js 运行时：请执行 `brew install node` 或通过 `$SAGE_ROOT/runtimes/bin` 提供 `node` 可执行文件。',
  npx: '未检测到 `npx`：请执行 `brew install node` 或安装包含 npm/npx 的 Node.js（支持 nvm/volta/fnm）。',
  uv: '未检测到 `uv`：请执行 `brew install uv` 或 `curl -LsSf https://astral.sh/uv/install.sh | sh` 安装至 `~/.local/bin`。',
  uvx: '未检测到 `uvx`：请执行 `brew install uv` 安装 `uv/uvx` 至 `/opt/homebrew/bin` 或 `~/.local/bin`。',
  python3: '未检测到 `python3`：请执行 `brew install python` 或通过 Xcode Command Line Tools 安装 Python 3。',
})

function parseSemverTuple(raw: string): readonly [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/u.exec(raw.trim())
  if (match === null) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareSemverDesc(a: string, b: string): number {
  const ta = parseSemverTuple(a)
  const tb = parseSemverTuple(b)
  if (ta === null && tb === null) return b.localeCompare(a, 'en')
  if (ta === null) return 1
  if (tb === null) return -1
  for (let i = 0; i < 3; i += 1) {
    if (ta[i]! !== tb[i]!) return tb[i]! - ta[i]!
  }
  return 0
}

function findLatestSemverBinDirs(baseDir: string, suffixSegments: readonly string[]): readonly string[] {
  try {
    const entries = readdirSync(baseDir, { withFileTypes: true })
    const versionNames = entries
      .filter((entry) => entry.isDirectory() && parseSemverTuple(entry.name) !== null)
      .map((entry) => entry.name)
      .sort(compareSemverDesc)
    return versionNames.map((version) => join(baseDir, version, ...suffixSegments))
  } catch {
    return []
  }
}

function isDirectorySync(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory()
  } catch {
    return false
  }
}

function isExecutableFileSync(filePath: string): boolean {
  try {
    const st = statSync(filePath)
    return st.isFile() && (st.mode & 0o111) !== 0
  } catch {
    return false
  }
}

export function buildMacArm64SearchDirs(input: {
  readonly sageRoot: string
  readonly homeDir?: string
}): readonly string[] {
  const home = input.homeDir ?? homedir()
  const nvmBins = findLatestSemverBinDirs(join(home, '.nvm', 'versions', 'node'), ['bin'])
  const fnmDefault = join(home, '.fnm', 'aliases', 'default', 'bin')
  const fnmVersions = findLatestSemverBinDirs(join(home, '.fnm', 'node-versions'), ['installation', 'bin'])

  const candidates = [
    join(input.sageRoot, 'runtimes', 'bin'),
    '/opt/homebrew/bin',
    join(home, '.local', 'bin'),
    ...nvmBins,
    join(home, '.volta', 'bin'),
    fnmDefault,
    ...fnmVersions,
    join(home, '.pyenv', 'shims'),
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ]

  const seen = new Set<string>()
  const deduped: string[] = []
  for (const dir of candidates) {
    if (!seen.has(dir)) {
      seen.add(dir)
      deduped.push(dir)
    }
  }
  return deduped
}

export function resolveMacArm64Runtimes(input: {
  readonly sageRoot: string
  readonly homeDir?: string
}): MacArm64RuntimeResolution {
  const searchedDirs = buildMacArm64SearchDirs(input)
  const existingDirs = searchedDirs.filter(isDirectorySync)

  const binaries: Record<RuntimeBinaryName, string | null> = {
    npx: null,
    node: null,
    uvx: null,
    uv: null,
    python3: null,
  }

  for (const name of RUNTIME_BINARIES) {
    for (const dir of existingDirs) {
      const candidate = join(dir, name)
      if (isExecutableFileSync(candidate)) {
        binaries[name] = candidate
        break
      }
    }
  }

  const missing: MissingRuntimeRemediation[] = RUNTIME_BINARIES
    .filter((name) => binaries[name] === null)
    .map((name) => ({ name, remediationZh: REMEDIATION_ZH[name] }))

  const fallbackDirs = existingDirs.length > 0 ? existingDirs : ['/usr/bin', '/bin']

  return {
    binaries,
    cleanPath: fallbackDirs.join(':'),
    searchedDirs,
    missing,
  }
}

export function resolveCommandAbsolutePath(
  command: string,
  resolution: MacArm64RuntimeResolution,
): { readonly ok: true; readonly absolutePath: string } | { readonly ok: false; readonly code: 'runtime-binary-missing'; readonly remediationZh: string } {
  const trimmed = command.trim()
  if (trimmed === '' || trimmed.includes('\u0000')) {
    return {
      ok: false,
      code: 'runtime-binary-missing',
      remediationZh: '启动命令不能为空且不得包含控制字符。',
    }
  }

  if (isAbsolute(trimmed)) {
    if (isExecutableFileSync(trimmed)) {
      return { ok: true, absolutePath: trimmed }
    }
    return {
      ok: false,
      code: 'runtime-binary-missing',
      remediationZh: `指定的运行命令不存在或无执行权限：${trimmed}`,
    }
  }

  const key = basename(trimmed) as RuntimeBinaryName
  if ((RUNTIME_BINARIES as readonly string[]).includes(key)) {
    const found = resolution.binaries[key]
    if (found !== null) {
      return { ok: true, absolutePath: found }
    }
    return {
      ok: false,
      code: 'runtime-binary-missing',
      remediationZh: REMEDIATION_ZH[key],
    }
  }

  for (const dir of resolution.searchedDirs) {
    const candidate = join(dir, trimmed)
    if (isExecutableFileSync(candidate)) {
      return { ok: true, absolutePath: candidate }
    }
  }

  return {
    ok: false,
    code: 'runtime-binary-missing',
    remediationZh: `未在标准目录找到可执行命令 ${trimmed}，请改为绝对路径或安装至 /opt/homebrew/bin / ~/.local/bin。`,
  }
}
