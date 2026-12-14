/** ADR-0438 D8 / B1: styles for the three lifecycle pages (收件 / 进行中 / 成果) and the sidebar
 *  badge they share. Kept in its own module because `styles.ts` sits against the 800-line cap
 *  (ADR-0429 D68/D69), the same reason `styles-overhaul.ts` exists — adding here rather than there
 *  keeps this batch's rules identifiable as one unit. */
export const SAGE_DESKTOP_LIFECYCLE_CSS: string = `
.sage-desktop .sidebar-badge { margin-left: auto; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 10px; background: var(--sage-bubble); color: var(--sage-brand); font-size: var(--sage-fs-xs); font-weight: 600; text-align: center; line-height: 18px; }
.sage-desktop .partition-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: 28px 0; display: flex; flex-direction: column; gap: 16px; overflow-y: auto; }
.sage-desktop .partition-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .partition-header h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; display: flex; align-items: baseline; gap: 12px; }
.sage-desktop .partition-count { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .partition-filter-count { margin-left: 4px; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .partition-list .partition-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .partition-row-main { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .partition-row-main strong { font-size: var(--sage-fs-body); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .partition-row-main small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .partition-row-note { color: var(--sage-faint); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
/* B1: the active-expert stack — 20px themed portraits overlap by 6px, exactly the frame-15 row. */
.sage-desktop .matter-expert-stack { display: inline-flex; align-items: center; flex-shrink: 0; padding-inline-start: 6px; }
.sage-desktop .matter-expert-stack > .expert-avatar-mini { margin-inline-start: -6px; box-shadow: 0 0 0 1px var(--sage-surface); }
.sage-desktop .matter-expert-stack-more { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; margin-inline-start: -6px; padding: 0 4px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); box-shadow: 0 0 0 1px var(--sage-surface); font-size: var(--sage-fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
/* T-W1-04 A3: every quota, credit and percentage on the usage surfaces is a number a reader
   compares across rows — tabular figures keep the columns from shifting. */
.sage-desktop .usage-kpi-value, .sage-desktop .usage-kpi-sub, .sage-desktop .usage-table, .sage-desktop .usage-section-card .control-item-badge { font-variant-numeric: tabular-nums; }
.sage-desktop .partition-groups { display: grid; gap: 16px; }
.sage-desktop .partition-group-title { display: flex; align-items: baseline; gap: 8px; margin: 0 0 8px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .partition-group-count { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .matter-partition-links { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .matter-row { display: flex; align-items: center; gap: 8px; }
.sage-desktop .shell-topline { display: flex; justify-content: flex-end; padding: 12px 0 0; }
.sage-desktop .usage-card { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .usage-card h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .usage-bar { height: 6px; border-radius: 999px; background: var(--sage-overlay); overflow: hidden; }
.sage-desktop .usage-bar span { display: block; height: 100%; background: var(--sage-brand); }
/* T-W1-04 A2: the scope sentence sits directly under the page header, before any number. */
.sage-desktop .usage-scope-note { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
/* T-W1-04 A4: the two context watermarks. padding-block 4px keeps the pill above the Craft floor;
   a triggered watermark uses a solid tinted surface, never opacity. */
.sage-desktop .usage-watermarks { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; font-size: var(--sage-fs-sm); }
.sage-desktop .usage-watermark { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; color: var(--sage-faint); background: var(--sage-surface); }
.sage-desktop .usage-watermark[data-triggered="true"] { border-color: var(--sage-warning); color: var(--sage-warning); background: var(--sage-raised); }
.sage-desktop .usage-watermark-current { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--sage-muted); }
.sage-desktop .usage-watermark-current[data-triggered="true"] { color: var(--sage-warning); }
.sage-desktop .team-row { flex-wrap: wrap; }
.sage-desktop .team-members { flex-basis: 100%; margin: 8px 0 0; }
.sage-desktop .team-members .matter-row { gap: 12px; }
.sage-desktop .team-create-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sage-desktop .team-create-head h2 { margin: 0; }
.sage-desktop .team-create-form { display: grid; gap: 12px; margin-top: 12px; }
.sage-desktop .team-create-field { display: grid; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .team-create-field input { min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .team-member-picker { display: grid; gap: 4px; max-height: 220px; overflow-y: auto; margin: 0; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.sage-desktop .team-member-picker legend { padding: 0 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .team-member-option { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); padding: 4px 0; }
.sage-desktop .team-create-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-desktop .wizard-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-desktop .partition-row[data-step-state="current"] { border-color: var(--sage-brand-border); }
/* Figma S047/S051/S052: 收件 › 消息渠道 — channel cards, add form, wake-policy line. */
.sage-desktop .inbox-channels { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .inbox-channels-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.sage-desktop .inbox-channels-header h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .inbox-channels-header .page-note { margin: 4px 0 0; }
.sage-desktop .inbox-channel-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.sage-desktop .inbox-channel-card { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.sage-desktop .inbox-channel-main { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .inbox-channel-main strong { font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .inbox-channel-main small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .inbox-channel-actions { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
.sage-desktop .inbox-remote-arming { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; flex-basis: 100%; }
.sage-desktop .inbox-remote-arming small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .inbox-remote-arming input { min-height: 32px; padding: 6px 10px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .inbox-channel-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; padding: 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: 10px; }
.sage-desktop .inbox-field { display: grid; gap: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .inbox-field input { min-height: 34px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .inbox-field select { min-height: 34px; padding: 8px 32px 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .inbox-channel-form-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; }
.sage-desktop .inbox-channel-form .page-note { grid-column: 1 / -1; margin: 0; }
/* W9-A2: the shared platform credential card — instance-level, above the channel list. */
.sage-desktop .inbox-platform-credential { display: grid; gap: 8px; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.sage-desktop .inbox-platform-credential-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-desktop .inbox-platform-credential-head strong { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .inbox-platform-credential .workspace-note { grid-column: 1 / -1; margin: 0; }
/* Figma S047–S053: 收件 › 消息列表 — ledger cards, triage actions, annotate form. */
.sage-desktop .inbox-message-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.sage-desktop .inbox-message-card { display: grid; gap: 8px; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.sage-desktop .inbox-message-card[data-unread="true"] { border-color: var(--sage-brand-border); }
.sage-desktop .inbox-message-main { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .inbox-message-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .inbox-message-head strong { font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .inbox-message-head time { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .inbox-message-unread { color: var(--sage-brand); font-size: var(--sage-fs-xs); line-height: 1; }
.sage-desktop .inbox-message-text { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .inbox-message-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-desktop .inbox-link-select { min-height: 30px; max-width: 220px; padding: 4px 32px 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.sage-desktop .inbox-message-remove-confirm { display: inline-flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .inbox-message-annotate { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; padding: 12px 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: 6px; }
/* Figma S064/S066: 用量与账单 › 本地用量估算 — records table, price book, period picker. */
.sage-desktop .billing-estimate { gap: 12px; }
.sage-desktop .billing-estimate-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .billing-estimate-header h2 { margin: 0; }
.sage-desktop .billing-estimate-header .page-note { margin: 4px 0 0; }
.sage-desktop .billing-estimate-actions { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.sage-desktop .billing-period-field { min-width: 140px; }
.sage-desktop .billing-records-table { width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); }
.sage-desktop .billing-records-table th { text-align: left; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-faint); padding: 8px 8px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .billing-records-table td { padding: 8px; border-bottom: 1px solid var(--sage-border-tertiary); color: var(--sage-ink); vertical-align: top; }
.sage-desktop .billing-record-details summary { cursor: pointer; color: var(--sage-brand); font-size: var(--sage-fs-sm); }
.sage-desktop .billing-record-details table { margin-top: 8px; width: 100%; border-collapse: collapse; font-size: var(--sage-fs-sm); }
.sage-desktop .billing-record-details th { text-align: left; font-weight: 500; color: var(--sage-faint); padding: 4px 8px; }
.sage-desktop .billing-record-details td { padding: 4px 8px; color: var(--sage-muted); }
.sage-desktop .billing-price-book { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .billing-price-book h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; }
.sage-desktop .billing-price-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
.sage-desktop .billing-price-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-desktop .billing-price-actions .page-note { margin: 0; }
.sage-desktop .delivery-card { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .delivery-card h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; }
.sage-desktop .style-matrix { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.sage-desktop .style-matrix h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; }
.sage-desktop .style-matrix-list { margin: 0; padding-left: 20px; font-size: var(--sage-fs-sm); color: var(--sage-muted); display: grid; gap: 4px; }
/* ADR-0438 D9 / frames 99-104: the prototype pins two breakpoints, and they are not the values this
   sheet already had (1279/950/700). 1100 collapses the right rail into a drawer; 860 collapses the
   sidebar into an icon rail. Both are additive: the older widths keep their own rules. */
@media (max-width: 1100px) {
  .sage-desktop .session-layout.preview-open { padding-right: 0; }
  .sage-desktop .partition-page, .sage-desktop .welcome-content.partition-page { width: calc(100% - 32px); }
  /* Frame 99-101: the rail leaves the layout and becomes a floating drawer over the surface. */
  .sage-desktop .artifact-rail { position: fixed; top: 9px; right: 8px; bottom: 8px; z-index: 30; width: min(320px, calc(100vw - 16px)); border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-canvas); box-shadow: var(--sage-shadow); }
}

/* Frame 13: the rail tab bar selects one section; the author display rule would otherwise win
   over the UA [hidden] rule and keep every section painted. */
.sage-desktop .rail-section[hidden] { display: none; }

/* Frames 47-49: Inbox view switch plus sub-filters; 看板 renders the same rows as a card grid. */
.sage-desktop .partition-board { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
.sage-desktop .partition-board .partition-row { flex-direction: column; align-items: stretch; }

/* Frame 20: 全部任务 sits in the 工作区 group header next to 新建工作区. */
.sage-desktop .sidebar-label-actions { display: inline-flex; align-items: center; gap: 4px; }
.sage-desktop .sidebar-label-link { padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .sidebar-label-link:hover { color: var(--sage-ink); background: var(--sage-bubble); }

/* Frame 03: the home view is a reading column, not a full-bleed dashboard. The 760px cap is
   scoped to the home root (.sg-home) so 搜索 and the partition pages that share
   .welcome-content keep their own widths. */
#sage-trial-banner { display: none; height: 0; padding: 0; border: 0; overflow: hidden; }
body:has(#sage-trial-banner) .sage-desktop.product-window { padding-top: 0; }
.sage-desktop .home-page > .desktop-read[data-desktop-read="read"] { position: absolute; width: 1px; height: 1px; padding: 0; margin: -4px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; pointer-events: none; }
.sage-desktop .home-page:has(.welcome-content.sg-home) { height: 100dvh; max-height: 100dvh; overflow: hidden auto; justify-content: safe center; gap: 16px; padding: 56px 0 24px; box-sizing: border-box; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .shell-topline { position: absolute; top: 0; left: 0; right: 0; z-index: 5; padding: 16px 16px 0; }
.sage-desktop .welcome-content.sg-home .tree-stamp { width: 32px; }
.sage-desktop .home-page .home-composer { max-width: 760px; margin: 0 auto; }
.sage-desktop .first-connect-guide { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin: 0 0 8px; padding: 12px 16px; border: 1px solid var(--sage-warning); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .first-connect-guide > div { flex: 1 1 240px; min-width: 0; display: grid; gap: 4px; }
.sage-desktop .first-connect-guide strong { font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-ink); }
.sage-desktop .first-connect-guide p { font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer-toolbar { margin-top: 4px; min-height: 37px; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer-local-note { margin-top: 4px; padding-top: 4px; font-size: var(--sage-fs-xs); line-height: 1.3; }
.sage-desktop .sg-kickoff-card { margin: 0; padding: 20px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); display: grid; gap: 12px; }
.sage-desktop .sg-kickoff-card h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .sg-kickoff-goal { margin: 0; padding: 12px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-ink); white-space: pre-wrap; }
.sage-desktop .sg-kickoff-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.sage-desktop .sg-kickoff-plan { display: grid; gap: 8px; max-height: 260px; overflow-y: auto; }
.sage-desktop .sg-kickoff-plan-row { display: grid; grid-template-columns: 64px 1fr; gap: 8px; font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .sg-kickoff-plan-label { color: var(--sage-muted); }
.sage-desktop .sg-kickoff-plan-value { color: var(--sage-ink); white-space: pre-wrap; }
.sage-desktop .sg-credential-guide { margin: 0; padding: 20px 20px; border-radius: 14px; background: var(--sage-raised); display: grid; gap: 8px; }
.sage-desktop .sg-credential-guide h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .sg-credential-guide-actions { display: flex; justify-content: flex-start; gap: 4px; margin: 4px 0 0 -12px; }
.sage-desktop .welcome-suggestions { margin-top: 4px; }
.sage-desktop .welcome-suggestions-title { margin: 0 0 8px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-faint); }
.sage-desktop .suggestion-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sage-desktop .suggestion-card { display: flex; align-items: center; gap: 12px; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); color: var(--sage-ink); text-align: left; transition: border-color var(--sage-motion), background var(--sage-motion), transform var(--sage-motion); }
.sage-desktop .suggestion-card:hover:not(:disabled) { border-color: var(--sage-border); background: var(--sage-raised); }
.sage-desktop .suggestion-card:active:not(:disabled) { transform: scale(0.96); background: var(--sage-overlay); }
.sage-desktop .suggestion-card:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .suggestion-icon { display: grid; place-items: center; width: 20px; height: 20px; flex-shrink: 0; color: var(--sage-faint); }
.sage-desktop .suggestion-copy { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .suggestion-copy strong { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }

/* Sidebar: Figma final (S003/S027) — 256px rail, 34px nav rows r6, 36px 新任务 card r10. */
.sage-desktop .product-sidebar .sidebar-top { height: 42px; padding: 16px 12px 0; }
.sage-desktop .product-sidebar .sidebar-content { padding: 0 12px; overflow: hidden; }
.sage-desktop .product-sidebar .sidebar-primary { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 12px; }
.sage-desktop .product-sidebar .sg-brand-row { padding: 20px 8px 16px; position: sticky; top: 0; z-index: 2; background: var(--sage-sidebar); }
.sage-desktop .product-sidebar .sidebar-row { min-height: 34px; padding: 0 12px; gap: 12px; font-size: var(--sage-fs-body); font-weight: 400; color: var(--sage-muted); margin-bottom: 4px; border-radius: 6px; }
.sage-desktop .product-sidebar .sidebar-row.new-task { background: var(--sage-surface); border: 1px solid var(--sage-border); min-height: 36px; border-radius: 10px; font-weight: 500; color: var(--sage-ink); margin-bottom: 12px; }
.sage-desktop .product-sidebar .workspace-row { min-height: 30px; padding: 0 12px; gap: 8px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .product-sidebar .sidebar-divider { margin: 8px 4px; }
.sage-desktop .product-sidebar .sidebar-label { margin: 12px 4px 4px 12px; font-weight: 500; letter-spacing: 0.02em; color: var(--sage-muted); }
.sage-desktop .product-sidebar .sidebar-bottom { margin-top: 0; flex-shrink: 0; padding: 12px 0; position: static; background: var(--sage-sidebar); border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .product-sidebar .account-row { min-height: 44px; padding: 0 8px; }
/* T-W1-04 A1: while a settings subpage is open, this row is the rail's only highlight — the
   256px sidebar never lights a 工作 item for a page that lives under 账号与设置. */
.sage-desktop .product-sidebar .account-row.active { background: var(--sage-overlay); color: var(--sage-ink); }
.sage-desktop .product-sidebar .account-row[aria-current="page"] strong { color: var(--sage-ink); }
.sage-desktop .sidebar-kbd { margin-left: auto; padding: 0; border: 0; background: none; color: var(--sage-faint); font-family: inherit; font-size: var(--sage-fs-xs); font-weight: 400; letter-spacing: 0.02em; line-height: 16px; }
/* 新任务 is a primary action card, not a permanently highlighted row: it keeps the surface card
   in every state. Hover stays explicit because the shared .sidebar-row:hover is lighter. */
.sage-desktop .sidebar-row.new-task:hover { background: var(--sage-bubble); }

/* Frame 13: two equal tabs. The artifacts count rides a pseudo-element so the tab's text
   stays exactly 产出 for the pinned rail contract. */
.sage-desktop .artifact-rail-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; width: 100%; }
.sage-desktop .artifact-rail-tabs [role="tab"] { display: flex; align-items: center; justify-content: center; max-width: 160px; min-height: 28px; padding: 4px 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .artifact-rail-tabs [role="tab"][data-count]::after { content: attr(data-count); margin-left: 8px; padding: 0 8px; border-radius: 999px; background: var(--sage-overlay); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .rail-empty { padding: 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: 10px; text-align: center; }

/* Settings nav: sticky + independently scrollable so clicking a lower nav item never scrolls
   the right-hand pane out of the viewport. */
.sage-desktop .settings-nav { position: sticky; top: 16px; max-height: calc(100dvh - 48px); overflow-y: auto; }
@media (max-width: 700px) { .sage-desktop .settings-nav { position: static; max-height: none; } }

@media (max-width: 860px) {
  .sage-desktop .product-sidebar { width: 52px; }
  .sage-desktop .product-sidebar .sidebar-content { padding: 0 4px 12px; }
  .sage-desktop .product-sidebar .sidebar-row { justify-content: center; font-size: 0; gap: 0; padding: 0; }
  .sage-desktop .product-sidebar .sidebar-row svg { margin: 0 auto; }
  .sage-desktop .product-sidebar .sidebar-badge,
  .sage-desktop .product-sidebar .sg-brand-row,
  .sage-desktop .product-sidebar .sidebar-kbd,
  .sage-desktop .product-sidebar .sidebar-label,
  .sage-desktop .product-sidebar .sidebar-tree-matter,
  .sage-desktop .product-sidebar .sidebar-tree-group,
  .sage-desktop .product-sidebar .sidebar-tree-section,
  .sage-desktop .product-sidebar .account-row > span:not(.avatar),
  .sage-desktop .product-sidebar .account-row > svg { display: none; }
  .sage-desktop .product-sidebar .account-row { justify-content: center; padding: 0 4px; }
  .sage-desktop .product-sidebar.mobile-expanded { width: 256px; box-shadow: var(--sage-shadow); }
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-row { justify-content: flex-start; font-size: var(--sage-fs-body); gap: 12px; padding: 0 12px; }
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-row svg { margin: 0; }
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-badge { display: inline; }
  .sage-desktop .product-sidebar.mobile-expanded .sg-brand-row { display: flex; }
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-kbd { display: inline-block; }
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-label,
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-tree-matter,
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-tree-section { display: flex; }
  .sage-desktop .product-sidebar.mobile-expanded .sidebar-tree-group { display: block; }
  .sage-desktop .product-sidebar.mobile-expanded .account-row { justify-content: flex-start; padding: 0 8px; }
  .sage-desktop .product-sidebar.mobile-expanded .account-row > span:not(.avatar),
  .sage-desktop .product-sidebar.mobile-expanded .account-row > svg { display: block; }
}
@media (max-width: 700px) {
  .sage-desktop .suggestion-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 520px) {
  .sage-desktop .product-sidebar .sidebar-content { overflow: visible; }
  .sage-desktop .product-sidebar .sidebar-primary { overflow: visible; padding-bottom: 0; }
}

/* R4: 全部任务 is the table view over the same matterList projection. The page shell, header,
   filters and empty card reuse the partition-page vocabulary; only the table and its count chips
   are new, so the flat list and the three partition views cannot drift apart visually. */
.sage-desktop .all-tasks-filters [role="tab"] { display: inline-flex; align-items: center; gap: 8px; }
.sage-desktop .all-tasks-filter-count { min-width: 18px; padding: 0 8px; border-radius: 999px; background: var(--sage-overlay); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; text-align: center; }
.sage-desktop .all-tasks-table { width: 100%; border: 1px solid var(--sage-border); border-radius: 10px; border-collapse: separate; border-spacing: 0; overflow: hidden; background: var(--sage-surface); }
.sage-desktop .all-tasks-table th, .sage-desktop .all-tasks-table td { padding: 12px 16px; text-align: start; font-size: var(--sage-fs-body-sm); border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .all-tasks-table th { background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 600; }
.sage-desktop .all-tasks-table tbody tr:last-child td { border-bottom: 0; }
.sage-desktop .all-tasks-table tr[data-openable="true"] { cursor: pointer; }
.sage-desktop .all-tasks-table tr[data-openable="true"]:hover { background: var(--sage-bubble); }
.sage-desktop .all-tasks-table tr[data-openable="true"]:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--sage-focus); }
.sage-desktop .all-tasks-cell-task { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .all-tasks-cell-task strong { font-weight: 600; overflow-wrap: anywhere; }
.sage-desktop .all-tasks-cell-note, .sage-desktop .all-tasks-workspace-unlinked { color: var(--sage-faint); font-size: var(--sage-fs-sm); }
.sage-desktop .all-tasks-cell-check { width: 28px; }
.sage-desktop .all-tasks-cell-check input { accent-color: var(--sage-accent); }
.sage-desktop .all-tasks-batchbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .all-tasks-batch-count { font-weight: 600; color: var(--sage-ink); }
.sage-desktop .all-tasks-batch-confirm { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .all-tasks-batch-confirm p { margin: 0; }
.sage-desktop .all-tasks-batch-receipt { margin: 8px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }

/* R5 / frame 08: each candidate row carries two verdict actions; the return form spans the row. */
.sage-desktop .delivery-candidate { flex-wrap: wrap; }
.sage-desktop .delivery-candidate-name { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .delivery-card-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.sage-desktop .delivery-card-actions .text-button { min-height: 28px; padding: 4px 8px; font-size: var(--sage-fs-sm); }
.sage-desktop .delivery-card-reason { flex-basis: 100%; display: grid; gap: 4px; margin-top: 4px; }
.sage-desktop .delivery-card-reason textarea { width: 100%; min-height: 48px; padding: 8px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font: inherit; font-size: var(--sage-fs-sm); resize: vertical; box-sizing: border-box; }
.sage-desktop .delivery-card-reason .text-button { justify-self: start; min-height: 28px; padding: 4px 12px; font-size: var(--sage-fs-sm); }

/* K2: the knowledge entry toggle is the expand control; its own action area stays outside it. */
.sage-desktop .knowledge-entries { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .knowledge-entry { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .knowledge-entry-toggle { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.sage-desktop .knowledge-entry-toggle:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .knowledge-entry-title { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .knowledge-entry-summary { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .knowledge-entry-full { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.6; color: var(--sage-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .knowledge-entry-search { align-self: flex-start; min-width: 220px; max-width: 360px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .knowledge-detail-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.sage-desktop .knowledge-wiki { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .knowledge-wiki-title { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .knowledge-wiki-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.sage-desktop .knowledge-wiki-row { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .knowledge-wiki-name { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }

/* R11: the automation run ledger. Rows reuse .matter-row and .usage-card; only the badge that
   carries the timer fact and the outcome word need their own rule. */
.sage-desktop .automation-runs-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .automation-runs-head h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .automation-runs-head .control-item-badge[data-scheduler-state="stopped"] { color: var(--sage-warning); }
.sage-desktop .automation-definition-row { flex-wrap: wrap; align-items: flex-start; }
.sage-desktop .automation-definition-main { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .automation-definition-main small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .automation-definition-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .automation-definition-reason { flex-basis: 100%; margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.sage-desktop .automation-run-row { flex-wrap: wrap; align-items: baseline; }
.sage-desktop .automation-run-row time { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .automation-run-definition { font-size: var(--sage-fs-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .automation-run-outcome { font-size: var(--sage-fs-body-sm); font-weight: 600; }
.sage-desktop .automation-run-outcome[data-outcome="succeeded"] { color: var(--sage-success); }
.sage-desktop .automation-run-outcome[data-outcome="failed"] { color: var(--sage-danger); }
.sage-desktop .automation-run-outcome[data-outcome="skipped"] { color: var(--sage-warning); }
.sage-desktop .automation-run-reason { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .automation-run-summary { margin: 4px 0 8px; }
.sage-desktop .automation-run-filters { margin-bottom: 8px; flex-wrap: wrap; }
.sage-desktop .automation-run-filters .workspace-create-field { margin: 0; }
.sage-desktop .automation-run-list { padding-left: 0; }
.sage-desktop .automation-run-day { list-style: none; }
.sage-desktop .automation-run-day > h3 { margin: 12px 0 4px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .automation-run-day-list { list-style: none; padding-left: 0; margin: 0; display: grid; gap: 4px; }
.sage-desktop .automation-run-duration { font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* R10: 未读行只用一条左边框色区分；行内结构与其余分区页共用 partition-row 词汇。 */
.sage-desktop .partition-row[data-notification-read="false"] { border-left-width: 3px; border-left-color: var(--sage-brand); }

/* R12: 诊断包导出是一个按钮加一份结果清单，清单行复用 partition-row；只有容器是新规则。 */
.sage-desktop .diagnostics-export { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.sage-desktop .diagnostics-export h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .diagnostics-export .sg-row-actions > .text-button { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .diagnostics-export .sg-row-actions > .text-button:hover:not(:disabled) { background: var(--sage-raised); border-color: var(--sage-border-tertiary); }

/* ADR-0444: the parameter field (Blender's number-field semantics). Kept here rather than in
   styles.ts, which is against the 800-line cap. cursor: none during a drag is what makes the
   scrub feel unbounded — the value keeps moving while the pointer stops at the screen edge. */
.sage-desktop .parameter-field { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); cursor: ew-resize; user-select: none; touch-action: none; }
.sage-desktop .parameter-field:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .parameter-field[aria-disabled="true"] { cursor: not-allowed; background: var(--sage-raised); border-color: var(--sage-border-tertiary); color: var(--sage-faint); }
.sage-desktop .parameter-field[data-dragging="true"] { cursor: none; border-color: var(--sage-brand); }
.sage-desktop .parameter-field-label { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .parameter-field-value { font-size: var(--sage-fs-body); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--sage-ink); }
.sage-desktop .parameter-field-value[data-empty="true"] { color: var(--sage-faint); font-weight: 500; }
.sage-desktop .parameter-field-input { font: inherit; font-size: var(--sage-fs-body); font-variant-numeric: tabular-nums; padding: 4px 4px; border: 1px solid var(--sage-brand); border-radius: 6px; background: var(--sage-canvas); color: var(--sage-ink); }
.sage-desktop .parameter-field-error { font-size: var(--sage-fs-xs); color: var(--sage-danger); }
.sage-desktop .parameter-field-note { font-size: var(--sage-fs-xs); color: var(--sage-faint); }

/* ADR-0445: the search page's navigation channel. It sits above the data results when the query
   can name a page, so ⌘K + typing reaches a destination without waiting for a main-process read. */
.sage-desktop .search-pages { display: flex; flex-direction: column; gap: 4px; margin: 8px 0; }
.sage-desktop .search-pages ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .search-page-hit { display: flex; align-items: baseline; gap: 8px; padding: 8px 12px; border-radius: 6px; cursor: pointer; }
.sage-desktop .search-page-hit:hover { background: var(--sage-raised); }
.sage-desktop .search-page-hit[aria-selected="true"] { background: var(--sage-bubble); box-shadow: 0 0 0 1px var(--sage-brand-border); }
.sage-desktop .companion-browser-slot { width: 100%; min-height: 280px; height: 320px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); display: flex; align-items: center; justify-content: center; overflow: hidden; }
.sage-desktop .companion-browser-slot-placeholder { padding: 16px; text-align: center; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .search-pages-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }

/* ADR-0447: the usage alert. It sits inside the threshold card and must read as a statement about
   the reading, not as a decoration on the field, so it gets a left rule and no shadow. */
.sage-desktop .usage-alert { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 0; padding: 8px 12px; border-left: 3px solid var(--sage-danger); border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .usage-alert-line { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-ink); }

/* S001 登录 and S002 首次引导 styles live in styles-shell.ts (first-run frame, 2026-11-15). */

/* Partition, Notification Center, Inbox Wake Funnel, and All-Tasks structural classes (ADR-0632). */
.sage-desktop .partition-group { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sage-desktop .partition-filters, .sage-desktop .partition-views, .sage-desktop .all-tasks-mode-tabs { display: inline-flex; align-items: center; gap: 4px; }
.sage-desktop .partition-row-icon { display: grid; place-items: center; width: 32px; height: 32px; flex-shrink: 0; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .partition-row[data-notification-read="false"] .partition-row-icon { color: var(--sage-brand); background: color-mix(in oklab, var(--sage-brand) 12%, var(--sage-raised)); }
.sage-desktop .partition-row-actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; justify-content: flex-end; }
.sage-desktop .notifications-page .partition-list .partition-row { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto; align-items: center; gap: 12px 16px; padding: 12px 16px; }
.sage-desktop .notifications-page .partition-row-main { min-width: 0; gap: 4px; align-content: center; }
.sage-desktop .notifications-page .partition-row-main strong { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; line-height: 20px; }
.sage-desktop .notifications-page .partition-row[data-notification-read="false"] .partition-row-main strong::before { content: ""; width: 6px; height: 6px; border-radius: 999px; background: var(--sage-brand); flex-shrink: 0; }
.sage-desktop .notifications-page .partition-row-main small, .sage-desktop .notifications-page .partition-row-main time { line-height: 18px; }
.sage-desktop .notifications-page .partition-row-actions { flex-wrap: wrap; align-self: center; }
.sage-desktop .notifications-page .partition-row-actions > .text-button { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .notifications-page .partition-row-actions > .text-button:hover:not(:disabled) { background: var(--sage-raised); border-color: var(--sage-border-tertiary); }
.sage-desktop .all-tasks-page { gap: 16px; }
.sage-desktop .all-tasks-groups { gap: 20px; }
.sage-desktop .deliverables-library, .sage-desktop .schedule-panel { gap: 12px; }
/* T-W1-03 A2: the batch-select checkbox sits inline with the file name; its hit area keeps the
   >=4px vertical rhythm and the label stays one line so the 12px metadata strip below is unmoved. */
.sage-desktop .deliverable-select { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.sage-desktop .deliverable-select input[type="checkbox"] { flex: 0 0 auto; margin: 0; }
.sage-desktop .schedule-entry-row { justify-content: space-between; gap: 12px; }
.sage-desktop .inbox-messages { gap: 12px; }
.sage-desktop .inbox-delivery-select { min-height: 32px; padding: 4px 32px 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.sage-desktop .inbox-triage-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .inbox-wake-funnel { gap: 12px; }
.sage-desktop .inbox-funnel-steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
.sage-desktop .matter-admin-drawer { margin-top: 12px; }
.sage-desktop .artifact-versions-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 4px 0; font-variant-numeric: tabular-nums; }
.sage-desktop .artifact-versions-diff-button { font-size: var(--sage-fs-sm); color: var(--sage-brand); padding: 4px 8px; border-radius: 6px; }
.sage-desktop .artifact-versions-diff-button:hover { background: var(--sage-raised); }

.sage-desktop .kb-engine-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 8px 0 4px; }
.sage-desktop .kb-engine-pill { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); }
.sage-desktop .kb-engine-pill-num { font-variant-numeric: tabular-nums; color: var(--sage-ink); }
.sage-desktop .kb-layer-strip { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 4px 0 12px; }
.sage-desktop .kb-layer-pill { min-height: 28px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; }
.sage-desktop .kb-layer-pill:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .kb-layer-pill[aria-pressed="true"] { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .kb-layer-hint { font-size: var(--sage-fs-xs); font-weight: 400; color: var(--sage-faint); margin-left: 8px; }
.sage-desktop .kb-modal-section-kicker { margin: 8px 0 4px; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .kb-validation-states { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin: 4px 0 8px; }
.sage-desktop .kb-validation-pill { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.sage-desktop .kb-validation-pill[data-active="true"] { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .kb-auth-view { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .kb-auth-notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .kb-auth-notice-text { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); flex: 1; min-width: 220px; }
.sage-desktop .kb-auth-table-wrap { width: 100%; overflow-x: auto; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .kb-auth-table { width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); text-align: left; }
.sage-desktop .kb-auth-table th, .sage-desktop .kb-auth-table td { padding: 12px; border-bottom: 1px solid var(--sage-divider-hairline); vertical-align: top; }
.sage-desktop .kb-auth-table th { font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-muted); background: var(--sage-raised); }
.sage-desktop .kb-auth-table tbody tr:last-child td { border-bottom: 0; }
.sage-desktop .kb-auth-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-desktop .kb-auth-chips { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.sage-desktop .kb-auth-chip { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-xs); }
.sage-desktop .kb-auth-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .kb-auth-governance-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
.sage-desktop .kb-auth-card { display: flex; flex-direction: column; gap: 8px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .kb-auth-card h3 { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .kb-auth-rules-list, .sage-desktop .kb-auth-attention-list { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .kb-auth-attention-list li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .deliverable-auto-modal { width: min(640px, calc(100vw - 32px)); max-height: 90dvh; overflow-y: auto; }
.sage-desktop .deliverable-auto-freq-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.sage-desktop .deliverable-auto-freq-card { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); text-align: left; }
.sage-desktop .deliverable-auto-freq-card:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .deliverable-auto-freq-card[aria-pressed="true"] { border-color: var(--sage-brand-border); background: var(--sage-raised); box-shadow: 0 0 0 1px var(--sage-brand-border); }
.sage-desktop .deliverable-auto-freq-card > div { display: flex; align-items: center; gap: 8px; }
.sage-desktop .deliverable-auto-freq-card small { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .deliverable-auto-hint { margin: 0; padding: 8px 12px; border-left: 3px solid var(--sage-warning); border-radius: 6px; background: color-mix(in oklab, var(--sage-warning) 10%, var(--sage-surface)); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .deliverable-auto-steps { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); }
.sage-desktop .deliverable-auto-steps ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; color: var(--sage-muted); }
.sage-desktop .deliverable-auto-advanced { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
@media (max-width: 640px) { .sage-desktop .deliverable-auto-freq-grid { grid-template-columns: minmax(0, 1fr); } }
`
