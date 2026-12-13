import { useState, type ReactNode } from 'react'

import { Button } from '../ui/button.js'
import { ConfirmDialog } from '../ui/dialog.js'
import { useDesktopCopy } from '../ui/i18n.js'
import type { WorkspaceRuleRecord } from './workspace-rules.js'

function summarizeRuleLineDiff(prevText: string, currentText: string): string {
  const prevLines = prevText.split('\n')
  const currLines = currentText.split('\n')
  const out: string[] = []
  const max = Math.max(prevLines.length, currLines.length)
  for (let i = 0; i < max; i += 1) {
    const a = prevLines[i]
    const b = currLines[i]
    if (a === b) continue
    if (a !== undefined) out.push(`- ${a}`)
    if (b !== undefined) out.push(`+ ${b}`)
  }
  return out.length === 0 ? '与当前版本文本完全一致。' : out.join('\n')
}

export const WORKSPACE_RULE_MAX_TITLE = 80
export const WORKSPACE_RULE_MAX_BODY = 16_384
export const WORKSPACE_RULE_MAX_VERSIONS = 50

export type WorkspaceRuleEditorPost =
  | { readonly action: 'rule-create'; readonly workspaceRef: string; readonly title: string; readonly body: string }
  | { readonly action: 'rule-update'; readonly ruleId: string; readonly title?: string; readonly body?: string }
  | { readonly action: 'rule-remove'; readonly ruleId: string }
  | { readonly action: 'rule-rollback'; readonly ruleId: string; readonly version: number }

export interface WorkspaceRuleEditorProps {
  readonly workspaceRef: string
  readonly rule: WorkspaceRuleRecord | null
  readonly creating: boolean
  readonly busy: boolean
  readonly draftTitle: string
  readonly draftBody: string
  readonly onDraftTitleChange: (next: string) => void
  readonly onDraftBodyChange: (next: string) => void
  readonly onCancelCreate: () => void
  readonly onSubmit: (request: WorkspaceRuleEditorPost) => Promise<void>
}

