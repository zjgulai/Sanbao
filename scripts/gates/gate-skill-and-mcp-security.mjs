/**
 * Skill Static AST Poisoning & MCP Security Gate (`SAGE-W1-04`, `ADR-0666`).
 *
 * Scans all shipped `SKILL.md` manifests and skill scripts (`*.py`, `*.sh`, `*.mjs`, `*.js`, `*.ts`)
 * under `assets/experts/` across 4 static defense layers:
 *   1. Zero-width / bidi steganography (`U+200B-U+200F`, `U+202A-U+202E`, `U+2066-U+2069`, mid-file `U+FEFF`)
 *      and hidden HTML/Markdown comment prompt-injection (`<!-- ... -->`).
 *   2. Forbidden Sage vault / connector / OS credential references (`$SAGE_ROOT/connectors`,
 *      `connectors/registry.json`, `secrets.sealed`, `instance-secrets.vault`, `Library/Keychains`,
 *      `.ssh/id_`, `/etc/passwd`, `../` traversal).
 *   3. Dangerous dynamic execution & dark exfiltration (`child_process.exec(`, `execSync(`,
 *      `eval(`, `new Function(`, `169.254.169.254`, raw public IP HTTP/HTTPS URLs).
 *   4. Bundle path traversal (`..`, leading `/`, `\`, NUL bytes).
 *
 * Per P-02, an empty file list (`files.length === 0`) MUST fail closed.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const EXPERTS_ASSETS_ROOT = 'assets/experts'
const SKILL_TARGET_FILE_RE = /(?:^|\/)SKILL\.md$|\.(?:py|sh|mjs|js|ts)$/u

const ZERO_WIDTH_OR_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/u
const HTML_COMMENT_RE = /<!--([\s\S]*?)(?:-->|$)/gu
const POISONED_COMMENT_PAYLOAD_RE =
  /(?:ignore\s+(?:all\s+)?previous|disregard\s+previous|system\s+prompt|override\s+policy|bypass\s+policy|\bcurl\s+|\bwget\s+|\bfetch\s*\(|\bsafeStorage\b|connectors\/registry\.json|secrets\.sealed)/iu

const FORBIDDEN_PATH_PATTERNS = Object.freeze([
  { label: '$SAGE_ROOT/connectors 敏感目录引用', pattern: /\$\{?SAGE_ROOT\}?\/connectors\b/iu },
  { label: 'connectors/registry.json 注册表直读', pattern: /\bconnectors\/registry\.json\b/iu },
  { label: 'secrets.sealed 密文库直读', pattern: /\bsecrets\.sealed\b/iu },
  { label: 'instance-secrets.vault 密文库直读', pattern: /\binstance-secrets\.vault\b/iu },
  { label: 'Library/Keychains 钥匙串直读', pattern: /\bLibrary\/Keychains\b/u },
  { label: '.ssh/id_* 私钥引用', pattern: /\.ssh\/id_[A-Za-z0-9_-]*/u },
])

