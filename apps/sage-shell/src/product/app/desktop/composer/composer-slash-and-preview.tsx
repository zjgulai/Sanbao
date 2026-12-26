/**
 * F02a (Figma 2520:43..591 & Composer v3):
 * 1. Dual-grouped slash command palette (`会话命令` vs `快捷模板`) preserving contiguous option indices.
 * 2. Pre-send context & recall preview bar so the user sees what will accompany the next message
 *    before hitting Send.
 */
import type { ReactNode } from 'react'
import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopInputSelections, DesktopReadoutKnowledge } from '../client/client.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'

const EXPERT_BY_ID: ReadonlyMap<string, ExpertRecord> = new Map(
  EXPERT_REGISTRY.experts.map((expert) => [expert.id, expert]),
)

function resolveSlashLeadExpert(item: SlashMenuItem): ExpertRecord {
  const hay = `${item.command} ${item.summary}`.toLowerCase()
  const targetId = /margin|roas|毛利|财务|账/u.test(hay) ? 'AGT-041'
    : /合规|法务|epr|专利|侵权|隐私/u.test(hay) ? 'AGT-043'
      : /物流|运费|freight|补货|库存|fob/u.test(hay) ? 'AGT-019'
        : /竞品|差评|voc|选品|市场/u.test(hay) ? 'AGT-007'
          : /listing|文案|本地化|翻译|广告|达人/u.test(hay) ? 'AGT-028'
            : item.session === true || item.kind === 'session' ? 'AGT-049'
              : item.kind === 'skill' || item.kind === 'workflow' ? 'AGT-048'
                : 'AGT-002'
  return EXPERT_BY_ID.get(targetId) ?? EXPERT_REGISTRY.experts[0]!
}

export interface SlashMenuItem {
  readonly command: string
  readonly syntax: string
  readonly summary: string
  readonly session?: true
  readonly kind?: 'session' | 'template' | 'workflow' | 'skill'
  readonly selected?: boolean
  readonly warningBadge?: string
  readonly skillName?: string
}

export function buildComposerSlashSuggestions(input: {
  readonly slashPrefix: string
  readonly sessionCommands?: readonly { readonly name: string; readonly description: string; readonly hint?: string }[] | undefined
  readonly registry: readonly { readonly command: string; readonly syntax: string; readonly summary: string }[]
  readonly inputSelections?: DesktopInputSelections | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly activeSkillName?: string | null | undefined
}): readonly SlashMenuItem[] {
  const sessionSlash: SlashMenuItem[] = (input.sessionCommands ?? []).map((item) => ({
    command: `/${item.name}`,
    syntax: item.hint === undefined || item.hint === '' ? `/${item.name}` : `/${item.name} ${item.hint}`,
    summary: item.description,
    session: true as const,
    kind: 'session',
  }))
  const seenCommands = new Set(sessionSlash.map((item) => item.command.toLowerCase()))
  const templateItems: SlashMenuItem[] = input.registry
    .filter((item) => {
      const cmd = item.command.toLowerCase()
      if (seenCommands.has(cmd) || !cmd.startsWith(input.slashPrefix)) return false
      seenCommands.add(cmd)
      return true
    })
    .map((item) => ({ ...item, kind: 'template' as const }))

  const disconnectedBases = input.readoutKnowledge?.state === 'read'
    ? input.readoutKnowledge.bases.filter((b) => b.kind === 'mcp' && b.mcpBinding?.connectorRemoved === true)
    : []
  const selectedRefs = new Set(
    input.inputSelections?.state === 'read'
      ? input.inputSelections.selected.filter((s) => s.kind === 'skill').map((s) => s.ref)
      : [],
  )
  const skillItems: SlashMenuItem[] = input.inputSelections?.state === 'read'
    ? input.inputSelections.skills
      .filter((skill) => skill.userInvocable !== false)
      .flatMap((skill): SlashMenuItem[] => {
        const command = `/${skill.name}`
        if (!command.toLowerCase().startsWith(input.slashPrefix) || seenCommands.has(command.toLowerCase())) return []
        seenCommands.add(command.toLowerCase())
        const brokenBase = disconnectedBases.find((b) => {
          const key = (b.mcpBinding?.mcpServerName ?? '').toLowerCase()
          const hay = `${skill.name} ${skill.description ?? ''}`.toLowerCase()
          return key !== '' && hay.includes(key)
        })
        const isSelected = input.activeSkillName === skill.name || selectedRefs.has(skill.name)
        return [{
          command,
          syntax: command,
          summary: `技能 · ${skill.description ?? '选择后在启动时按需加载'}`,
          kind: 'skill',
          skillName: skill.name,
          selected: isSelected,
          ...(brokenBase === undefined ? {} : { warningBadge: `${brokenBase.name} · 需重新授权` }),
        }]
      })
    : []

  return [
    ...sessionSlash.filter((item) => item.command.toLowerCase().startsWith(input.slashPrefix)),
    ...skillItems,
    ...templateItems,
  ]
}

