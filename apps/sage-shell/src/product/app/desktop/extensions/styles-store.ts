/**
 * Sage Store workflow cards, edge drawer and toast (App 设计规范 v1.3 §4.5, §5.2, §8.1–8.6),
 * plus the in-conversation quote / run / delivery cards and the appeal dialog (D5.4).
 * Cards ride the shared `.market-snapshot-card.extension-card` anatomy; only the icon tile,
 * title column, status tag and selected state are added here.
 */
export const SAGE_DESKTOP_STORE_CSS: string = `
.sage-desktop .store-workflow-card[data-selected="true"] { border-color: var(--sage-brand); box-shadow: inset 0 0 0 1px var(--sage-brand); }
.sage-desktop .store-card-head { display: flex; align-items: flex-start; gap: 8px; width: 100%; min-width: 0; }
.sage-desktop .store-icon-tile { flex-shrink: 0; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 10px; background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .store-card-title { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.sage-desktop .store-card-title > strong { font-size: var(--sage-fs-body); line-height: 20px; font-weight: 600; color: var(--sage-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .store-tag { align-self: flex-start; display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 500; line-height: 16px; white-space: nowrap; flex-shrink: 0; }
.sage-desktop .store-tag[data-tone="success"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-success) 12%, var(--sage-raised)); color: var(--sage-success); }
.sage-desktop .store-tag[data-tone="neutral"] { background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .sg-dialog-backdrop.store-drawer-backdrop { display: flex; justify-content: flex-end; align-items: stretch; padding: 0; z-index: 80; background: color-mix(in oklab, var(--sage-ink) 24%, transparent); backdrop-filter: none; -webkit-backdrop-filter: none; }
.sage-desktop .sg-dialog.store-drawer { width: min(400px, 100vw); max-width: 100vw; height: 100dvh; max-height: none; padding: 44px 24px 32px; gap: 12px; overflow-y: auto; overscroll-behavior: contain; border: 0; border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; -webkit-app-region: no-drag; }
.sage-desktop .store-drawer-head { display: flex; align-items: flex-start; gap: 8px; }
.sage-desktop .store-drawer-title { display: flex; flex-direction: column; gap: 4px; flex: 1 1 auto; min-width: 0; }
.sage-desktop .store-drawer-close { flex-shrink: 0; margin: -4px -8px 0 0; }
.sage-desktop .store-drawer-title > h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .store-drawer-lead { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .store-price-box { padding: 12px 14px; border-radius: 10px; background: var(--sage-sidebar); font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-desktop .store-price-box > b { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .store-price-trial { display: flex; justify-content: space-between; gap: 12px; margin-top: 8px; color: var(--sage-muted); }
.sage-desktop .store-price-trial > b { font-weight: 500; color: var(--sage-ink); }
.sage-desktop .store-drawer-actions { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.sage-desktop .store-drawer-note, .sage-desktop .store-drawer-hint { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-faint); }
.sage-desktop .store-inline-error { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-danger); }
.sage-desktop .store-notify { display: flex; align-items: flex-start; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .store-notify small { display: block; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .store-drawer-more { align-self: flex-start; }
.sage-desktop .store-drawer-sections { display: flex; flex-direction: column; gap: 16px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .store-drawer-section { display: flex; flex-direction: column; gap: 6px; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .store-drawer-section > h3 { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .store-drawer-section > p, .sage-desktop .store-drawer-section > ul { margin: 0; }
.sage-desktop .store-drawer-section > ul { padding-left: 18px; }
.sage-desktop .store-drawer-kv { display: flex; flex-direction: column; gap: 4px; margin: 0; }
.sage-desktop .store-drawer-kv > div { display: flex; justify-content: space-between; gap: 12px; }
.sage-desktop .store-drawer-kv dt { flex-shrink: 0; color: var(--sage-faint); }
.sage-desktop .store-drawer-kv dd { margin: 0; text-align: right; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .store-toast { position: fixed; right: 24px; bottom: 24px; z-index: 90; display: flex; align-items: center; gap: 8px; min-height: 44px; max-width: min(420px, calc(100vw - 48px)); padding: 0 8px 0 16px; border-radius: 14px; background: var(--sage-ink); color: var(--sage-surface); box-shadow: var(--sage-shadow); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .store-toast[data-tone="danger"] { background: var(--sage-danger); }
.sage-desktop .store-toast > span { flex: 1 1 auto; min-width: 0; }
.sage-desktop .store-toast .text-button, .sage-desktop .store-toast .icon-button { color: inherit; }
.sage-desktop .store-run-card { max-width: 640px; }
.sage-desktop .store-run-workflow { margin: -4px 0 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-faint); }
.sage-desktop .store-run-lead { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-ink); }
.sage-desktop .store-run-hint { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .store-run-note { margin: 0; padding: 8px 12px; border-radius: 10px; background: var(--sage-raised); background: color-mix(in oklab, var(--sage-warning) 10%, var(--sage-surface)); font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-ink); }
.sage-desktop .store-run-pick { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .store-run-files { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .store-run-file { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; padding: 4px 8px; border-radius: 6px; background: var(--sage-sidebar); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .store-run-file > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .store-run-field { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; border: 0; min-width: 0; }
.sage-desktop .store-run-field > legend { padding: 0; margin-bottom: 6px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .store-run-options { display: flex; flex-wrap: wrap; gap: 6px 12px; }
.sage-desktop .store-run-option { display: inline-flex; align-items: center; gap: 6px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); cursor: pointer; }
.sage-desktop .store-run-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .store-run-quote { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--sage-sidebar); font-size: var(--sage-fs-sm); line-height: 18px; font-variant-numeric: tabular-nums; }
.sage-desktop .store-run-quote > div { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 12px; align-items: baseline; }
.sage-desktop .store-run-quote dt { color: var(--sage-faint); }
.sage-desktop .store-run-quote dd { display: flex; flex-direction: column; gap: 2px; margin: 0; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .store-run-quote dd > small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .store-run-detail { display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .store-run-progress { height: 6px; border-radius: 999px; background: var(--sage-raised); overflow: hidden; }
.sage-desktop .store-run-progress > i { display: block; height: 100%; border-radius: 999px; background: var(--sage-brand); transition: width 0.3s ease; }
.sage-desktop .store-run-section { display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .store-run-section > h4 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .store-run-links { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.sage-desktop .store-run-units { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .store-run-unit { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 8px; border-radius: 6px; background: var(--sage-sidebar); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .store-run-unit-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .sg-dialog.store-appeal-dialog { width: min(520px, calc(100vw - 48px)); gap: 12px; }
.sage-desktop .store-appeal-dialog > h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .store-run-reason { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .store-run-reason small { font-size: var(--sage-fs-sm); font-weight: 400; color: var(--sage-faint); }
.sage-desktop .store-run-textarea { width: 100%; min-height: 88px; padding: 8px 10px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); color: var(--sage-ink); font: inherit; font-size: var(--sage-fs-body-sm); resize: vertical; }
.sage-desktop .store-run-textarea[aria-invalid="true"] { border-color: var(--sage-danger); }
.sage-desktop .store-run-summary { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .store-runs-panel { display: flex; flex-direction: column; gap: 10px; }
.sage-desktop .store-runs-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sage-desktop .store-runs-title { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .store-runs-note { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .store-runs-list { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .store-runs-row { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 8px 12px; border-radius: 10px; background: var(--sage-sidebar); }
.sage-desktop .store-runs-row-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.sage-desktop .store-runs-row-main > strong { font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 600; color: var(--sage-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .store-runs-row-main > small { font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .store-tag[data-tone="warning"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-warning) 14%, var(--sage-raised)); color: var(--sage-warning); }
.sage-desktop .store-credits { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .store-credits-kv { display: flex; flex-direction: column; gap: 4px; margin: 0; }
.sage-desktop .store-credits-kv > div { display: flex; justify-content: space-between; gap: 12px; font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .store-credits-kv dt { color: var(--sage-faint); }
.sage-desktop .store-credits-kv dd { margin: 0; color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.sage-desktop .store-credits-detail > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); color: var(--sage-brand); }
.sage-desktop .store-credits-items { display: flex; flex-direction: column; gap: 4px; margin: 6px 0 0; padding-left: 18px; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .store-credits-actions { display: flex; gap: 8px; }
.sage-desktop .store-credits-note { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-faint); }
`
