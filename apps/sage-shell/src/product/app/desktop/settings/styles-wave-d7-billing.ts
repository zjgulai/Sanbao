/** Wave D7 (ADR-0727): Billing/portal/KPI/modal/DS1 CSS. Semantic tokens only; zero hex/rgb/hsl/gradient/oklch/@layer/var-fallback/opacity<1. */
export const SAGE_WAVE_D7_BILLING_CSS: string = `.sage-desktop {
:is(.sg-portal-billing-layer,.usage-ledger-strip){padding:0;border:0;background:transparent}
.sg-portal-billing-layer{z-index:var(--z-portal);box-shadow:none;width:auto;max-width:calc(100vw - 24px);>:is(#sage-account-menu,#usage-popover-dialog,#sidebar-usage-panel,.ds1-account-popover){position:static;inset:auto;transform:none;z-index:auto}}
:is(#sage-account-menu,#usage-popover-dialog,#sidebar-usage-panel,.ds1-account-popover){border:1px solid var(--sage-s4-border);background:var(--sage-s4);box-shadow:var(--sage-shadow);max-width:calc(100vw - 24px)}
:is(#sage-account-menu,#usage-popover-dialog,#sidebar-usage-panel){max-height:min(520px,75dvh);border-radius:14px}
#sage-account-menu{width:248px;min-width:232px;padding:12px}
:is(#usage-popover-dialog,#sidebar-usage-panel){width:320px;padding:16px}
.ds1-account-popover{width:min(440px,calc(100vw - 24px));max-height:min(420px,70dvh);overflow-y:auto;padding:8px;border-radius:12px}
.sidebar-account-avatar[data-avatar-kind="human"]{border-radius:999px}
:is(.usage-pop-summary,.usage-ledger-strip,.topup-summary-well){display:flex;flex-direction:column}
.usage-pop-summary{gap:6px;padding:4px 0 10px;border-bottom:1px solid var(--sage-divider-hairline)}
:is(.usage-pop-headline,.usage-ledger-meta-row){display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.usage-pop-headline{align-items:baseline}
.usage-ledger-meta-row{gap:12px}
:is(.usage-pop-headline,.usage-ledger-tiles .usage-kpi-value,.usage-kpi-grid .usage-kpi-value,.u3-kpi-grid .u3-kpi-tile) strong{font-weight:600;color:var(--sage-ink);font-variant-numeric:tabular-nums}
.usage-pop-headline strong{font-size:22px;line-height:1.2;letter-spacing:-.02em}
:is(.usage-ledger-tiles .usage-kpi-value,.usage-kpi-grid .usage-kpi-value,.u3-kpi-grid .u3-kpi-tile) strong{font-size:26px;line-height:1.15;letter-spacing:-.025em}
.usage-pop-headline-unit{margin-left:4px;font-size:var(--sage-fs-xs);font-weight:500;color:var(--sage-muted)}
.usage-pop-headline-pct{font-size:var(--sage-fs-sm);font-weight:600;color:var(--sage-muted);font-variant-numeric:tabular-nums}
:is(.usage-pop-track,.usage-bar.is-slim){height:4px;background:var(--sage-raised)}
.usage-pop-track{width:100%;border-radius:999px;overflow:hidden}
:is(.usage-pop-fill,.usage-bar.is-slim>span){background:var(--sage-primary)}
.usage-pop-fill{display:block;height:100%;border-radius:999px}
.usage-ledger-strip{gap:10px;min-width:0}
.usage-ledger-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;min-width:0}
.usage-kpi-grid.is-2{grid-template-columns:repeat(2,minmax(0,1fr))}
:is(.usage-ledger-tiles,.usage-kpi-grid) .usage-kpi-card{padding:18px 20px;border-radius:12px;box-shadow:none}
:is(.usage-limit-field input,.topup-summary-well,.ds1-modal-card :is(.ds1-modal-option,.ds1-compare-cell),.ds1-state-wrap .ds1-skeleton-card){border:0;background:var(--sage-raised)}
.usage-limit-field input{border-radius:8px}
.u3-kpi-grid .u3-kpi-tile{padding:16px 18px;border-radius:12px;strong[data-refund-positive="true"]{color:var(--sage-success)}}
.u3-filter-segmented{display:inline-flex;align-items:center;max-width:100%;flex-wrap:nowrap;overflow-x:auto;.sg-choice-chip{min-height:28px;padding:4px 12px;border:0;border-radius:7px;background:transparent;color:var(--sage-muted);box-shadow:none;font-size:var(--sage-fs-sm);font-weight:500;white-space:nowrap;&.is-selected{color:var(--sage-ink);font-weight:600}}&:not([data-sliding-ready="true"]) .is-selected{background:var(--sage-surface);box-shadow:var(--sage-shadow-card)}}
.u3-ledger-sheet{padding:0;overflow-x:auto;border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);.u3-ledger-table{:is(th,td){border-bottom:1px solid var(--sage-divider-hairline)}th{padding:10px 16px;background:var(--sage-raised)}td{padding:12px 16px}tbody tr:last-child td{border-bottom:0}}}
.u3-ledger-delta-refund{color:var(--sage-success)}
.u3-ledger-foot{justify-content:space-between;padding:12px 16px;border-top:1px solid var(--sage-divider-hairline)}
:is(.settings-modal-backdrop,.ds1-modal-backdrop){z-index:var(--z-modal);background:var(--sage-scrim);backdrop-filter:blur(10px)}
:is(.topup-confirm-modal,.ds1-modal-card:is(.is-first-select,.is-switch-confirm)){width:min(480px,calc(100vw - 32px));max-width:480px;padding:24px;border:1px solid var(--sage-s4-border);border-radius:16px;background:var(--sage-s4)}
:is(.topup-summary-well,.ds1-modal-card :is(.ds1-modal-option,.ds1-compare-cell)){border-radius:10px}
.topup-summary-well{gap:10px;padding:14px 16px}
.ds1-modal-card .ds1-modal-option.is-selected{background:var(--sage-overlay);box-shadow:0 0 0 1.5px var(--sage-primary)}
.ds1-state-wrap{border:0;background:transparent;padding:16px 0;.ds1-skeleton-card{border-radius:12px}}
:is(.ds1-account-trigger,.primary-button).ds1-solid-disabled:disabled{background:var(--sage-disabled);border-color:var(--sage-border);color:var(--sage-disabled-text);opacity:1}
@media(max-width:960px){:is(.usage-ledger-tiles,.usage-kpi-grid.is-2){grid-template-columns:1fr}}
}`
