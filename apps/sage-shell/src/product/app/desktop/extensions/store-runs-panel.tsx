/** The Store half of the 进行中 page (D5.5, PRD 6.2): runs that are queued, running, awaiting
 *  acceptance, cancelled inside the appeal window or under appeal, read over `/.sage/store`.
 *  A failed read is an inline panel with 重试, never an empty list; rows are read-only this
 *  batch — the conversation card (D5.4) and the website carry the actions. */
import { useEffect, type ReactNode } from 'react'

import { Button } from '../ui/button.js'
import { useDesktopCopy, useDesktopLocale } from '../ui/i18n.js'
import { isActiveStoreRun, refreshStoreRuns, useStoreRuns, type StoreRunRow } from './store-activity-client.js'
import { refreshStoreCatalog, storeCatalogSnapshot, useStoreCatalog } from './store-catalog-client.js'
import { credits, fillCopy, moment, type StoreRunLang } from './store-run-format.js'
import { STORE_WORKFLOW_COPY } from './store-workflow-catalog.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'

type StoreRunsCopy = DesktopCopyCatalog['storeRuns']

type RowBadgeTone = 'success' | 'warning' | 'neutral'

function workflowName(row: StoreRunRow, lang: StoreRunLang): string {
  const fromApi = lang === 'en' ? row.nameEn : row.nameZh
  if (fromApi !== '') return fromApi
  return STORE_WORKFLOW_COPY[row.workflow]?.[lang]?.name ?? row.workflow
}

function badgeOf(row: StoreRunRow, copy: StoreRunsCopy): { readonly text: string, readonly tone: RowBadgeTone } {
  if (row.state === 'queued') return { text: copy.badgeQueued, tone: 'neutral' }
  if (row.state === 'running') {
    return row.cancelRequested ? { text: copy.badgeCancelling, tone: 'neutral' } : { text: copy.badgeRunning, tone: 'success' }
  }
  if (row.appealState === 'open') return { text: copy.badgeAppeal, tone: 'warning' }
  if (row.state === 'cancelled') return { text: copy.badgeCancelled, tone: 'neutral' }
  return { text: copy.badgeDelivered, tone: 'warning' }
}

function detailOf(row: StoreRunRow, copy: StoreRunsCopy, lang: StoreRunLang): string {
  if (row.state === 'queued') return copy.queueLead
  if (row.state === 'running') return fillCopy(copy.progressValue, { done: row.done, total: row.total })
  if (row.appealState === 'open') return fillCopy(copy.appealValue, { number: row.appealNumber })
  if (row.state === 'cancelled') return fillCopy(copy.cancelledValue, { done: row.done, total: row.total })
  return fillCopy(copy.deliveredValue, { charged: credits(row.charged, lang), deadline: moment(row.appealDeadline, lang) })
}

function RunRow({ row, copy, lang }: { readonly row: StoreRunRow, readonly copy: StoreRunsCopy, readonly lang: StoreRunLang }): ReactNode {
  const name = workflowName(row, lang)
  const badge = badgeOf(row, copy)
  return <li className="store-runs-row" data-run-state={row.state} data-run={row.runId}>
    <div className="store-runs-row-main">
      <strong title={name}>{name}</strong>
      <small>{detailOf(row, copy, lang)}</small>
    </div>
    <span className="store-tag" data-tone={badge.tone}>{badge.text}</span>
  </li>
}

export function StoreRunsPanel(): ReactNode {
  const copyAll = useDesktopCopy()
  const copy = copyAll.storeRuns
  const lang = useDesktopLocale()
  const catalog = useStoreCatalog()
  const runs = useStoreRuns()
  useEffect(() => { if (storeCatalogSnapshot().kind === 'loading') void refreshStoreCatalog() }, [])
  const account = catalog.kind === 'read' ? catalog.account : null
  useEffect(() => { if (account !== null) void refreshStoreRuns(account) }, [account])
  const retry = account === null ? undefined : () => { void refreshStoreRuns(account, true) }
  let body: ReactNode
  if (catalog.kind === 'signed-out' || runs.kind === 'signed-out') {
    body = <p className="store-runs-note" role="status">{copy.signedOut}</p>
  } else if (catalog.kind === 'unavailable' || runs.kind === 'unavailable') {
    const code = runs.kind === 'unavailable' ? runs.code : catalog.kind === 'unavailable' ? catalog.code : 'store-unavailable'
    body = <div className="store-runs-note">
      <p className="store-inline-error" role="alert" data-reason={code}>{copy.unavailable}</p>
      {retry === undefined ? null : <Button variant="secondary" onClick={retry}>{copy.retry}</Button>}
    </div>
  } else if (account === null && catalog.kind === 'read') {
    body = <p className="store-runs-note" role="status">{copyAll.storeRun.noAccount}</p>
  } else if (catalog.kind === 'loading' || runs.kind === 'loading' || account === null) {
    body = <p className="store-runs-note" role="status">{copy.loading}</p>
  } else {
    const active = runs.items.filter((row) => isActiveStoreRun(row, Date.now()))
    body = active.length === 0
      ? <p className="store-runs-note" role="status">{copy.empty}</p>
      : <ul className="store-runs-list" aria-label={copy.title}>
        {active.map((row) => <RunRow key={row.runId} row={row} copy={copy} lang={lang} />)}
      </ul>
  }
  return <section className="welcome-content store-runs-panel" aria-label={copy.title}>
    <header className="store-runs-head">
      <h2 className="store-runs-title">{copy.title}</h2>
      {account === null ? null : <Button variant="ghost" aria-label={copy.refreshLabel}
        onClick={() => { void refreshStoreRuns(account, true) }}>{copy.refresh}</Button>}
    </header>
    {body}
  </section>
}
