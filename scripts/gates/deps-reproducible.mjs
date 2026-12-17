/**
 * 根依赖可复现门禁（ADR-0055 / D-80）。
 *
 * 根 pnpm-lock.yaml 必须入库，并与根 package.json 逐条对齐。判据只解析文本，
 * 不调用 pnpm、不联网：`pnpm install --frozen-lockfile` 需要网络且实测会漂（ADR-0055），
 * 只留作人工复核；门禁要求同一输入永远得到同一结论。
 *
 * 边界：本判据证明「清单 ↔ 锁文件」自洽，不证明锁住的版本今天仍可从 registry 获取。
 * 只做「清单 → 锁文件」正向包含：pnpm 的 autoInstallPeers 会把自动安装的 peer 写进
 * importer，反向查多余项会误报（ADR-0055）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const ROOT_MANIFEST_REL_PATH = 'package.json'
export const ROOT_LOCKFILE_REL_PATH = 'pnpm-lock.yaml'

const IMPORT_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies']
// pnpm 同名多声明时 dependencies 优先；顺序只保证比对有确定行为，重复声明本身仍判红。
const FIELD_PRECEDENCE = ['dependencies', 'optionalDependencies', 'devDependencies']
const MACHINE_ABSOLUTE_SPEC = /^\/|^~[\\/]|^[A-Za-z]:[\\/]/u
const LOCK_LINK_TARGET = /^\s+version:\s*(?:file|link):\s*(.+?)\s*$/gmu
const LOCKFILE_VERSION_RE = /^lockfileVersion:\s*\S+/mu

/**
 * 从锁文件文本里取出 file:/link: 目标（已剥掉 pnpm 附的 peer 指纹）。
 * @param {string} lockfileText
 * @returns {string[]}
 */
export function lockLinkTargets(lockfileText) {
  const targets = []
  for (const match of lockfileText.matchAll(LOCK_LINK_TARGET)) {
    const raw = match[1]
    const paren = raw.indexOf('(')
    targets.push(paren === -1 ? raw : raw.slice(0, paren))
  }
  return targets
}

/**
 * 把相对目标按仓库根解析，判断它有没有逃出仓库根。
 * @param {string} relPath 包相对仓库根的路径；根包传空串
 * @param {string} target `file:` / `link:` 的目标串
 * @returns {boolean} true = 逃出仓库（不可移植）
 */
export function escapesRepo(relPath, target) {
  if (target.startsWith('/') || target.startsWith('~') || /^[A-Za-z]:[\\/]/u.test(target)) return true
  const segments = String(relPath).split('/').filter((part) => part !== '' && part !== '.')
  for (const part of target.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (segments.length === 0) return true
      segments.pop()
      continue
    }
    segments.push(part)
  }
  return false
}

function unquote(value) {
  if (value.length >= 2) {
    const first = value[0]
    const last = value[value.length - 1]
    if (first === "'" && last === "'") return value.slice(1, -1).replaceAll("''", "'")
    if (first === '"' && last === '"') return value.slice(1, -1)
  }
  return value
}

function mappingKey(content) {
  return unquote(content.replace(/:\s*(?:\{\}|\[\])?\s*$/u, '').trim())
}

/**
 * 从 pnpm-lock.yaml 文本里抽出根 importer（`.`）记下的 name → specifier。
 *
 * 只认 v9 锁文件的 importers 块结构：
 *   importers:
 *   <2 空格>  .:
 *   <4 空格>    dependencies:
 *   <6 空格>      '@scope/name':
 *   <8 空格>        specifier: ^1.2.3
 * 缩进变了就返回 null，由调用方报「解析不了」而不是静默放过。
 *
 * @param {string} lockfileText pnpm-lock.yaml 全文
 * @returns {Map<string, {field: string, specifier: string}>|null}
 */
export function parseImporterSpecifiers(lockfileText) {
  if (typeof lockfileText !== 'string') return null
  const lines = lockfileText.split('\n')
  const start = lines.findIndex((line) => line.trim() === 'importers:')
  if (start === -1) return null
  const entries = new Map()
  let importer = null
  let field = null
  let name = null
  let sawImporter = false
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]
    const content = line.trim()
    if (content === '' || content.startsWith('#')) continue
    if (!line.startsWith(' ')) break
    const indent = line.length - line.trimStart().length
    if (indent === 2) {
      importer = mappingKey(content)
      sawImporter = true
      field = null
      name = null
      continue
    }
    if (indent === 4) {
      field = mappingKey(content)
      name = null
      continue
    }
    if (indent === 6) {
      name = mappingKey(content)
      continue
    }
    if (indent === 8 && importer === '.' && name !== null && content.startsWith('specifier:')) {
      entries.set(name, { field: field ?? '', specifier: unquote(content.slice('specifier:'.length).trim()) })
    }
  }
  if (!sawImporter) return null
  return entries
}

