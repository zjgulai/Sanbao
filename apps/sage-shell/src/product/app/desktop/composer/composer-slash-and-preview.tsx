/**
 * F02a (Figma 2520:43..591 & Composer v3):
 * 1. Dual-grouped slash command palette (`会话命令` vs `快捷模板`) preserving contiguous option indices.
 * 2. Pre-send context & recall preview bar so the user sees what will accompany the next message
 *    before hitting Send.
 */
import type { ReactNode } from 'react'
import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import { SKILL_DISPLAY_TITLES, SKILL_SOP_BRIEFS } from '../../../experts/expert-skill-bundles.js'
import type { DesktopInputSelections, DesktopInputSkill, DesktopReadoutKnowledge } from '../client/client.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'

export const MAX_SLASH_VISIBLE = 40
const HAN_RE = /[\u4e00-\u9fff]/u

export function resolveSkillDisplayTitle(skill: Pick<DesktopInputSkill, 'name' | 'displayName'>): string {
  const own = skill.displayName?.trim() || ''
  const dict = SKILL_SOP_BRIEFS[skill.name]?.title ?? SKILL_DISPLAY_TITLES[skill.name]
  return own && (HAN_RE.test(own) || !dict) ? own : dict ?? (own || skill.name)
}

export function slashMatchRank(q: string, slug: string, title: string, desc: string): number {
  if (!q) return 0
  const s = slug.toLowerCase()
  const t = title.toLowerCase()
  return s.startsWith(q) ? (s === q ? 0 : 1)
    : t.startsWith(q) ? 2
      : t.includes(q) ? 3
        : (s.includes(q) || desc.toLowerCase().includes(q)) ? 4
          : -1
}

const EXPERT_BY_ID: ReadonlyMap<string, ExpertRecord> = new Map(
  EXPERT_REGISTRY.experts.map((expert) => [expert.id, expert]),
)

function resolveSlashLeadExpert(item: SlashMenuItem): ExpertRecord {
  const hay = `${item.command} ${item.displayTitle ?? ''} ${item.summary}`.toLowerCase()
  const targetId = /margin|roas|毛利|财务|账/u.test(hay) ? 'AGT-041'
    : /合规|法务|epr|专利|侵权|隐私/u.test(hay) ? 'AGT-043'
      : /物流|运费|freight|补货|库存|fob/u.test(hay) ? 'AGT-019'
        : /竞品|差评|voc|选品|市场/u.test(hay) ? 'AGT-007'
          : /listing|文案|本地化|翻译|广告|达人/u.test(hay) ? 'AGT-028'
            : item.session || item.kind === 'session' ? 'AGT-049'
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
  readonly displayTitle?: string
}

