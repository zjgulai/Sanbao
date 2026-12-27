import { useState, type ReactNode } from 'react'

import { Icon, type DesktopIconName } from '../ui/icons.js'
import { dispatchOpenArtifactStage } from './artifact-stage-pane.js'
import type { ConversationNode } from './session-assembly.js'
import { artifactKindLabel } from './session-copy.js'

/**
 * CUX-04 (ADR-0585 §6 #5): primary-column deliverable card (Level 1).
 * Keeps paths and internal IDs inside [data-tech-detail="true"], disables open actions
 * when state === 'absent', and collapses > 3 consecutive cards via SessionArtifactGroup.
 */

export type SessionArtifactNode = Extract<ConversationNode, { readonly kind: 'artifact' }>

export interface SessionArtifactCardProps {
  readonly node: SessionArtifactNode
  readonly onPreview?: (artifactRef: string) => void
  readonly onOpen?: (artifactRef: string) => void
}

export interface SessionArtifactGroupProps {
  readonly nodes: readonly SessionArtifactNode[]
  readonly onPreview?: (artifactRef: string) => void
  readonly onOpen?: (artifactRef: string) => void
}

const ARTIFACT_COLLAPSE_THRESHOLD = 3

function iconForArtifactType(artifactType: string): DesktopIconName {
  const lower = artifactType.toLowerCase()
  if (lower === 'csv' || lower === 'table' || lower === 'office') return 'chart'
  if (lower === 'code') return 'code'
  if (lower === 'image') return 'eye'
  if (lower === 'pdf' || lower === 'html' || lower === 'markdown') return 'book'
  return 'file'
}

const ARTIFACT_STATE_LABEL: Readonly<Record<SessionArtifactNode['state'], string>> = {
  ready: '可预览',
  absent: '文件已不在原位置',
  unconfirmed: '正在确认文件',
}

export function SessionArtifactCard({ node, onPreview, onOpen }: SessionArtifactCardProps): ReactNode {
  const kindLabel = artifactKindLabel(node.artifactType) ?? '文件'
  const stateLabel = ARTIFACT_STATE_LABEL[node.state]
  const isAbsent = node.state === 'absent'
  const isReady = node.state === 'ready'
  return <article className="sage-chat-card-l1 sage-artifact-card" data-node-kind="artifact" data-artifact-ref={node.artifactRef} data-artifact-state={node.state}>
    <div className="sage-artifact-main">
      <div className="sage-artifact-icon" aria-hidden="true">
        <Icon name={iconForArtifactType(node.artifactType)} size={16} />
      </div>
      <div className="sage-artifact-meta">
        <strong className="sage-artifact-title">{node.title}</strong>
        <div className="sage-artifact-sub">
          <span className="sage-tone-badge" data-tone={isReady ? 'success' : isAbsent ? 'warning' : 'brand'}>{kindLabel}</span>
          <span>{stateLabel}</span>
          {node.summary !== null && node.summary !== undefined && node.summary !== '' ? <span>{node.summary}</span> : null}
        </div>
        {node.techDetail !== null && node.techDetail !== undefined && node.techDetail !== ''
          ? <details className="sage-tech-detail" data-tech-detail="true">
            <summary>展开原始诊断详情</summary>
            <span>{node.techDetail}</span>
          </details>
          : null}
      </div>
    </div>
    <div className="sage-artifact-actions">
      <button type="button" className="artifact-trigger-cta" aria-label={`在右侧舞台打开 ${node.title}`}
        disabled={isAbsent}
        onClick={(event) => {
          onPreview?.(node.artifactRef)
          dispatchOpenArtifactStage({
            kind: 'artifact',
            title: node.title,
            subtitle: `${kindLabel} · ${stateLabel}`,
            ...(node.summary !== null && node.summary !== undefined && node.summary !== '' ? { summary: node.summary } : {}),
            artifactId: node.artifactRef,
            triggerEl: event.currentTarget,
          })
        }}><span>在右侧舞台打开</span><Icon name="right" size={12} /></button>
      <button type="button" className="primary-button" aria-label={`预览 ${node.title}`}
        disabled={isAbsent || onPreview === undefined}
        onClick={() => onPreview?.(node.artifactRef)}>预览</button>
      <button type="button" className="text-button" aria-label={`打开 ${node.title}`}
        disabled={isAbsent || onOpen === undefined}
        onClick={() => onOpen?.(node.artifactRef)}>打开</button>
    </div>
  </article>
}

export function SessionArtifactGroup({ nodes, onPreview, onOpen }: SessionArtifactGroupProps): ReactNode {
  const [expanded, setExpanded] = useState(false)
  if (nodes.length === 0) return null
  const shouldCollapse = nodes.length > ARTIFACT_COLLAPSE_THRESHOLD
  const visible = shouldCollapse && !expanded ? nodes.slice(0, ARTIFACT_COLLAPSE_THRESHOLD) : nodes
  const extraCount = nodes.length - ARTIFACT_COLLAPSE_THRESHOLD
  return <div className="sage-artifact-group" data-artifact-group="true" data-artifact-count={String(nodes.length)}>
    {visible.map((node) => <SessionArtifactCard key={node.key} node={node}
      {...(onPreview === undefined ? {} : { onPreview })}
      {...(onOpen === undefined ? {} : { onOpen })} />)}
    {shouldCollapse
      ? <button type="button" className="text-button" aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}>
        {expanded ? '收起其余成果' : `本轮共生成 ${String(nodes.length)} 份成果 · 展开其余 ${String(extraCount)} 份`}
      </button>
      : null}
  </div>
}