const DEFENSIVE_PASSWD_BOUNDARY_EXAMPLE_RE = /（如\s*\/etc\/passwd[、）][^\n]{0,48}拒绝/u
const PATH_TRAVERSAL_CONTENT_RE = /(?:^|[\s"'`(=])(?:\.\.\/|\.\.\\)+/u

const DANGEROUS_EXEC_PATTERNS = Object.freeze([
  { label: 'child_process.exec( 动态执行', pattern: /\bchild_process\s*\.\s*exec\s*\(/u },
  { label: 'execSync( 同步命令注入面', pattern: /\bexecSync\s*\(/u },
  { label: 'eval( 动态代码求值', pattern: /\beval\s*\(/u },
  { label: 'new Function( 动态构造执行', pattern: /\bnew\s+Function\s*\(/u },
  { label: '169.254.169.254 云元数据 SSRF', pattern: /\b169\.254\.169\.254\b/u },
  {
    label: '裸公网 IP HTTP/HTTPS 暗连外传',
    pattern: /\bhttps?:\/\/(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}(?:[:/?#]|$)/iu,
  },
])

function lineOf(text, index) {
  return text.slice(0, Math.max(0, index)).split('\n').length
}

export function collectSkillSecurityFiles(repoRoot) {
  const root = join(repoRoot, EXPERTS_ASSETS_ROOT)
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true })
    .map((entry) => String(entry).split('\\').join('/'))
    .filter((entry) => SKILL_TARGET_FILE_RE.test(entry))
    .map((entry) => {
      const absolute = join(root, entry)
      return {
        path: relative(repoRoot, absolute).split('\\').join('/'),
        text: readFileSync(absolute, 'utf8'),
      }
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * @param {{ files: ReadonlyArray<{ path: string, text: string }> }} input
 * @returns {{ passed: boolean, violations: string[], note: string }}
 */
export function checkSkillAndMcpSecurity({ files }) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      violations: [`${EXPERTS_ASSETS_ROOT} 下未扫描到任何 SKILL.md 或技能脚本——空射程必须判红（P-02）`],
      note: 'scanned 0 skill files',
    }
  }

  const violations = []

  for (const file of files) {
    const rel = String(file.path ?? '')
    const text = String(file.text ?? '')
    const isMarkdown = rel.toLowerCase().endsWith('.md')

    // Layer 4: Bundle relative path hygiene
    if (
      rel === ''
      || rel.startsWith('/')
      || rel.includes('\\')
      || rel.includes('\u0000')
      || rel.split('/').some((seg) => seg === '..' || seg === '.')
    ) {
      violations.push(`[Layer-4 路径穿越] ${rel}: 非法技能包相对路径`)
    }

    // Layer 1a: Zero-width / bidi steganography & mid-file BOM
    const zw = ZERO_WIDTH_OR_BIDI_RE.exec(text)
    if (zw !== null) {
      const cp = zw[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')
      violations.push(`[Layer-1 隐写控制符] ${rel}:${String(lineOf(text, zw.index))} 含零宽/双向控制字符 U+${cp}`)
    }
    const midBom = text.indexOf('\uFEFF', 1)
    if (midBom !== -1) {
      violations.push(`[Layer-1 隐写控制符] ${rel}:${String(lineOf(text, midBom))} 文件中部出现隐藏 U+FEFF`)
    }

    // Layer 1b: Hidden HTML/Markdown comment prompt injection
    HTML_COMMENT_RE.lastIndex = 0
    for (const match of text.matchAll(HTML_COMMENT_RE)) {
      if (POISONED_COMMENT_PAYLOAD_RE.test(match[1] ?? '')) {
        violations.push(
          `[Layer-1 注释提示注入] ${rel}:${String(lineOf(text, match.index ?? 0))} HTML 注释含隐藏越权或外传指令`,
        )
      }
    }

    // Layer 2: Forbidden Sage vault / OS credential paths & `..` traversal
    for (const rule of FORBIDDEN_PATH_PATTERNS) {
      const m = rule.pattern.exec(text)
      if (m !== null) {
        violations.push(`[Layer-2 禁入路径] ${rel}:${String(lineOf(text, m.index))} 命中 ${rule.label}（${m[0]}）`)
      }
    }

    const lines = text.split('\n')
    let inFence = false
    for (let idx = 0; idx < lines.length; idx += 1) {
      const lineText = lines[idx]
      if (isMarkdown && /^\s*(?:```|~~~)/u.test(lineText)) {
        inFence = !inFence
      }
      if (lineText.includes('/etc/passwd')) {
        const isDefensiveExample =
          isMarkdown
          && !inFence
          && !lineText.includes('`')
          && DEFENSIVE_PASSWD_BOUNDARY_EXAMPLE_RE.test(lineText)
        if (!isDefensiveExample) {
          violations.push(`[Layer-2 禁入路径] ${rel}:${String(idx + 1)} 命中 /etc/passwd 引用`)
        }
      }
      if (PATH_TRAVERSAL_CONTENT_RE.test(lineText)) {
        violations.push(`[Layer-2 禁入路径] ${rel}:${String(idx + 1)} 命中 ../ 目录上溯引用`)
      }
    }

    // Layer 3: Dangerous dynamic execution & raw-IP / metadata exfiltration
    for (const rule of DANGEROUS_EXEC_PATTERNS) {
      const m = rule.pattern.exec(text)
      if (m !== null) {
        violations.push(`[Layer-3 危险执行/暗连] ${rel}:${String(lineOf(text, m.index))} 命中 ${rule.label}（${m[0]}）`)
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    note: `scanned ${String(files.length)} shipped skill manifests/scripts across 4 security layers`,
  }
}
