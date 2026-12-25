/**
 * MKB-09 (ADR-0588): MCP Connector modal/panel wrapper over `McpFormV2`.
 * Replaces the legacy form + retired SSE selector while preserving `/.sage/extensions/mcp`
 * persistence, prefill support (`initialName`), editing (`editingServer`), probe, and host restart.
 */
import { useRef, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import {
  mcpFormV2DraftToWriteRequest,
  mcpServerToFormV2Draft,
  reconcileMcpSaveOutcome,
  restartDesktopMcpHost,
  writeDesktopMcp,
  type DesktopMcpServer,
} from './mcp-actions.js'
import { McpFormV2, type McpProbeOutcome, type McpSaveV2Outcome } from './mcp-form-v2.js'
import type { McpFormV2Draft } from './mcp-preset-templates.js'

/** Preserved for Wave 118 census guard & serverName normalization preview. */
export const MCP_JSON_PARSE_ERROR_NOTICE = '粘贴内容格式无法识别；本次修改不会保存或导入。'

export function serverNamePreview(name: string): string {
  return name.replaceAll('-', '_')
}

export interface McpFormProps {
  /** Called after discard confirmation or when clean close / delete succeeds. */
  readonly onClose: () => void
  readonly initialName?: string
  readonly editingServer?: DesktopMcpServer
  readonly onSaved?: () => void
  readonly onDeleted?: () => void
}

export function McpForm({
  onClose,
  initialName,
  editingServer,
  onSaved,
  onDeleted,
}: McpFormProps): ReactNode {
  const editingDraft = editingServer === undefined ? undefined : mcpServerToFormV2Draft(editingServer)
  const requestCloseRef = useRef<() => void>(onClose)

  const handleProbe = async (draft: McpFormV2Draft): Promise<McpProbeOutcome> => {
    const req = mcpFormV2DraftToWriteRequest('probe', draft)
    const outcome = await writeDesktopMcp(req)
    if (outcome.kind === 'probed') {
      return {
        ok: outcome.result.ok,
        durationMs: outcome.result.durationMs,
        ...(outcome.result.stage === undefined ? {} : { stage: outcome.result.stage }),
        ...(outcome.result.message === undefined ? {} : { message: outcome.result.message }),
        ...(outcome.result.toolNames === undefined ? {} : { toolNames: outcome.result.toolNames }),
        ...(outcome.result.truncated === undefined ? {} : { truncated: outcome.result.truncated }),
      }
    }
    if (outcome.kind === 'refused' || outcome.kind === 'unavailable') {
      return {
        ok: false,
        stage: 'connect',
        message: explainRefusal('连接测试未通过', outcome.code),
        durationMs: 0,
      }
    }
    return {
      ok: false,
      stage: 'connect',
      message: MCP_JSON_PARSE_ERROR_NOTICE,
      durationMs: 0,
    }
  }

  const handleSave = async (draft: McpFormV2Draft): Promise<McpSaveV2Outcome> => {
    const req = mcpFormV2DraftToWriteRequest('save', draft)
    const outcome = await writeDesktopMcp(
      req,
      editingServer?.updatedAt === undefined ? undefined : { previousUpdatedAt: editingServer.updatedAt },
    )
    if (outcome.kind === 'saved') {
      onSaved?.()
      return {
        ok: true,
        serverName: outcome.server.serverName,
        restartRequired: outcome.restartRequired !== false,
        ...(outcome.recoveredAfterTimeout === true ? { recoveredAfterTimeout: true } : {}),
      }
    }
    return {
      ok: false,
      code: outcome.kind === 'refused' || outcome.kind === 'unavailable'
        ? outcome.code
        : 'mcp-store-unavailable',
    }
  }

  const handleDelete = async (serverName: string): Promise<{ readonly ok: boolean; readonly code?: string }> => {
    const targetId = editingServer?.id ?? `mcp-client-${serverName}`
    const outcome = await writeDesktopMcp({ action: 'delete', id: targetId, clearCredentials: true })
    if (outcome.kind === 'deleted') {
      onDeleted?.()
      onClose()
      return { ok: true }
    }
    return {
      ok: false,
      code: outcome.kind === 'refused' || outcome.kind === 'unavailable'
        ? outcome.code
        : 'mcp-store-unavailable',
    }
  }

  const handleRestartHost = async (): Promise<{ readonly ok: boolean; readonly code?: string }> => {
    const first = await restartDesktopMcpHost(false)
    if (first.ok) return first
    if (first.code === 'session-busy-confirm-required') {
      return restartDesktopMcpHost(true)
    }
    return first
  }

  return <div className="sage-modal-frosted-backdrop" onClick={(event) => {
    if (event.target === event.currentTarget) requestCloseRef.current()
  }}>
    <section className="mcp-form sage-mcp-modal" role="dialog" aria-modal="true" aria-label={editingServer === undefined ? '添加自定义连接' : '编辑自定义连接'}>
      <header className="mcp-form-header">
        <h2>{editingServer === undefined ? '添加连接器' : `编辑 ${editingServer.displayName ?? editingServer.serverName}`}</h2>
        <button type="button" className="icon-button" aria-label="取消" onClick={() => requestCloseRef.current()}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <McpFormV2
        {...(editingDraft === undefined ? {} : { editingServer: editingDraft })}
        {...(editingServer === undefined ? {} : {
          editingImpact: {
            ...(editingServer.affectedExpertIds === undefined ? {} : { expertIds: editingServer.affectedExpertIds }),
            ...(editingServer.affectedWorkflowSlugs === undefined ? {} : { workflowSlugs: editingServer.affectedWorkflowSlugs }),
            ...(editingServer.boundKnowledgeBaseIds === undefined ? {} : { boundKbIds: editingServer.boundKnowledgeBaseIds }),
          },
        })}
        {...(editingDraft === undefined && initialName !== undefined ? { initialServerName: initialName } : {})}
        onClose={onClose}
        requestCloseRef={requestCloseRef}
        onProbe={handleProbe}
        onSave={handleSave}
        onCheckSaved={async (draft) => {
          const req = mcpFormV2DraftToWriteRequest('save', draft)
          if (req.action !== 'save') {
            return { settled: false, message: '请返回连接列表刷新以核对保存状态。' }
          }
          return reconcileMcpSaveOutcome(req, editingServer?.updatedAt)
        }}
        {...(editingServer === undefined ? {} : { onDelete: handleDelete })}
        onRestartHost={handleRestartHost}
      />
    </section>
  </div>
}
