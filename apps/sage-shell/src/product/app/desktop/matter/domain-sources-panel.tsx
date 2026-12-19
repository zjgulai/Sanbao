/**
 * E2E-12 (A03): CRUD controls for domain trigger sources (fs-watch, schedule, webhook).
 * Sends `workspaceId` (never raw host paths) so P1-T31 route authority stays intact.
 */
import { useState, type ReactNode } from 'react'

import { explainRefusal } from '../ui/reason-copy.js'
import {
  writeDesktopDomainSource,
  type DesktopDomainSource,
  type DesktopDomainSourceSavePayload,
  type DesktopDomainSourceType,
} from './domain-actions.js'

export interface DomainSourceWorkspaceOption {
  readonly workspaceId: string
  readonly title: string
}

function sourceIdentity(source: DesktopDomainSource): {
  readonly sourceType: DesktopDomainSourceType
  readonly id: string
  readonly rowKey: string
  readonly title: string
  readonly detail: string
} {
  if (source.kind === 'fs-watch') {
    return {
      sourceType: 'fs-watch',
      id: source.watchId,
      rowKey: `fs-watch:${source.watchId}`,
      title: `文件监听 ${source.watchId}`,
      detail: source.armed ? source.directory : `${source.directory} · ${source.reason ?? '未挂载'}`,
    }
  }
  if (source.kind === 'schedule') {
    return {
      sourceType: 'schedule',
      id: source.scheduleId,
      rowKey: `schedule:${source.scheduleId}`,
      title: `定时提醒 ${source.scheduleId}`,
      detail: source.armed ? '已绑定域工单' : `未挂载 · ${source.reason ?? ''}`,
    }
  }
  return {
    sourceType: 'webhook',
    id: source.sourceId,
    rowKey: `webhook:${source.sourceId}`,
    title: `Webhook ${source.sourceId}`,
    detail: source.armed ? (source.endpointUrl ?? '已挂载监听') : `未挂载 · ${source.reason ?? ''}`,
  }
}

function explainSourceRefusal(code: string): string {
  if (code === 'workspace-path-not-adoptable') return '工作区或目录不在可纳管范围内，不能保存监听源。'
  if (code === 'source-invalid') return '监听源参数不合法，请检查 ID 与必填项。'
  if (code === 'source-not-found') return '未找到对应的监听源，可能已被移除。'
  return explainRefusal('监听源操作未生效', code)
}