export function buildComposerSlashSuggestions(input: {
  readonly slashPrefix: string
  readonly sessionCommands?: readonly { readonly name: string; readonly description: string; readonly hint?: string }[] | undefined
  readonly registry: readonly { readonly command: string; readonly syntax: string; readonly summary: string }[]
  readonly inputSelections?: DesktopInputSelections | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly activeSkillName?: string | null | undefined
}): readonly SlashMenuItem[] {
  const q = input.slashPrefix.replace(/^\/+/u, '').trim().toLowerCase()
  const seen = new Set<string>()
  const sess: [number, SlashMenuItem][] = []
  const skills: [number, SlashMenuItem][] = []
  const tmpl: [number, SlashMenuItem][] = []
  const add = (list: [number, SlashMenuItem][], rank: number, item: SlashMenuItem) => {
    const key = item.command.toLowerCase()
    if (rank >= 0 && !seen.has(key)) { seen.add(key); list.push([rank, item]) }
  }
  for (const c of input.sessionCommands ?? []) {
    const command = `/${c.name}`
    add(sess, slashMatchRank(q, c.name, c.name, c.description), {
      command, syntax: c.hint ? `${command} ${c.hint}` : command, summary: c.description, session: true, kind: 'session',
    })
  }
  for (const t of input.registry) add(tmpl, slashMatchRank(q, t.command.slice(1), '', t.summary), { ...t, kind: 'template' })
  const broken = input.readoutKnowledge?.state === 'read'
    ? input.readoutKnowledge.bases.filter((b) => b.kind === 'mcp' && b.mcpBinding?.connectorRemoved)
    : []
  const sel = new Set(
    input.inputSelections?.state === 'read'
      ? input.inputSelections.selected.filter((s) => s.kind === 'skill').map((s) => s.ref)
      : [],
  )
  for (const s of input.inputSelections?.state === 'read' ? input.inputSelections.skills : []) {
    if (s.userInvocable === false) continue
    const displayTitle = resolveSkillDisplayTitle(s)
    const desc = s.description ?? ''
    const rank = slashMatchRank(q, s.name, displayTitle, desc)
    if (rank < 0) continue
    const command = `/${s.name}`
    const bad = broken.find((b) => {
      const k = (b.mcpBinding?.mcpServerName ?? '').toLowerCase()
      return k !== '' && `${s.name} ${desc}`.toLowerCase().includes(k)
    })
    add(skills, rank, {
      command,
      syntax: command,
      displayTitle,
      summary: `技能 · ${desc || '选择后在启动时按需加载'}`,
      kind: 'skill',
      skillName: s.name,
      selected: input.activeSkillName === s.name || sel.has(s.name),
      ...(bad ? { warningBadge: `${bad.name} · 需重新授权` } : {}),
    })
  }
  const merged = !q
    ? [...sess, ...skills.slice(0, Math.max(0, MAX_SLASH_VISIBLE - sess.length - tmpl.length)), ...tmpl]
    : [...sess, ...skills, ...tmpl].sort((a, b) => a[0] - b[0])
  return merged.slice(0, MAX_SLASH_VISIBLE).map((x) => x[1])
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
  if (!items.length) return null
  const vis = items.slice(0, MAX_SLASH_VISIBLE)
  const groups: readonly [string, string, SlashMenuItem[]][] = [
    ['会话命令', '会话命令（发送后直接执行）', vis.filter((i) => i.session || i.kind === 'session')],
    ['技能与工作流', '技能与工作流', vis.filter((i) => i.kind === 'skill' || i.kind === 'workflow')],
    ['快捷模板', '快捷模板（展开到输入框草稿）', vis.filter((i) => !i.session && i.kind !== 'session' && i.kind !== 'skill' && i.kind !== 'workflow')],
  ]
  let idx = 0
  return (
    <>
      {groups.filter((g) => g[2].length > 0).map(([label, heading, list]) => (
        <div key={label} role="group" aria-label={label}>
          <small className="page-note composer-slash-group-label">{heading}</small>
          {list.map((item) => {
            const cur = idx++
            const args = item.syntax.slice(item.command.length).trim()
            const show = item.kind === 'skill' && !!item.displayTitle && item.displayTitle !== item.command.slice(1)
            const lead = resolveSlashLeadExpert(item)
            return (
              <button
                key={item.command}
                id={`slash-opt-${item.command.slice(1)}`}
                type="button"
                role="option"
                aria-selected={cur === activeIndex}
                className="composer-slash-option"
                aria-label={`选用斜杠指令 ${item.command}`}
                title={item.summary}
                onClick={() => onPick(item)}>
                <ExpertPortrait expertId={lead.id} alias={lead.alias} fallbackUrl={lead.avatar} size={24} />
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                  <span className="composer-slash-head">
                    <strong>{show ? item.displayTitle : item.command}</strong>
                    {show ? <small>{item.command}</small> : args ? <small>{args}</small> : null}
                    {item.warningBadge ? <span className="composer-slash-warning">{item.warningBadge}</span> : null}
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
          })}
        </div>
      ))}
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
