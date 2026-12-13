import { useMemo, useState, type ReactNode } from 'react'

import type { DesktopPlaybookRun } from '../client/client.js'
import { clusterPlaybookFailures } from './evolution-clusters.js'
import { postMemory } from '../settings/memory-directory.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** A16 (ADR-0501): the failure side of the experience loop, over the run records already on
 *  this page. Clusters are computed locally from retained runs; a proposal is created ONLY by
 *  an explicit click, and its text is edited by the human before saving. Nothing here runs in
 *  the background and nothing is promoted from this section. */

function proposalTemplate(reason: string, count: number, latestAt: string | null): string {
  const when = latestAt === null ? '时间未记录' : latestAt
  return `问题「${reason}」出现 ${String(count)} 次（最近 ${when}），建议检查这一步的说明、顺序和文件夹设置。`
}

export function OrchestrationEvolutionSection({ runs }: { readonly runs: readonly DesktopPlaybookRun[] }): ReactNode {
  const report = useMemo(() => clusterPlaybookFailures(runs), [runs])
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  if (report.failedSteps === 0) {
    return <section className="usage-card" aria-label="失败汇总与改进建议">
      <h3>失败汇总与改进建议</h3>
      <p className="workspace-note">运行记录里没有失败的步骤。</p>
    </section>
  }

  const save = async (reason: string) => {
    setBusy(true)
    setNotice(null)
    try {
      const cluster = report.clusters.find((entry) => entry.reason === reason)
      const result = await postMemory({
        action: 'proposal-create',
        clusterKey: reason,
        content: draft.trim(),
        sampleRefs: (cluster?.samples ?? []).map((sample) => `${sample.runRef}#${String(sample.ordinal)}`),
      })
      if (result.state === 'saved') {
        setEditing(null)
        setDraft('')
        setNotice('已存为改进建议，可在「设置 › 记忆」里确认并启用。')
      } else {
        setNotice(result.message ?? explainRefusal('保存建议没成功', result.code ?? result.state))
      }
    } finally {
      setBusy(false)
    }
  }

  return <section className="usage-card" aria-label="失败汇总与改进建议">
    <h3>失败汇总与改进建议</h3>
    <p className="workspace-note">
      {`已检查最近 ${String(report.runsScanned)} 条记录，共有 ${String(report.failedSteps)} 个失败步骤。`}
      {report.omittedClusters > 0 ? `另有 ${String(report.omittedClusters)} 类未展开。` : ''}
    </p>
    <ul className="workspace-list" aria-label="失败聚类列表">
      {report.clusters.map((cluster) => <li key={cluster.reason} className="matter-row partition-row">
        <div className="partition-row-main">
          <strong>{cluster.reason}</strong>
          <small>
            {`${String(cluster.count)} 次 · 最近 ${cluster.latestAt ?? '时间未记录'} · `}
            {cluster.samples.map((sample) => `${sample.playbookName} 第 ${String(sample.ordinal)} 步`).join('、')}
          </small>
          {editing === cluster.reason
            ? <div>
              <textarea aria-label={`提案内容 ${cluster.reason}`} value={draft} rows={3}
                onChange={(event) => setDraft(event.currentTarget.value)} />
              <button type="button" className="primary-button" disabled={busy || draft.trim() === ''}
                aria-label={`保存提案 ${cluster.reason}`} onClick={() => { void save(cluster.reason) }}>保存提案</button>
              <button type="button" className="text-button" disabled={busy}
                aria-label={`取消提案 ${cluster.reason}`} onClick={() => { setEditing(null); setDraft('') }}>取消</button>
            </div>
            : <button type="button" className="text-button" disabled={busy || editing !== null}
              aria-label={`生成提案 ${cluster.reason}`}
              onClick={() => { setEditing(cluster.reason); setDraft(proposalTemplate(cluster.reason, cluster.count, cluster.latestAt)) }}>
              生成提案
            </button>}
        </div>
        <span className="sage-tone-badge" data-tone="warning">{`${String(cluster.count)} 次`}</span>
      </li>)}
    </ul>
    {notice !== null ? <p className="workspace-note" role="status">{notice}</p> : null}
  </section>
}