function parseManifest(manifestText) {
  if (typeof manifestText !== 'string' || manifestText.trim() === '') return null
  try {
    const parsed = JSON.parse(manifestText)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * 读取根 package.json、pnpm-lock.yaml 与锁文件 git 跟踪状态。
 * @param {string} repoRoot
 * @returns {{manifestText: string|null, lockfileText: string|null, lockfileTracked: boolean}}
 */
export function collectDepsReproducibleFacts(repoRoot) {
  const manifestPath = join(repoRoot, ROOT_MANIFEST_REL_PATH)
  const lockfilePath = join(repoRoot, ROOT_LOCKFILE_REL_PATH)
  let lockfileTracked = false
  try {
    const listed = execFileSync('git', ['-C', repoRoot, 'ls-files', '--', ROOT_LOCKFILE_REL_PATH], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    lockfileTracked = listed.split('\n').some((line) => line.trim() === ROOT_LOCKFILE_REL_PATH)
  } catch {
    lockfileTracked = false
  }
  return {
    manifestText: existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : null,
    lockfileText: existsSync(lockfilePath) ? readFileSync(lockfilePath, 'utf8') : null,
    lockfileTracked,
  }
}

/**
 * 校验根清单与锁文件的可复现契约。
 * @param {{manifestText?: string|null, lockfileText?: string|null, lockfileTracked?: boolean}} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkDepsReproducible(input) {
  const manifestText = input?.manifestText ?? null
  const lockfileText = input?.lockfileText ?? null
  const lockfileTracked = input?.lockfileTracked === true
  const violations = []

  const manifest = parseManifest(manifestText)
  if (manifest === null) {
    return {
      passed: false,
      violations: ['根 package.json 读不到或不是合法 JSON 对象——无法判定根依赖可复现性'],
      note: 'manifest unreadable',
    }
  }

  if (!lockfileTracked) {
    violations.push(
      '根 pnpm-lock.yaml 未被 git 跟踪——本地文件存在也不算入库，干净检出会丢失锁文件；'
        + '在 .gitignore 加 !/pnpm-lock.yaml 并 git add pnpm-lock.yaml（D-80）',
    )
  }

  const raw = []
  for (const field of IMPORT_FIELDS) {
    const block = manifest[field]
    if (block === null || typeof block !== 'object' || Array.isArray(block)) continue
    for (const [name, spec] of Object.entries(block)) raw.push({ name, spec: String(spec), field })
  }
  const peerBlock = manifest.peerDependencies
  const peers = peerBlock !== null && typeof peerBlock === 'object' && !Array.isArray(peerBlock)
    ? Object.entries(peerBlock).map(([name, spec]) => ({ name, spec: String(spec) }))
    : []

  for (const { name, spec, field } of raw) {
    if (MACHINE_ABSOLUTE_SPEC.test(spec)) {
      violations.push(
        `package.json: ${field} 的 ${name} 指向机器绝对路径（${spec}）——换台机器或换个安装深度即失效，改用注册表版本区间`,
      )
    }
  }
  for (const { name, spec } of peers) {
    if (MACHINE_ABSOLUTE_SPEC.test(spec)) {
      violations.push(`package.json: peerDependencies 的 ${name} 指向机器绝对路径（${spec}）`)
    }
  }

  const byName = new Map()
  for (const entry of raw) {
    if (!byName.has(entry.name)) byName.set(entry.name, [])
    byName.get(entry.name).push(entry)
  }
  for (const [name, entries] of byName) {
    if (entries.length < 2) continue
    const shown = entries.map((entry) => `${entry.field}=${entry.spec}`).join(' / ')
    violations.push(
      `package.json: ${name} 在多个字段里重复声明（${shown}）——pnpm 只让优先级最高的那一侧生效，另一侧不会报错但也不生效`,
    )
  }

  const effective = new Map()
  for (const field of FIELD_PRECEDENCE) {
    for (const entry of raw) {
      if (entry.field !== field || effective.has(entry.name)) continue
      effective.set(entry.name, entry)
    }
  }

  let recorded = null
  if (typeof lockfileText !== 'string' || lockfileText.trim() === '') {
    violations.push('根 pnpm-lock.yaml 不存在——根 package.json 声明了依赖却没有可复现的锁文件（ADR-0055 / D-80）')
  } else {
    if (!LOCKFILE_VERSION_RE.test(lockfileText)) {
      violations.push('根 pnpm-lock.yaml 缺少 lockfileVersion——结构不可解析，按失败处理')
    }
    const escaping = lockLinkTargets(lockfileText).filter((target) => escapesRepo('', target))
    if (escaping.length > 0) {
      violations.push(
        `根 pnpm-lock.yaml 的 file:/link: 目标逃出仓库根（${escaping[0]}）——该目标随安装深度或机器变化，锁文件不可移植`,
      )
    }
    recorded = parseImporterSpecifiers(lockfileText)
    if (recorded === null) {
      violations.push('根 pnpm-lock.yaml 缺少可解析的 importers 块——本校验无法判定，按失败处理')
    } else {
      for (const { name, spec, field } of effective.values()) {
        const found = recorded.get(name)
        if (found === undefined) {
          violations.push(`package.json: 锁文件未记录 ${name}（${field} 声明 ${spec}）——清单改过而锁文件没重生成`)
        } else if (found.specifier !== spec) {
          violations.push(
            `package.json: ${name} 的 specifier 不一致（锁文件 ${found.specifier} / 清单 ${field} 写的是 ${spec}）`,
          )
        }
      }
      for (const { name, spec } of peers) {
        if (effective.has(name)) continue // 同一个名字已在本地声明过，peer 即被满足
        const found = recorded.get(name)
        if (found === undefined) {
          violations.push(`package.json: 锁文件未记录 peerDependency ${name}（清单 ${spec}）`)
        } else if (found.specifier !== spec) {
          violations.push(`package.json: peerDependency ${name} 的 specifier 不一致（锁文件 ${found.specifier} / 清单 ${spec}）`)
        }
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    note: `lockfile tracked=${String(lockfileTracked)}; declared ${String(raw.length + peers.length)} deps/peers; lockfile recorded ${String(recorded?.size ?? 0)}`,
  }
}
