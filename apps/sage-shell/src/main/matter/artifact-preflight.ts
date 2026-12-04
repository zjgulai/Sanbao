/**
 * A22: Deliverable Artifact Preflight Probe (any2skill Ch5 visual/syntax/encoding self-verification).
 *
 * Runs synchronously over confirmed readable workspace artifacts so broken UTF-8, empty files,
 * header-only / ragged-column CSV tables, invalid JSON, or unclosed Markdown/Mermaid fences are
 * flagged before the user treats a candidate deliverable as ready for acceptance.
 */
import type { ArtifactKind } from '../../appservice/contracts.js'

export interface ArtifactPreflightSummary {
  readonly status: 'passed' | 'warning' | 'failed'
  readonly summary: string
  readonly checks: readonly string[]
}

const TEXTUAL_KINDS = new Set<ArtifactKind>(['markdown', 'csv', 'html', 'text', 'code'])

function splitCsvRow(line: string, delimiter: string): string[] {
  const cols: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i += 1 }
      else inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && ch === delimiter) {
      cols.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  cols.push(cur)
  return cols
}

export function inspectArtifactPreflight(input: {
  readonly name: string
  readonly kind: ArtifactKind
  readonly bytes: number | null
  readonly rawBytes?: Buffer | null
}): ArtifactPreflightSummary {
  if (input.bytes === 0) {
    return { status: 'failed', summary: '产物文件为空（0 B）', checks: ['non-empty:failed'] }
  }
  if (!TEXTUAL_KINDS.has(input.kind) || input.rawBytes === undefined || input.rawBytes === null) {
    return { status: 'passed', summary: '二进制或外部格式可读性已确认', checks: ['stat-readable:passed'] }
  }

  const decoded = input.rawBytes.toString('utf8')
  if (decoded.includes('\uFFFD') || !Buffer.from(decoded, 'utf8').equals(input.rawBytes)) {
    return { status: 'failed', summary: '检测到无效 UTF-8 编码或乱码字符', checks: ['utf8-clean:failed'] }
  }
  if (decoded.trim() === '') {
    return { status: 'failed', summary: '产物仅含空白字符，无有效正文', checks: ['non-blank:failed'] }
  }

  const checks: string[] = ['utf8-clean:passed']
  const lowerName = input.name.toLowerCase()

  if (input.kind === 'csv') {
    const delimiter = lowerName.endsWith('.tsv') ? '\t' : ','
    const lines = decoded.replace(/\r\n?/gu, '\n').split('\n').filter((l) => l.trim() !== '')
    if (lines.length < 2) {
      return { status: 'warning', summary: '表格仅含表头行，缺少数据行', checks: [...checks, 'csv-rows:warning'] }
    }
    const headerCols = splitCsvRow(lines[0]!, delimiter).length
    const ragged = lines.slice(1, 50).some((row) => splitCsvRow(row, delimiter).length !== headerCols)
    if (ragged) {
      return { status: 'warning', summary: '表格部分数据行列数与表头不一致', checks: [...checks, 'csv-columns:warning'] }
    }
    checks.push(`csv-table:${String(lines.length - 1)}-rows`)
  } else if (lowerName.endsWith('.json')) {
    try {
      JSON.parse(decoded)
      checks.push('json-syntax:passed')
    } catch {
      return { status: 'failed', summary: 'JSON 语法解析失败', checks: [...checks, 'json-syntax:failed'] }
    }
  } else if (input.kind === 'markdown') {
    const fences = (decoded.match(/^```/gmu) ?? []).length
    if (fences % 2 !== 0) {
      return { status: 'warning', summary: 'Markdown 代码块或图表围栏（```）未成对闭合', checks: [...checks, 'md-fences:warning'] }
    }
    checks.push('md-fences:passed')
  } else if (input.kind === 'html') {
    if (!/<(?:html|body|main|section|div|table|svg)\b/iu.test(decoded)) {
      return { status: 'warning', summary: 'HTML 缺少标准根容器标签', checks: [...checks, 'html-structure:warning'] }
    }
    checks.push('html-structure:passed')
  }

  return { status: 'passed', summary: '预检通过（编码与结构完整）', checks }
}
