/** The Sage Credits card on the 账号与设置 › 个人资料 pane (D5.6, PRD 6.2 用量): balance,
 *  this period's usage and the per-workflow detail, read over `/.sage/store`. Top-up only
 *  opens the website billing page in the system browser; the App never collects payment.
 *  A failed read is an inline line with 重试, never a plausible-looking zero. */
import { useEffect, type ReactNode } from 'react'

import { openDesktopExternalLink } from '../session/governance.js'
import { Button } from '../ui/button.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { useDesktopCopy, useDesktopLocale } from '../ui/i18n.js'
import { refreshStoreCredits, useStoreCredits, type StoreCreditsRead, type StoreUsageItem } from '../extensions/store-activity-client.js'
import { refreshStoreCatalog, storeCatalogSnapshot, useStoreCatalog } from '../extensions/store-catalog-client.js'
import { STORE_BILLING_URL } from '../extensions/store-run-client.js'
import { credits, fillCopy, type StoreRunLang } from '../extensions/store-run-format.js'
import { STORE_WORKFLOW_COPY } from '../extensions/store-workflow-catalog.js'

type StoreCreditsCopy = DesktopCopyCatalog['storeCredits']

function usageName(item: StoreUsageItem, lang: StoreRunLang): string {
  const fromApi = lang === 'en' ? item.nameEn : item.nameZh
  if (fromApi !== '') return fromApi
  return STORE_WORKFLOW_COPY[item.id]?.[lang]?.name ?? item.id
}

function CreditsReadout({ value, copy, lang, onTopUp }: {
  readonly value: StoreCreditsRead
  readonly copy: StoreCreditsCopy
  readonly lang: StoreRunLang
  readonly onTopUp: () => void
}): ReactNode {
  return <>
    <dl className="store-credits-kv">
      <div><dt>{copy.balance}</dt><dd>{credits(value.available, lang)}</dd></div>
      <div><dt>{copy.monthUsed}</dt><dd>{credits(value.monthCharged, lang)}</dd></div>
      <div><dt>{copy.reserved}</dt><dd>{credits(value.reserved, lang)}</dd></div>
    </dl>
    <details className="store-credits-detail">
      <summary>{copy.detail}</summary>
      {value.items.length === 0
        ? <p className="store-credits-note" role="status">{copy.detailEmpty}</p>
        : <ul className="store-credits-items">
          {value.items.map((item) => <li key={item.id || 'unknown'}>
            {fillCopy(copy.detailRow, {
              name: usageName(item, lang),
              month: credits(item.monthCharged, lang),
              total: credits(item.charged, lang),
            })}
          </li>)}
        </ul>}
    </details>
    <div className="store-credits-actions">
      <Button variant="primary" aria-label={copy.topUpLabel} onClick={onTopUp}>{copy.topUp}</Button>
    </div>
    <p className="store-credits-note">{copy.note}</p>
  </>
}

export function StoreCreditsSection({ onOpenExternal }: {
  readonly onOpenExternal?: (url: string) => void
} = {}): ReactNode {
  const copy = useDesktopCopy().storeCredits
  const lang = useDesktopLocale()
  const catalog = useStoreCatalog()
  const creditsState = useStoreCredits()
  useEffect(() => { if (storeCatalogSnapshot().kind === 'loading') void refreshStoreCatalog() }, [])
  const account = catalog.kind === 'read' ? catalog.account : null
  useEffect(() => { if (account !== null) void refreshStoreCredits(account) }, [account])
  const topUp = (): void => {
    const url = STORE_BILLING_URL[lang]
    if (onOpenExternal !== undefined) onOpenExternal(url)
    else void openDesktopExternalLink(url)
  }
  let body: ReactNode
  if (catalog.kind === 'signed-out' || creditsState.kind === 'signed-out') {
    body = <p className="store-credits-note" role="status">{copy.signedOut}</p>
  } else if (catalog.kind === 'unavailable' || creditsState.kind === 'unavailable') {
    const code = creditsState.kind === 'unavailable' ? creditsState.code : catalog.kind === 'unavailable' ? catalog.code : 'store-unavailable'
    body = <>
      <p className="store-inline-error" role="alert" data-reason={code}>{copy.unavailable}</p>
      {account === null ? null : <div className="store-credits-actions">
        <Button variant="secondary" onClick={() => { void refreshStoreCredits(account, true) }}>{copy.retry}</Button>
      </div>}
    </>
  } else if (catalog.kind === 'read' && account === null) {
    body = <p className="store-credits-note" role="status">{copy.noAccount}</p>
  } else if (catalog.kind === 'loading' || creditsState.kind === 'loading' || account === null) {
    body = <p className="store-credits-note" role="status">{copy.loading}</p>
  } else {
    body = <CreditsReadout value={creditsState.value} copy={copy} lang={lang} onTopUp={topUp} />
  }
  return <section className="settings-observed-group settings-observed-card store-credits" aria-label={copy.title}>
    <h3>{copy.title}</h3>
    {body}
  </section>
}
