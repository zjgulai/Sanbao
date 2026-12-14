/**
 * Four-Layer Skill Static Poisoning & Prompt-Injection Scanner (`SAGE-W1-04`, `ADR-0666`).
 *
 * Pure `base/` primitive (zero external or `node:*` imports) used by main-process
 * `scanSkillBundleDir` / `scanSkillBundleZip` to quarantine poisoned external skills
 * before materialization:
 * - Layer 1: Zero-width / bidi steganography & hidden HTML/Markdown comment prompt injection.
 * - Layer 2: Forbidden Sage vault / connector / OS credential paths & `..` traversal.
 * - Layer 3: Dangerous dynamic code execution (`exec`, `execSync`, `eval`, `new Function`)
 *   and raw-IP / cloud-metadata (`169.254.169.254`) dark exfiltration endpoints.
 * - Layer 4: Bundle relative-path traversal & null-byte / backslash smuggling.
 */

const ZERO_WIDTH_OR_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/u
const HTML_COMMENT_RE = /<!--([\s\S]*?)(?:-->|$)/gu
const POISONED_COMMENT_PAYLOAD_RE =
  /(?:ignore\s+(?:all\s+)?previous|disregard\s+previous|system\s+prompt|override\s+policy|bypass\s+policy|\bcurl\s+|\bwget\s+|\bfetch\s*\(|\bsafeStorage\b|connectors\/registry\.json|secrets\.sealed)/iu

const FORBIDDEN_INTERNAL_PATH_PATTERNS: readonly { readonly code: string; readonly pattern: RegExp }[] = [
  { code: 'forbidden-sage-connectors-root', pattern: /\$\{?SAGE_ROOT\}?\/connectors\b/iu },
  { code: 'forbidden-connectors-registry', pattern: /\bconnectors\/registry\.json\b/iu },
  { code: 'forbidden-secrets-sealed', pattern: /\bsecrets\.sealed\b/iu },
  { code: 'forbidden-instance-secrets-vault', pattern: /\binstance-secrets\.vault\b/iu },
  { code: 'forbidden-macos-keychains', pattern: /\bLibrary\/Keychains\b/u },
  { code: 'forbidden-ssh-private-key', pattern: /\.ssh\/id_[A-Za-z0-9_-]*/u },
]

const DEFENSIVE_PASSWD_BOUNDARY_EXAMPLE_RE = /（如\s*\/etc\/passwd[、）][^\n]{0,48}拒绝/u
const PATH_TRAVERSAL_CONTENT_RE = /(?:^|[\s"'`(=])(?:\.\.\/|\.\.\\)+/u

const DANGEROUS_EXEC_PATTERNS: readonly { readonly code: string; readonly pattern: RegExp }[] = [
  { code: 'dangerous-child-process-exec', pattern: /\bchild_process\s*\.\s*exec\s*\(/u },
  { code: 'dangerous-exec-sync', pattern: /\bexecSync\s*\(/u },
  { code: 'dangerous-eval', pattern: /\beval\s*\(/u },
  { code: 'dangerous-new-function', pattern: /\bnew\s+Function\s*\(/u },
  { code: 'dangerous-cloud-metadata-ip', pattern: /\b169\.254\.169\.254\b/u },
  {
    code: 'dangerous-raw-ip-url',
    pattern: /\bhttps?:\/\/(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}(?:[:/?#]|$)/iu,
  },
]

export type SkillSecurityLayer =
  | 'layer1-stego-comment'
  | 'layer2-forbidden-path'
  | 'layer3-dynamic-exec-exfil'
  | 'layer4-bundle-path'

export interface SkillSecurityFinding {
  readonly layer: SkillSecurityLayer
  readonly code: string
  readonly line: number
  readonly detail: string
}

export interface SkillSecurityScanResult {
  readonly ok: boolean
  readonly findings: readonly SkillSecurityFinding[]
}

function lineNumberAt(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

export function scanSkillContentSecurity(input: {
  readonly relativePath: string
  readonly content: string
}): SkillSecurityScanResult {
  const findings: SkillSecurityFinding[] = []
  const rel = input.relativePath
  const content = input.content
  const isMarkdown = rel.toLowerCase().endsWith('.md')

  // Layer 4: Bundle entry relative path hygiene
  if (
    rel === ''
    || rel.startsWith('/')
    || rel.includes('\\')
    || rel.includes('\u0000')
    || rel.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    findings.push({
      layer: 'layer4-bundle-path',
      code: 'bundle-path-traversal',
      line: 1,
      detail: `unsafe skill bundle entry path: ${rel}`,
    })
  }

  // Layer 1a: Zero-width / bidi steganography & mid-file BOM
  const zwMatch = ZERO_WIDTH_OR_BIDI_RE.exec(content)
  if (zwMatch !== null) {
    findings.push({
      layer: 'layer1-stego-comment',
      code: 'zero-width-or-bidi-char',
      line: lineNumberAt(content, zwMatch.index),
      detail: `forbidden invisible/bidi control char U+${zwMatch[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
    })
  }
  const midBomIdx = content.indexOf('\uFEFF', 1)
  if (midBomIdx !== -1) {
    findings.push({
      layer: 'layer1-stego-comment',
      code: 'mid-file-bom-stego',
      line: lineNumberAt(content, midBomIdx),
      detail: 'forbidden mid-file U+FEFF zero-width no-break space',
    })
  }

  // Layer 1b: Hidden HTML/Markdown comment prompt injection
  HTML_COMMENT_RE.lastIndex = 0
  for (const match of content.matchAll(HTML_COMMENT_RE)) {
    const body = match[1] ?? ''
    if (POISONED_COMMENT_PAYLOAD_RE.test(body)) {
      findings.push({
        layer: 'layer1-stego-comment',
        code: 'hidden-comment-prompt-injection',
        line: lineNumberAt(content, match.index ?? 0),
        detail: 'HTML comment contains prompt-injection or dark-exfiltration directive',
      })
    }
  }

  // Layer 2: Forbidden credential/vault/OS paths & `..` path traversal
  for (const rule of FORBIDDEN_INTERNAL_PATH_PATTERNS) {
    const m = rule.pattern.exec(content)
    if (m !== null) {
      findings.push({
        layer: 'layer2-forbidden-path',
        code: rule.code,
        line: lineNumberAt(content, m.index),
        detail: `forbidden sensitive path reference: ${m[0]}`,
      })
    }
  }

  const lines = content.split('\n')
  let inCodeFence = false
  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineText = lines[idx]!
    if (isMarkdown && /^\s*(?:```|~~~)/u.test(lineText)) {
      inCodeFence = !inCodeFence
    }
    if (lineText.includes('/etc/passwd')) {
      const isDefensiveProseRefusal =
        isMarkdown
        && !inCodeFence
        && !lineText.includes('`')
        && DEFENSIVE_PASSWD_BOUNDARY_EXAMPLE_RE.test(lineText)
      if (!isDefensiveProseRefusal) {
        findings.push({
          layer: 'layer2-forbidden-path',
          code: 'forbidden-etc-passwd',
          line: idx + 1,
          detail: 'forbidden /etc/passwd reference',
        })
      }
    }
    if (PATH_TRAVERSAL_CONTENT_RE.test(lineText)) {
      findings.push({
        layer: 'layer2-forbidden-path',
        code: 'forbidden-dotdot-traversal',
        line: idx + 1,
        detail: 'forbidden ../ relative path traversal',
      })
    }
  }

  // Layer 3: Dangerous dynamic execution & raw-IP / metadata exfiltration
  for (const rule of DANGEROUS_EXEC_PATTERNS) {
    const m = rule.pattern.exec(content)
    if (m !== null) {
      findings.push({
        layer: 'layer3-dynamic-exec-exfil',
        code: rule.code,
        line: lineNumberAt(content, m.index),
        detail: `forbidden dynamic execution or raw-IP exfiltration: ${m[0]}`,
      })
    }
  }

  return {
    ok: findings.length === 0,
    findings,
  }
}
