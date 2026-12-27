import { useId, useState, type ReactNode } from 'react'

export interface ContextCompactionInfo {
  readonly compactedTurns: number
  readonly preservedRules: readonly string[]
}

export const A07_DEFAULT_COMPACTION_INFO: ContextCompactionInfo = {
  compactedTurns: 6,
  preservedRules: [
    '德国站 19% VAT 含税售价核算口径锁定',
    '仅产出本地草稿与修订建议，禁止直写线上店铺',
    '工作区文件修改需经人工审批确认',
  ],
}

export const DEFAULT_PRESERVED_RULES: readonly string[] = [
  '当前任务核心目标与约束口径已锚定保留',
  '仅产出本地草稿与建议，写入外部系统前需审批',
]

/** Wave D5 (ADR-0725): quiet hairline divider announcing auto context compaction with anchored rules. */
export function ContextCompactionDivider({
  compactedTurns,
  preservedRules,
}: ContextCompactionInfo): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const rules = preservedRules.length > 0 ? preservedRules : DEFAULT_PRESERVED_RULES

  return (
    <div className="dsh-compaction-divider" data-compaction-divider="true">
      <button
        type="button"
        className="dsh-compaction-trigger"
        aria-expanded={expanded}
        aria-controls={panelId}
        aria-label={`已自动压缩前 ${String(compactedTurns)} 轮对话，点击查看保留的核心规则`}
        title="点击展开已锚定的核心规则摘要"
        onClick={() => setExpanded((prev) => !prev)}
      >
        {`── 已自动压缩前 ${String(compactedTurns)} 轮对话 · 核心规则已原样保留 ${expanded ? '▾' : '▸'} ──`}
      </button>
      {expanded ? (
        <div
          id={panelId}
          className="dsh-compaction-panel"
          role="region"
          aria-label="已保留核心规则摘要"
        >
          <ul>
            {rules.map((rule, index) => (
              <li key={`${String(index)}-${rule}`}>{rule}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
