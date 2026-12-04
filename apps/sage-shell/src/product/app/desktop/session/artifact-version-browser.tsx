/** F10 (帧 56): artifact version history + two-version read-only diff.
 *  The parent mounts this only after the user opens the disclosure, so no request
 *  fires for cards nobody inspects. `unavailable` names its reason; it never
 *  renders as an empty history or an empty diff. */
import { useCallback, useEffect, useState } from 'react'
import type { ArtifactDiff, ArtifactVersionList } from '../../../../appservice/contracts.js'
import { createDesktopKnowledgeBase } from '../client/client.js'
import { fetchArtifactDiff, fetchArtifactVersions } from './artifact-versions.js'
import { explainRefusal } from '../ui/reason-copy.js'

type VersionsState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'done'; readonly list: ArtifactVersionList }

function versionLabel(version: string, savedAt: string, size: number | null): string {
  const when = savedAt === '' ? '' : ` · ${savedAt.slice(0, 16).replace('T', ' ')}`
  const bytes = size === null ? '' : ` · ${size} B`
  return `${version}${when}${bytes}`
}

type DiffState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'done'; readonly result: ArtifactDiff }

export function ArtifactVersionBrowser({
  artifactId,
  name,
  onRestored,
}: {
  readonly artifactId: string
  readonly name: string
  readonly onRestored?: (() => void) | undefined
}) {
  const [versions, setVersions] = useState<VersionsState>({ phase: 'loading' })
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [diff, setDiff] = useState<DiffState | null>(null)
  const [diffNonce, setDiffNonce] = useState(0)
  const [restoring, setRestoring] = useState(false)
  const [restoreNote, setRestoreNote] = useState('')

  const reloadVersions = useCallback(async () => {
    const list = await fetchArtifactVersions(artifactId)
    setVersions({ phase: 'done', list })
    if (list.state === 'read' && list.versions.length >= 2) {
      setFrom(list.versions[0]!.version)
      setTo(list.versions[list.versions.length - 1]!.version)
    }
  }, [artifactId])

  useEffect(() => {
    let cancelled = false
    void fetchArtifactVersions(artifactId).then((list) => {
      if (cancelled) return
      setVersions({ phase: 'done', list })
      if (list.state === 'read' && list.versions.length >= 2) {
        setFrom(list.versions[0]!.version)
        setTo(list.versions[list.versions.length - 1]!.version)
      }
    })
    return () => { cancelled = true }
  }, [artifactId])

  useEffect(() => {
    if (diffNonce === 0 || from === '' || to === '') return
    let cancelled = false
    setDiff({ kind: 'loading' })
    void fetchArtifactDiff(artifactId, from, to).then((result) => {
      if (!cancelled) setDiff({ kind: 'done', result })
    })
    return () => { cancelled = true }
  }, [artifactId, from, to, diffNonce])

  const versionOptions = versions.phase === 'done' && versions.list.state === 'read'
    ? versions.list.versions
    : []

  return (
    <div className="artifact-versions" data-artifact-versions={artifactId}>
      <p className="artifact-versions-title">{name} · 版本历史</p>
      {versions.phase === 'loading' && <p className="artifact-versions-note">正在读取版本…</p>}
      {versions.phase === 'done' && versions.list.state === 'unavailable' && (
        <p className="artifact-versions-note" data-reason={versions.list.reason}>版本历史暂时读不出来。</p>
      )}
      {versions.phase === 'done' && versions.list.state === 'read' && versionOptions.length === 0 && (
        <p className="artifact-versions-note">该成果暂无已确认版本。</p>
      )}
      {versions.phase === 'done' && versions.list.state === 'read' && versionOptions.length > 0 && (
        <>
          <ul className="artifact-versions-list">
            {versionOptions.map((record, idx) => {
              const isLatest = idx === versionOptions.length - 1
              return (
                <li key={record.version} className="artifact-versions-item">
                  <span>{versionLabel(record.version, record.savedAt, record.size)}</span>
                  {!isLatest
                    ? <button
                        type="button"
                        className="text-button"
                        disabled={restoring}
                        aria-label={`恢复到版本 ${record.version}`}
                        onClick={() => {
                          setRestoring(true)
                          setRestoreNote('')
                          void createDesktopKnowledgeBase({
                            kind: 'artifact-restore-version',
                            artifactId,
                            targetVersion: record.version,
                          }).then(async (outcome) => {
                            setRestoring(false)
                            if (outcome.ok) {
                              setRestoreNote(`已从 ${record.version} 无损恢复并生成新版本 ${outcome.baseId ?? ''}。`)
                              await reloadVersions()
                              onRestored?.()
                              return
                            }
                            setRestoreNote(explainRefusal('恢复版本未生效', outcome.code ?? 'knowledge-store-unavailable'))
                          })
                        }}>
                        {`恢复到 ${record.version}`}
                      </button>
                    : <small className="page-note">当前最新</small>}
                </li>
              )
            })}
          </ul>
          {restoreNote !== '' ? <p className="artifact-versions-note" role="status">{restoreNote}</p> : null}
          {versionOptions.length >= 2 && (
            <div className="artifact-versions-compare">
              <label className="artifact-versions-field">
                基准版本
                <select value={from} onChange={(event) => setFrom(event.target.value)}>
                  {versionOptions.map((record) => (
                    <option key={record.version} value={record.version}>{record.version}</option>
                  ))}
                </select>
              </label>
              <label className="artifact-versions-field">
                对比版本
                <select value={to} onChange={(event) => setTo(event.target.value)}>
                  {versionOptions.map((record) => (
                    <option key={record.version} value={record.version}>{record.version}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="artifact-versions-diff-button"
                disabled={from === '' || to === '' || from === to}
                onClick={() => setDiffNonce((nonce) => nonce + 1)}
              >
                查看差异
              </button>
            </div>
          )}
          {diffNonce > 0 && from !== '' && to !== '' && from !== to && diff !== null && (
            <div className="artifact-versions-diff" data-artifact-diff="">
              {diff.kind === 'loading' && <p className="artifact-versions-note">正在对比…</p>}
              {diff.kind === 'done' && diff.result.state === 'unavailable' && (
                <p className="artifact-versions-note" data-reason={diff.result.reason}>差异暂时读不出来。</p>
              )}
              {diff.kind === 'done' && diff.result.state === 'read' && (
                <>
                  <p className="artifact-versions-diff-head">
                    {diff.result.fromVersion} → {diff.result.toVersion}
                    {diff.result.note !== null && diff.result.note !== '' ? ` · ${diff.result.note}` : ''}
                  </p>
                  {diff.result.hunks.length === 0 ? (
                    <p className="artifact-versions-note">两版内容一致。</p>
                  ) : (
                    <pre className="artifact-versions-hunks">
                      {diff.result.hunks.map((hunk, index) => (
                        <span
                          key={index}
                          className={`artifact-hunk artifact-hunk-${hunk.kind}`}
                        >{hunk.text}</span>
                      ))}
                    </pre>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