/** WSX-04 (ADR-0587 / BR-12): dual-pane right editor preserving 16,384-char bodies and 50 append-only versions. */
export function WorkspaceRuleEditor({
  workspaceRef,
  rule,
  creating,
  busy,
  draftTitle,
  draftBody,
  onDraftTitleChange,
  onDraftBodyChange,
  onCancelCreate,
  onSubmit,
}: WorkspaceRuleEditorProps): ReactNode {
  const copy = useDesktopCopy()
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editBody, setEditBody] = useState('')
  const [historyRuleId, setHistoryRuleId] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  if (creating) {
    return (
      <div className="ws-rules-editor" role="group" aria-label="新建规则">
        <input
          type="text"
          aria-label="规则标题"
          placeholder="规则标题"
          maxLength={WORKSPACE_RULE_MAX_TITLE}
          value={draftTitle}
          disabled={busy}
          onChange={(event) => onDraftTitleChange(event.currentTarget.value)}
        />
        <textarea
          aria-label="规则正文"
          placeholder="规则正文"
          maxLength={WORKSPACE_RULE_MAX_BODY}
          value={draftBody}
          disabled={busy}
          rows={6}
          onChange={(event) => onDraftBodyChange(event.currentTarget.value)}
        />
        <div className="ws-card-actions">
          <small className="page-note">{`${String(draftBody.length)} / ${String(WORKSPACE_RULE_MAX_BODY)}`}</small>
          <Button
            variant="ghost"
            aria-label="取消新建规则"
            disabled={busy}
            onClick={onCancelCreate}
          >
            取消
          </Button>
          <Button
            variant="primary"
            aria-label="保存新规则"
            disabled={busy || draftTitle.trim() === ''}
            onClick={() => {
              void onSubmit({
                action: 'rule-create',
                workspaceRef,
                title: draftTitle,
                body: draftBody,
              })
            }}
          >
            保存
          </Button>
        </div>
      </div>
    )
  }

  if (rule === null) {
    return (
      <div className="ws-rules-editor">
        <p className="workspace-note">从左侧选择一条规则查看正文和历史版本，或点击「新建规则」新增约定。</p>
      </div>
    )
  }

  const editing = editingRuleId === rule.ruleId
  const historyOpen = historyRuleId === rule.ruleId
  const latestVersion = rule.versions[rule.versions.length - 1]?.version
  const prevVersion = rule.versions.length >= 2 ? rule.versions[rule.versions.length - 2]?.version : undefined

  return (
    <div className="ws-rules-editor">
      {editing ? (
        <div className="workspace-rename" role="group" aria-label={`编辑规则 ${rule.title}`}>
          <input
            type="text"
            aria-label="规则标题"
            maxLength={WORKSPACE_RULE_MAX_TITLE}
            value={editTitle}
            disabled={busy}
            onChange={(event) => setEditTitle(event.currentTarget.value)}
          />
          <textarea
            aria-label="规则正文"
            maxLength={WORKSPACE_RULE_MAX_BODY}
            value={editBody}
            disabled={busy}
            rows={8}
            onChange={(event) => setEditBody(event.currentTarget.value)}
          />
          <div className="ws-card-actions">
            <small className="page-note">{`${String(editBody.length)} / ${String(WORKSPACE_RULE_MAX_BODY)}`}</small>
            <Button
              variant="ghost"
              aria-label="取消编辑规则"
              disabled={busy}
              onClick={() => setEditingRuleId(null)}
            >
              取消
            </Button>
            <Button
              variant="primary"
              aria-label={`保存规则 ${rule.title}`}
              disabled={busy || editTitle.trim() === ''}
              onClick={() => {
                void onSubmit({
                  action: 'rule-update',
                  ruleId: rule.ruleId,
                  title: editTitle,
                  body: editBody,
                }).then(() => {
                  setEditingRuleId(null)
                })
              }}
            >
              保存新版本
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="ws-card-head">
            <div className="ws-card-identity">
              <strong>{rule.title}</strong>
              <small className="page-note">{`v${String(rule.versions.length)} · 更新于 ${rule.updatedAt}`}</small>
            </div>
            <div className="ws-detail-actions">
              <button
                type="button"
                className="text-button"
                aria-label={`编辑规则 ${rule.title}`}
                disabled={busy}
                onClick={() => {
                  setEditingRuleId(rule.ruleId)
                  setEditTitle(rule.title)
                  setEditBody(rule.body)
                  setHistoryRuleId(null)
                }}
              >
                编辑
              </button>
              {prevVersion === undefined ? null : (
                <button
                  type="button"
                  className="text-button"
                  aria-label={`一键回滚到上一版 v${String(prevVersion)}`}
                  disabled={busy}
                  onClick={() => {
                    void onSubmit({
                      action: 'rule-rollback',
                      ruleId: rule.ruleId,
                      version: prevVersion,
                    })
                  }}
                >
                  回滚上一版
                </button>
              )}
              <button
                type="button"
                className="text-button"
                aria-label={`查看规则历史 ${rule.title}`}
                disabled={busy}
                onClick={() => setHistoryRuleId(historyOpen ? null : rule.ruleId)}
              >
                历史
              </button>
              <button
                type="button"
                className="text-button danger-button"
                aria-label={`删除规则 ${rule.title}`}
                disabled={busy}
                onClick={() => setConfirmingDelete(true)}
              >
                删除
              </button>
            </div>
          </div>

          <p className="workspace-rule-body">{rule.body}</p>
          <small className="page-note">{`${String(rule.body.length)} / ${String(WORKSPACE_RULE_MAX_BODY)}`}</small>

          {!historyOpen ? null : (
            <div className="workspace-block">
              <p className="page-note">{copy.workspace.rulesHistoryLimitNotice}</p>
              <ol className="ws-rules-history" aria-label={`规则 ${rule.title} 版本历史`}>
                {[...rule.versions].reverse().map((version) => (
                  <li key={version.version} className="ws-files-row">
                    <div>
                      <span>{`v${String(version.version)} · ${version.savedAt}`}</span>
                      <details>
                        <summary>查看正文与版本差异</summary>
                        <p className="workspace-rule-body">{version.body}</p>
                        {version.version === latestVersion ? null : (
                          <pre className="edit-draft-diff-body" aria-label={`v${String(version.version)} 与当前版本差异`}>
                            {summarizeRuleLineDiff(version.body, rule.body)}
                          </pre>
                        )}
                      </details>
                    </div>
                    {version.version !== latestVersion ? (
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`回滚到 v${String(version.version)}`}
                        disabled={busy}
                        onClick={() => {
                          void onSubmit({
                            action: 'rule-rollback',
                            ruleId: rule.ruleId,
                            version: version.version,
                          })
                        }}
                      >
                        回滚到此版本
                      </button>
                    ) : (
                      <span className="control-note">当前版本</span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {!confirmingDelete ? null : (
            <ConfirmDialog
              variant="danger"
              title={`删除规则「${rule.title}」？`}
              message="删除后该条规则将从本工作区移除，后续任务不再自动附带；如需恢复请重新新建。"
              confirmLabel="确认删除"
              cancelLabel={copy.common.cancel}
              busy={busy}
              onCancel={() => setConfirmingDelete(false)}
              onConfirm={() => {
                setConfirmingDelete(false)
                void onSubmit({ action: 'rule-remove', ruleId: rule.ruleId })
              }}
            />
          )}
        </>
      )}
    </div>
  )
}