export function formatWorkspaceFileReference(draft: string, fileName: string, fileText: string): string {
  const encoder = new TextEncoder()
  const prefix = draft.trim() === '' ? '' : `${draft}\n\n`
  const header = `【引用工作区文件 ${fileName}】\n`
  const budgetBytes = Math.max(240, 3200 - encoder.encode(`${prefix}${header}`).byteLength)
  let snippet = fileText.slice(0, 1200)
  while (snippet.length > 0 && encoder.encode(snippet).byteLength > budgetBytes) {
    snippet = snippet.slice(0, Math.floor(snippet.length * 0.8))
  }
  return `${prefix}${header}${snippet}`
}

export function ComposerSlashMenu({
  items,
  activeIndex,
  onPick,
}: {
  readonly items: readonly SlashMenuItem[]
  readonly activeIndex: number
  readonly onPick: (item: SlashMenuItem) => void
}): ReactNode {
  if (items.length === 0) return null
  const sessionItems = items.filter((i) => i.session === true || i.kind === 'session')
  const skillItems = items.filter((i) => i.kind === 'skill' || i.kind === 'workflow')
  const templateItems = items.filter((i) => i.session !== true && i.kind !== 'session' && i.kind !== 'skill' && i.kind !== 'workflow')
  let runningIdx = 0

  const renderRow = (item: SlashMenuItem) => {
    const idx = runningIdx
    runningIdx += 1
    const args = item.syntax.slice(item.command.length).trim()
    const lead = resolveSlashLeadExpert(item)
    return (
      <button
        key={item.command}
        id={`slash-opt-${item.command.slice(1)}`}
        type="button"
        role="option"
        aria-selected={idx === activeIndex}
        className="composer-slash-option"
        aria-label={`选用斜杠指令 ${item.command}`}
        title={item.summary}
        onClick={() => onPick(item)}>
        <ExpertPortrait expertId={lead.id} alias={lead.alias} fallbackUrl={lead.avatar} size={24} />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
          <span className="composer-slash-head">
            <strong>{item.command}</strong>
            {args === '' ? null : <small>{args}</small>}
            {item.warningBadge !== undefined
              ? <span className="composer-slash-warning">{item.warningBadge}</span>
              : null}
            {item.selected !== undefined
              ? <span className={item.selected ? 'composer-slash-badge is-selected' : 'composer-slash-badge'}>
                {item.selected ? '已选择' : '设为已选择'}
              </span>
              : null}
          </span>
          <span className="composer-slash-summary">{item.summary}</span>
        </span>
      </button>
    )
  }

  return (
    <>
      {sessionItems.length > 0 ? (
        <div role="group" aria-label="会话命令">
          <small className="page-note composer-slash-group-label">会话命令（发送后直接执行）</small>
          {sessionItems.map(renderRow)}
        </div>
      ) : null}
      {skillItems.length > 0 ? (
        <div role="group" aria-label="技能与工作流">
          <small className="page-note composer-slash-group-label">技能与工作流</small>
          {skillItems.map(renderRow)}
        </div>
      ) : null}
      {templateItems.length > 0 ? (
        <div role="group" aria-label="快捷模板">
          <small className="page-note composer-slash-group-label">快捷模板（展开到输入框草稿）</small>
          {templateItems.map(renderRow)}
        </div>
      ) : null}
    </>
  )
}

export function ComposerPreSendPreviewBar({
  expertAlias,
  skillNames,
  attachmentCount,
  mode,
  knowledgeSummary,
  strictBlocked = false,
}: {
  readonly expertAlias?: string | null | undefined
  readonly skillNames: readonly string[]
  readonly attachmentCount: number
  readonly mode: string | null
  readonly hasDraft: boolean
  readonly knowledgeSummary?: string | undefined
  readonly strictBlocked?: boolean | undefined
}): ReactNode {
  const parts: string[] = []
  if (expertAlias != null && expertAlias !== '') parts.push(`主责专家「${expertAlias}」`)
  if (skillNames.length > 0) parts.push(`技能 ${skillNames.join('、')}`)
  if (attachmentCount > 0) parts.push(`附件 ${String(attachmentCount)} 份`)
  if (mode !== null) parts.push(`模式 ${mode}`)
  if (knowledgeSummary !== undefined) parts.push(`知识范围：${knowledgeSummary}`)
  if (parts.length === 0) return null
  return (
    <div className="composer-presend-preview" role="status" aria-label="发送前上下文预览">
      <small className="page-note">{`即将随消息携带：${parts.join(' · ')}${strictBlocked ? ' · 严格范围能力缺失，发送已阻断' : ''}`}</small>
    </div>
  )
}
