/**
 * T-W4-02-WIRE: the 55 成果 projection of cloud workflow deliverables.
 *
 * The three files shown here are the same signed links the delivery card renders — one source,
 * two surfaces. A run with no link stays visible as 待核对 rather than disappearing; a refused
 * read is an unavailable state, never an empty library. The internal execution ledger has no
 * entry on either surface.
 */
import { useEffect, useState, type ReactNode } from 'react'

import { DELIVERABLE_LABELS, type StoreDeliverableKind } from '../extensions/store-run-contract.js'
import {
  materializeStoreRunDeliverables,
  readStoreDeliverables,
  type StoreLibraryRun,
} from '../extensions/store-run-client.js'
import { StatePanel } from '../ui/state-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'

type LibraryState =
  | { readonly state: 'loading' }
  | { readonly state: 'read'; readonly runs: readonly StoreLibraryRun[] }
  | { readonly state: 'refused'; readonly code: string }

export function StoreDeliverablesSection(): ReactNode {
  const [state, setState] = useState<LibraryState>({ state: 'loading' })
  const [syncingRunId, setSyncingRunId] = useState<string | null>(null)

  const load = (): void => {
    setState({ state: 'loading' })
    void readStoreDeliverables().then((result) => {
      setState(result.state === 'read'
        ? { state: 'read', runs: result.data }
        : { state: 'refused', code: result.code })
    })
  }

  const syncToWorkspace = (runId: string): void => {
    setSyncingRunId(runId)
    void materializeStoreRunDeliverables(runId).then(() => {
      setSyncingRunId(null)
      load()
    })
  }

  useEffect(() => { load() }, [])

  if (state.state === 'loading') {
    return <section className="usage-card store-deliverables-library" aria-label="云端工作流交付">
      <p className="page-note" role="status">正在读取云端工作流交付…</p>
    </section>
  }
  if (state.state === 'refused') {
    return <section className="usage-card store-deliverables-library" aria-label="云端工作流交付">
      <StatePanel
        tone="unavailable"
        icon="refresh"
        title="云端工作流交付暂时读不出来"
        detail={`${explainRefusal('云端工作流交付没有读到', state.code)}这不代表没有交付。`}
        reason={state.code}
        primary={{ label: '重试', ariaLabel: '重新读取云端工作流交付', onClick: load }}
      />
    </section>
  }
  if (state.runs.length === 0) {
    return <section className="usage-card store-deliverables-library" aria-label="云端工作流交付">
      <StatePanel
        tone="empty"
        icon="grid"
        title="还没有云端工作流交付。"
        detail="运行完成的报告、评论明细与主题编码表会出现在这里。"
      />
    </section>
  }
  return <section className="usage-card store-deliverables-library" aria-label="云端工作流交付">
    <div className="settings-observed-row">
      <div>
        <strong>云端工作流交付</strong>
        <small className="page-note">与交付卡使用同一份签名链接；下载有效期以链接为准。</small>
      </div>
      <button type="button" className="text-button" aria-label="刷新云端工作流交付" onClick={load}>刷新</button>
    </div>
    <ul className="workspace-list" aria-label="云端工作流交付列表">
      {state.runs.map((run) => <li key={run.runId} className="matter-row" data-store-run={run.runId}>
        <div className="settings-observed-row">
          <span className="settings-row-text">
            <strong>{run.workflowName}</strong>
            <small>{[`运行 ${run.runId}`, run.finishedAt === null ? null : `完成于 ${run.finishedAt}`]
              .filter((part): part is string => part !== null).join(' · ')}</small>
          </span>
          <button
            type="button"
            className="text-button"
            aria-label={`同步运行 ${run.runId} 交付至工作区`}
            disabled={syncingRunId === run.runId}
            onClick={() => syncToWorkspace(run.runId)}
          >
            同步至工作区
          </button>
        </div>
        <ul className="workspace-list" aria-label={`运行 ${run.runId} 的交付文件`}>
          {run.deliverables.map((item) => {
            const wsFile = run.workspaceFiles?.find((f) => f.kind === item.kind || f.filename === item.filename)
            return <li key={item.kind} className="settings-observed-row" data-kind={item.kind}>
              <span className="settings-row-text">
                <strong>{DELIVERABLE_LABELS[item.kind as StoreDeliverableKind] ?? item.kind}</strong>
                <small>
                  {`${item.filename} · ${String(item.size)} B`}
                  {wsFile !== undefined ? ` · 已落入工作区 ${wsFile.relativePath}` : ''}
                </small>
              </span>
              {item.url === null
                ? (wsFile !== undefined
                    ? <span className="control-item-badge" data-state="workspace">{wsFile.relativePath}</span>
                    : <span className="control-item-badge" data-state="pending">下载链接待核对</span>)
                : <a className="text-button" href={item.url} download={item.filename} target="_blank" rel="noreferrer">打开</a>}
            </li>
          })}
          {(run.workspaceFiles ?? []).filter((f) => f.kind === 'reviewed_draft').map((draftFile) => (
            <li key={draftFile.artifactId} className="settings-observed-row" data-kind="reviewed_draft">
              <span className="settings-row-text">
                <strong>已复核对外草稿</strong>
                <small>{`${draftFile.filename} · ${String(draftFile.size)} B · 已落入工作区 ${draftFile.relativePath}`}</small>
              </span>
              <span className="control-item-badge" data-state="workspace">{draftFile.relativePath}</span>
            </li>
          ))}
        </ul>
      </li>)}
    </ul>
  </section>
}