export function DomainSourcesPanel({ sources, workspaces, onChanged }: {
  readonly sources: readonly DesktopDomainSource[]
  readonly workspaces?: readonly DomainSourceWorkspaceOption[] | undefined
  readonly onChanged?: (() => void | Promise<void>) | undefined
}): ReactNode {
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(false)
  const [sourceType, setSourceType] = useState<DesktopDomainSourceType>('fs-watch')
  const [sourceId, setSourceId] = useState('')
  const [name, setName] = useState('')
  const [directory, setDirectory] = useState('')
  const [instruction, setInstruction] = useState('')
  const [secret, setSecret] = useState('')
  const [prompt, setPrompt] = useState('')
  const [workspaceId, setWorkspaceId] = useState('')
  const [expertRef, setExpertRef] = useState('')
  const [matterRef, setMatterRef] = useState('')
  const [autoDispatch, setAutoDispatch] = useState(false)

  const busy = pendingKey !== null
  const idTrim = sourceId.trim()
  const canSave = idTrim !== '' && (
    sourceType === 'schedule'
    || (sourceType === 'fs-watch' && directory.trim() !== '' && instruction.trim() !== '')
    || (sourceType === 'webhook' && secret.trim() !== '')
  )

  const runToggle = async (rowKey: string, type: DesktopDomainSourceType, id: string, enabled: boolean): Promise<void> => {
    setPendingKey(rowKey)
    setNotice('')
    const outcome = await writeDesktopDomainSource({ operation: 'source-toggle', sourceType: type, id, enabled })
    setPendingKey(null)
    if (outcome.kind === 'sources-saved') {
      setNotice(enabled ? `已启用监听源「${id}」。` : `已停用监听源「${id}」。`)
      await onChanged?.()
      return
    }
    setNotice(outcome.kind === 'refused' ? explainSourceRefusal(outcome.code) : '领域触发器服务暂时不可用，请稍后重试。')
  }

  const runRemove = async (rowKey: string, type: DesktopDomainSourceType, id: string): Promise<void> => {
    setPendingKey(rowKey)
    setNotice('')
    const outcome = await writeDesktopDomainSource({ operation: 'source-remove', sourceType: type, id })
    setPendingKey(null)
    setConfirmRemoveKey(null)
    if (outcome.kind === 'sources-saved') {
      setNotice(`已移除监听源「${id}」。`)
      await onChanged?.()
      return
    }
    setNotice(outcome.kind === 'refused' ? explainSourceRefusal(outcome.code) : '领域触发器服务暂时不可用，请稍后重试。')
  }

  const buildSavePayload = (): DesktopDomainSourceSavePayload => {
    const common = {
      id: idTrim,
      ...(workspaceId === '' ? {} : { workspaceId }),
      ...(expertRef.trim() === '' ? {} : { expertRef: expertRef.trim() }),
      ...(matterRef.trim() === '' ? {} : { matterRef: matterRef.trim() }),
      ...(autoDispatch ? { autoDispatch: true } : {}),
    }
    if (sourceType === 'fs-watch') {
      return {
        sourceType: 'fs-watch',
        ...common,
        ...(name.trim() === '' ? {} : { name: name.trim() }),
        directory: directory.trim(),
        instruction: instruction.trim(),
      }
    }
    if (sourceType === 'schedule') return { sourceType: 'schedule', ...common }
    return {
      sourceType: 'webhook',
      ...common,
      kind: 'github',
      secret: secret.trim(),
      ...(prompt.trim() === '' ? {} : { prompt: prompt.trim() }),
    }
  }

  const runSave = async (): Promise<void> => {
    setPendingKey('source-save')
    setNotice('')
    const savedId = idTrim
    const outcome = await writeDesktopDomainSource({ operation: 'source-save', ...buildSavePayload() })
    setPendingKey(null)
    if (outcome.kind === 'sources-saved') {
      setNotice(`已保存监听源「${savedId}」。`)
      setAdding(false)
      setSourceId('')
      setName('')
      setDirectory('')
      setInstruction('')
      setSecret('')
      setPrompt('')
      setExpertRef('')
      setMatterRef('')
      setAutoDispatch(false)
      await onChanged?.()
      return
    }
    setNotice(outcome.kind === 'refused' ? explainSourceRefusal(outcome.code) : '领域触发器服务暂时不可用，请稍后重试。')
  }

  const copyWebhookUrl = (source: Extract<DesktopDomainSource, { kind: 'webhook' }>): void => {
    const endpoint = source.endpointUrl?.trim()
    if (!endpoint) {
      setNotice('监听未启动，暂无法复制端点 URL。')
      return
    }
    const writeText = typeof navigator !== 'undefined' ? navigator.clipboard?.writeText : undefined
    if (typeof writeText === 'function') {
      void writeText.call(navigator.clipboard, endpoint).then(
        () => setNotice(`已复制回调端点：${endpoint}`),
        () => setNotice(`回调端点：${endpoint}`),
      )
    } else {
      setNotice(`回调端点：${endpoint}`)
    }
  }

  return <>
    {sources.length === 0
      ? null
      : <ul className="workspace-list" aria-label="监听源">
        {sources.map((source) => {
          const info = sourceIdentity(source)
          const confirming = confirmRemoveKey === info.rowKey
          return <li key={info.rowKey} className="matter-row" data-source-armed={source.armed ? 'true' : 'false'}>
            <div className="partition-row-main">
              <strong>{info.title}</strong>
              <span className="sage-tone-badge" data-tone={source.armed ? 'success' : 'neutral'}>
                {source.armed ? '监听中' : '已停用'}
              </span>
              <small>{info.detail}</small>
            </div>
            {source.kind === 'webhook'
              ? <>
                <button type="button" className="text-button" aria-label={`复制回调地址 ${info.id}`} disabled={busy || !source.endpointUrl}
                  onClick={() => copyWebhookUrl(source)}>复制地址</button>
                <button type="button" className="text-button" aria-label={`编辑监听源 ${info.id}`} disabled={busy}
                  onClick={() => {
                    setAdding(true)
                    setSourceType('webhook')
                    setSourceId(source.sourceId)
                    setNotice(`正在编辑「${source.sourceId}」，重新填写目标绑定与密钥后可更新。`)
                  }}>编辑</button>
              </>
              : null}
            <button type="button" className="text-button"
              aria-label={`${source.armed ? '停用' : '启用'}监听源 ${info.id}`}
              disabled={busy}
              onClick={() => void runToggle(info.rowKey, info.sourceType, info.id, !source.armed)}>
              {source.armed ? '停用' : '启用'}
            </button>
            {confirming
              ? <>
                <button type="button" className="text-button" aria-label={`确认移除监听源 ${info.id}`} disabled={busy}
                  onClick={() => void runRemove(info.rowKey, info.sourceType, info.id)}>确认移除</button>
                <button type="button" className="text-button" aria-label={`取消移除监听源 ${info.id}`} disabled={busy}
                  onClick={() => setConfirmRemoveKey(null)}>取消</button>
              </>
              : <button type="button" className="text-button" aria-label={`移除监听源 ${info.id}`} disabled={busy}
                onClick={() => setConfirmRemoveKey(info.rowKey)}>移除</button>}
          </li>
        })}
      </ul>}
    <div className="matter-row">
      <button type="button" className="text-button" aria-label="添加监听源" disabled={busy}
        onClick={() => { setAdding((prev) => !prev); setNotice('') }}>
        {adding ? '收起添加监听源' : '+ 添加监听源'}
      </button>
    </div>
    {adding
      ? <div className="usage-card" aria-label="新增监听源">
        <label className="workspace-create-field">监听源类型
          <select aria-label="监听源类型" value={sourceType}
            onChange={(event) => setSourceType(event.currentTarget.value as DesktopDomainSourceType)}>
            <option value="fs-watch">文件监听</option>
            <option value="schedule">定时提醒绑定</option>
            <option value="webhook">Webhook（GitHub）</option>
          </select>
        </label>
        <label className="workspace-create-field">监听源 ID
          <input aria-label="监听源 ID" value={sourceId} maxLength={64} placeholder="例如：watch-inbox 或 sched-1"
            onChange={(event) => setSourceId(event.currentTarget.value)} />
        </label>
        {sourceType === 'fs-watch'
          ? <>
            <label className="workspace-create-field">监听目录
              <input aria-label="监听目录" value={directory} placeholder="~/Documents/Sage-Inbox"
                onChange={(event) => setDirectory(event.currentTarget.value)} />
            </label>
            <label className="workspace-create-field">触发指令
              <input aria-label="触发指令" value={instruction} placeholder="文件变动后让专家执行什么任务"
                onChange={(event) => setInstruction(event.currentTarget.value)} />
            </label>
            <label className="workspace-create-field">监听名称（可选）
              <input aria-label="监听名称" value={name} maxLength={80}
                onChange={(event) => setName(event.currentTarget.value)} />
            </label>
          </>
          : null}
        {sourceType === 'schedule'
          ? <p className="page-note">填写已有定时提醒 ID，命中提醒时自动生成域工单。</p>
          : null}
        {sourceType === 'webhook'
          ? <>
            <label className="workspace-create-field">Webhook 密钥
              <input aria-label="Webhook 密钥" type="password" value={secret} maxLength={256}
                onChange={(event) => setSecret(event.currentTarget.value)} />
            </label>
            <label className="workspace-create-field">触发提示（可选）
              <input aria-label="Webhook 触发提示" value={prompt} maxLength={1000}
                onChange={(event) => setPrompt(event.currentTarget.value)} />
            </label>
          </>
          : null}
        {workspaces !== undefined && workspaces.length > 0
          ? <label className="workspace-create-field">绑定工作区（可选）
            <select aria-label="绑定工作区" value={workspaceId} onChange={(event) => setWorkspaceId(event.currentTarget.value)}>
              <option value="">不绑定特定工作区</option>
              {workspaces.map((ws) => <option key={ws.workspaceId} value={ws.workspaceId}>{ws.title}</option>)}
            </select>
          </label>
          : null}
        <label className="workspace-create-field">执行专家 ID（可选）
          <input aria-label="执行专家 ID" value={expertRef} maxLength={64} placeholder="留空由默认专家处理"
            onChange={(event) => setExpertRef(event.currentTarget.value)} />
        </label>
        <label className="workspace-create-field">关联事项 ID（可选）
          <input aria-label="关联事项 ID" value={matterRef} maxLength={64}
            onChange={(event) => setMatterRef(event.currentTarget.value)} />
        </label>
        <label className="workspace-create-field">
          <input type="checkbox" checked={autoDispatch} aria-label="触发后自动派发执行"
            onChange={(event) => setAutoDispatch(event.currentTarget.checked)} />
          {' '}触发后自动派发执行（无需人工点确认）
        </label>
        <button type="button" className="primary-button" aria-label="保存监听源" disabled={!canSave || busy}
          onClick={() => void runSave()}>保存监听源</button>
      </div>
      : null}
    {notice !== '' ? <p className="page-note" role="status">{notice}</p> : null}
  </>
}
