/** Figma 帧 17 / WSX-04 (ADR-0587 / BR-12): dual-column per-workspace 「规则」 workbench
 *  over `/.sage/workspace-rules`. Filters to its own `workspaceRef`, preserves 16,384-char bodies
 *  and up to 50 append-only snapshots with non-destructive rollback, and renders honest `unavailable`
 *  without masquerading as an empty list. */
import { useEffect, useState, type ReactNode } from 'react'

import { useDesktopCopy } from '../ui/i18n.js'
import { formatRelativeTime } from '../ui/relative-time.js'
import { WorkspaceRuleEditor, type WorkspaceRuleEditorPost } from './workspace-rule-editor.js'
import { fetchWorkspaceRules, postWorkspaceRule, type WorkspaceRuleWriteOutcome, type WorkspaceRulesRead } from './workspace-rules.js'

export interface WorkspaceRulesSectionProps {
  readonly workspaceRef: string
  readonly workspaceTitle: string
  readonly onRuleCountChange?: (count: number) => void
}

type SectionRead = { readonly kind: 'loading' } | { readonly kind: 'read'; readonly value: WorkspaceRulesRead }

const outcomeNote = (outcome: WorkspaceRuleWriteOutcome | { readonly state: 'unavailable' }): string => {
  if (outcome.state === 'saved') return '已保存。'
  if (outcome.state === 'rejected') return outcome.message
  return '规则存储暂不可用，请稍后重试。'
}

export function WorkspaceRulesSection({ workspaceRef, workspaceTitle, onRuleCountChange }: WorkspaceRulesSectionProps): ReactNode {
  const copy = useDesktopCopy()
  const [read, setRead] = useState<SectionRead>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [creating, setCreating] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftBody, setDraftBody] = useState('')

  const reload = async (): Promise<void> => {
    setRead({ kind: 'read', value: await fetchWorkspaceRules() })
  }

  useEffect(() => {
    void reload()
  }, [workspaceRef])

  const rules = read.kind === 'read' && read.value.state === 'read'
    ? read.value.rules.filter((rule) => rule.workspaceRef === workspaceRef)
    : []

  useEffect(() => {
    if (read.kind === 'read' && read.value.state === 'read') {
      onRuleCountChange?.(read.value.rules.filter((rule) => rule.workspaceRef === workspaceRef).length)
    }
  }, [read, workspaceRef, onRuleCountChange])

  const selectedRule = rules.find((rule) => rule.ruleId === selectedId) ?? rules[0] ?? null

  const run = async (request: WorkspaceRuleEditorPost): Promise<void> => {
    setBusy(true)
    setNote('')
    const outcome = await postWorkspaceRule(request)
    setBusy(false)
    setNote(outcomeNote(outcome))
    if (outcome.state === 'saved') {
      if (request.action === 'rule-create') {
        setCreating(false)
        setDraftTitle('')
        setDraftBody('')
      }
      if (request.action === 'rule-remove' && selectedId === request.ruleId) {
        setSelectedId(null)
      }
      await reload()
    }
  }

  return (
    <div className="workspace-rules" aria-label={`工作区规则 ${workspaceTitle}`}>
      <p className="workspace-note">{copy.workspace.rulesAutoInjectNotice}</p>

      {read.kind === 'loading' ? (
        <p className="workspace-note" role="status">正在读取规则…</p>
      ) : read.value.state === 'unavailable' ? (
        <p className="workspace-note" role="status">规则存储暂不可用；可以重新打开此区块重试。</p>
      ) : (
        <>
          <p className="ws-rules-summary" role="status">
            {`当前生效规则 ${String(rules.length)} 条 · 新任务启动时自动注入上下文`}
          </p>
          <div className="ws-rules-workbench">
          <div className="ws-rules-rail">
            {rules.length === 0 ? (
              <p className="workspace-note" role="status">暂无规则。规则是工作区约定文档，由你声明并可回滚历史版本。</p>
            ) : (
              <ul className="workspace-rules-list" aria-label="规则清单">
                {rules.map((rule) => {
                  const active = !creating && selectedRule?.ruleId === rule.ruleId
                  const rel = formatRelativeTime(rule.updatedAt)
                  return (
                    <li key={rule.ruleId} className="workspace-rule-entry">
                      <button
                        type="button"
                        className={`text-button${active ? ' active' : ''}`}
                        aria-current={active ? 'true' : undefined}
                        disabled={busy}
                        onClick={() => {
                          setCreating(false)
                          setSelectedId(rule.ruleId)
                        }}
                      >
                        <strong>{rule.title}</strong>
                        <small className="page-note">
                          {`v${String(rule.versions.length)}${rel === null ? '' : ` · ${rel}`}`}
                        </small>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            <button
              type="button"
              className="text-button"
              aria-label={`新建规则 ${workspaceTitle}`}
              disabled={busy}
              onClick={() => setCreating(true)}
            >
              ＋ 新建规则
            </button>
          </div>

          <WorkspaceRuleEditor
            workspaceRef={workspaceRef}
            rule={selectedRule}
            creating={creating}
            busy={busy}
            draftTitle={draftTitle}
            draftBody={draftBody}
            onDraftTitleChange={setDraftTitle}
            onDraftBodyChange={setDraftBody}
            onCancelCreate={() => setCreating(false)}
            onSubmit={run}
          />
          </div>
        </>
      )}

      {note !== '' ? <p className="control-note" role="status">{note}</p> : null}
    </div>
  )
}
