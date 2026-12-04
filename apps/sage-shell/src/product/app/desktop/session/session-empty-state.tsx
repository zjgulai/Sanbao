import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'

/**
 * CUX-06 (ADR-0585 §6 #13 / §5.8): honest empty-state greeting & optional expert scene cards.
 * Never invents fake templates when none are supplied from the expert skill directory, and never
 * displays legacy placeholder text such as "当前会话尚无可读消息".
 */

export interface SessionEmptyTemplate {
  readonly id: string
  readonly title: string
  readonly description?: string | null
  readonly prompt: string
}

export interface SessionEmptyStateProps {
  readonly greeting?: string
  readonly expertLabel?: string | null
  readonly templates?: readonly SessionEmptyTemplate[]
  readonly onSelectTemplate?: (template: SessionEmptyTemplate) => void
}

const MAX_EMPTY_TEMPLATES = 6

export function SessionEmptyState({
  greeting = '你好，告诉我这次要处理什么任务',
  expertLabel,
  templates = [],
  onSelectTemplate,
}: SessionEmptyStateProps): ReactNode {
  const visibleTemplates = templates.slice(0, MAX_EMPTY_TEMPLATES)

  return <section className="session-empty" data-empty-state="true" aria-label="新会话引导">
    <div className="session-empty-greeting">
      <p>{greeting}</p>
      {expertLabel !== undefined && expertLabel !== null && expertLabel.trim() !== ''
        ? <p className="control-note">{`当前由「${expertLabel.trim()}」协助处理，可直接输入目标或选择常用场景。`}</p>
        : null}
    </div>
    {visibleTemplates.length > 0
      ? <div className="welcome-suggestions" aria-label="推荐场景模板">
        <p className="welcome-suggestions-title">常用场景示例</p>
        <div className="suggestion-grid">
          {visibleTemplates.map((template) => onSelectTemplate !== undefined
            ? <button key={template.id} type="button" className="suggestion-card"
              onClick={() => onSelectTemplate(template)}>
              <span className="suggestion-icon" aria-hidden="true"><Icon name="compose" size={16} /></span>
              <span className="suggestion-copy">
                <strong>{template.title}</strong>
                {template.description ? <span className="control-note">{template.description}</span> : null}
              </span>
            </button>
            : <article key={template.id} className="suggestion-card">
              <span className="suggestion-icon" aria-hidden="true"><Icon name="compose" size={16} /></span>
              <span className="suggestion-copy">
                <strong>{template.title}</strong>
                {template.description ? <span className="control-note">{template.description}</span> : null}
              </span>
            </article>)}
        </div>
      </div>
      : null}
  </section>
}
