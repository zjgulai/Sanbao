// Wave M2 (ADR-0693) + Wave D1 Atelier 3.0 (ADR-0721): shell geometry, sidebar/settings 3.0,
// 6-domain mineral seals, 4-tier controls, and S3 input wells. Keep comments outside the string.
export const SAGE_V2_SHELL_CSS: string = `
.sage-desktop.product-window { overflow: hidden; }
.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0) .icon-button { width: 32px; height: 32px; min-height: 32px; border-radius: 6px; flex-shrink: 0; -webkit-app-region: no-drag; }
.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0) .sidebar-badge { background: var(--sage-unread); color: var(--sage-unread-text); }
.sage-desktop[data-macos-traffic-lights="true"]:has(.product-sidebar:not(.mobile-expanded)) .session-header { padding-left: 36px; }
.sage-desktop .inbox-split-layout .sg-task-row-trailing { width: 100%; justify-content: space-between; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .settings-shell > .settings-pane .welcome-content.partition-page.usage-page, .sage-desktop[data-content-width] .settings-pane .welcome-content.partition-page.usage-page { width: 100%; max-width: 840px; margin: 0; padding: 0; padding-bottom: 0 !important; }
.sage-desktop {
.product-sidebar { width: 256px; height: 100%; overflow: hidden; border-right: 1px solid var(--sage-divider-hairline); }
.sidebar-content { padding: 4px 10px 0; }
.product-sidebar .sidebar-bottom { margin-top: 0; flex-shrink: 0; padding: 0; border-top: 1px solid var(--sage-divider-hairline); }
.account-row { height: 44px; min-height: 44px; padding: 0 10px; border-radius: 0; gap: 10px; }
.account-row small { margin-top: 2px; line-height: 1.2; }
.window-dots { flex-shrink: 0; }
.product-sidebar.collapsed .sg-brand-row { display: none; }
.sidebar-row.active { background: var(--sage-surface); color: var(--sage-ink); border-radius: 8px; box-shadow: var(--sage-shadow-card); font-weight: 500; }
.product-sidebar .sidebar-badge { margin-left: auto; background: transparent; border: 0; padding: 0; min-width: 0; height: auto; color: var(--sage-faint); font-size: var(--sage-fs-sm); font-weight: 500; font-variant-numeric: tabular-nums; }
.sidebar-group-label, .sidebar-label { font-size: 11.5px; letter-spacing: 0.04em; }
.product-surface { display: flex; flex-direction: column; overflow: hidden; }
.home-page { flex: 1 1 auto; min-height: 0; height: 100%; overflow-y: auto; position: relative; }
.home-page:has(.welcome-content.sg-home) { height: 100dvh; max-height: 100dvh; overflow-y: auto; justify-content: safe center; gap: 8px; padding: 48px 0 24px; box-sizing: border-box; }
.home-page:has(.welcome-content.sg-home) .welcome-content.sg-home > .welcome-suggestions { margin-top: 4px; }
.home-page:has(.welcome-content.sg-home) .welcome-heading { margin-bottom: 4px; }
.home-page:has(.settings-shell) { overflow: hidden; }
.home-updater-float { position: absolute; top: 12px; right: 16px; z-index: 10; display: inline-flex; align-items: center; -webkit-app-region: no-drag; }
.sg-page-header-zone0 { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; -webkit-app-region: no-drag; }
:is(.sg-page-header-zone0, .session-header-zone0, .home-updater-float) .shell-status { height: 28px; min-height: 28px; padding: 0 10px; border-radius: 999px; font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; flex-shrink: 0; -webkit-app-region: no-drag; }
:is(.sg-page-header-zone0, .session-header-zone0, .home-updater-float) .shell-status-dot { width: 6px; height: 6px; border-radius: 999px; flex: none; }
.updater-popover-wrap { position: relative; display: inline-flex; align-items: center; -webkit-app-region: no-drag; }
.updater-popover { position: absolute; top: calc(100% + 6px); right: 0; z-index: 50; width: 288px; padding: 14px; border: 1px solid var(--sage-s4-border); border-radius: 12px; background: var(--sage-s4); color: var(--sage-ink); box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 10px; }
.updater-popover p { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.45; color: var(--sage-muted); }
.updater-popover-actions { display: flex; justify-content: flex-end; gap: 8px; }
.session-page { flex: 1 1 auto; min-height: 0; height: 100%; overflow: hidden; }
.session-header { height: 42px; min-height: 42px; max-height: 42px; flex-wrap: nowrap; padding: 0 12px 0 16px; gap: 10px; border-bottom: 1px solid var(--sage-divider-hairline); background: var(--sage-canvas); }
.session-header strong { font-size: var(--sage-fs-body); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.session-header-zone0 { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; -webkit-app-region: no-drag; }
.session-context-warning { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 16px; border-bottom: 1px solid var(--sage-border); background: var(--sage-warning-soft); color: var(--sage-warning); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; flex-shrink: 0; }
.conversation-tail, .message-scroll { width: min(100%, 760px); }
.home-composer--session { width: min(760px, calc(100% - 48px)); }
.artifact-rail { width: 300px; flex: 0 0 300px; }
.settings-nav-slot { width: 210px; flex: 0 0 210px; height: 100%; min-height: 0; border-right: 1px solid var(--sage-divider-hairline); background: var(--sage-sidebar); overflow-y: auto; }
.settings-nav-panel { display: block; height: 100%; }
.settings-nav { width: 100%; padding: 12px 10px; border: 0; border-radius: 0; background: transparent; gap: 2px; }
.settings-nav ul { gap: 2px; margin: 0; }
.settings-nav ul button { position: relative; min-height: 32px; padding: 6px 12px; border-radius: 8px; font-size: var(--sage-fs-body-sm); line-height: 1.3; color: var(--sage-muted); font-weight: 500; transition: background-color var(--spring-pill), color var(--spring-pill), box-shadow var(--spring-pill); }
.settings-nav button[aria-current="page"] { background: var(--sage-surface); color: var(--sage-ink); box-shadow: var(--sage-shadow-card); font-weight: 600; }
.settings-nav button[aria-current="page"]::before { content: ""; position: absolute; left: 2px; top: 50%; transform: translateY(-50%); width: 2px; height: 14px; border-radius: 999px; background: var(--sage-brand); }
.settings-shell > .settings-pane { flex: 1 1 auto; min-width: 0; max-width: none; height: 100%; min-height: 0; overflow-y: auto; padding: 24px 24px 48px; }
.settings-pane > * { width: 100%; max-width: 840px; margin-inline: 0; }
.settings-shell > .settings-pane > .settings-pane { width: 100%; max-width: 840px; margin-inline: 0; padding: 0; height: auto; overflow: visible; }
.settings-switch-toast { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-success-soft); color: var(--sage-success); font-size: var(--sage-fs-body-sm); }
.settings-appearance {
.style-card-grid { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.style-card { display: flex; flex-direction: row; align-items: center; gap: 14px; width: 100%; min-height: 68px; max-height: 76px; padding: 10px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); text-align: left; }
.style-card.is-selected { border-color: var(--sage-primary); box-shadow: 0 0 0 1px var(--sage-primary); }
.style-card-swatch-chip { width: 52px; height: 40px; flex: 0 0 52px; display: flex; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--sage-border); overflow: hidden; }
.style-card-swatch-bar { width: 10px; height: 22px; flex: none; }
.style-card-swatch-dot { width: 10px; height: 10px; border-radius: 999px; flex: none; }
.style-card-copy { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.style-card-head { display: flex; align-items: center; gap: 8px; }
.style-card-name { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.style-card-description { font-size: var(--sage-fs-sm); color: var(--sage-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.style-card-status { margin-left: auto; flex: 0 0 auto; padding: 2px 10px; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-xs); font-weight: 600; }
}
.enterprise-tabs { display: flex; align-items: center; gap: 6px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); flex-wrap: wrap; }
.enterprise-tab { padding: 6px 12px; border: 1px solid var(--sage-border); border-radius: 8px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.enterprise-tab[aria-selected="true"] { background: var(--sage-overlay); color: var(--sage-ink); border-color: var(--sage-ink); font-weight: 600; }
.topup-confirm-modal, .sg-dialog.sg-confirm-dialog, .sg-dialog.appeal-dialog { width: min(460px, calc(100vw - 32px)); max-width: 460px; border-radius: 14px; }
.sidebar-credits-num { font-variant-numeric: tabular-nums; }
.usage-metric-val-pct { font-variant-numeric: tabular-nums; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.deliverables-scope-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.deliverables-scope-tabs { flex-shrink: 0; }
.deliverables-scope-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.deliverables-filter-bar { padding-top: 4px; }
.deliverable-relay-section { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); display: grid; gap: 10px; }
.deliverable-relay-head { display: flex; flex-direction: column; gap: 2px; }
.deliverable-relay-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.deliverable-relay-card { padding: 12px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); display: flex; flex-direction: column; gap: 6px; }
.deliverable-relay-title { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.deliverable-relay-desc { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); line-height: 1.45; }
.deliverable-relay-cta { align-self: flex-start; margin-top: auto; }
.inbox-decision-acceptance { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.inbox-split-layout {
.sg-task-row { flex-direction: column; align-items: stretch; gap: 8px; }
.sg-task-row-title-line { flex-direction: column-reverse; align-items: flex-start; gap: 6px; width: 100%; }
.sg-task-row-badges { width: 100%; justify-content: flex-start; gap: 6px; flex-wrap: wrap; }
.sg-task-row-badges .control-item-badge { white-space: nowrap; }
.sg-task-row-title { width: 100%; min-width: 0; line-height: 1.4; word-break: keep-all; overflow-wrap: break-word; }
}
.inbox-return-form { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.inbox-return-form input { flex: 1 1 180px; min-height: 32px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); }
.rail-source-highlights { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); display: grid; gap: 8px; }
.rail-source-card { padding: 10px; border-left: 2px solid var(--sage-border); background: var(--sage-raised); border-radius: 6px; display: grid; gap: 4px; }
.rail-source-card[data-active="true"] { border-left-color: var(--sage-warning); background: var(--sage-warning-soft); }
.rail-source-card-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.rail-source-excerpt { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); line-height: 1.45; }
.sg-dialog.knowledge-dialog.startup-gate-dialog { width: min(520px, calc(100vw - 32px)); max-width: min(520px, calc(100vw - 32px)); padding: 28px; border-radius: 16px; background: var(--sage-s4); border: 1px solid var(--sage-s4-border); }
.sg-dialog.knowledge-dialog.startup-gate-dialog:has(.startup-gate-body:not([data-gate-code="non-empty-unbound-dir"])) { border-left: 3px solid var(--sage-danger); }
.startup-gate-body { display: flex; flex-direction: column; gap: 16px; }
.startup-gate-header { flex-direction: column; align-items: flex-start; gap: 8px; }
.startup-gate-header strong { font-size: var(--sage-fs-section); line-height: 1.35; color: var(--sage-ink); }
.startup-gate-badge { display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; }
.startup-gate-badge[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); border: 1px solid var(--sage-warning); }
.startup-gate-badge[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); border: 1px solid var(--sage-danger); }
.startup-gate-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding-top: 16px; border-top: 1px solid var(--sage-divider-hairline); }
.sg-dialog.automation-dialog { box-sizing: border-box; width: min(580px, calc(100vw - 32px)); max-width: 580px; max-height: calc(100dvh - 48px); display: flex; flex-direction: column; overflow: hidden; }
.sg-dialog.automation-dialog:not(.deliverable-auto-modal) { overflow-y: auto; }
.deliverable-auto-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-right: 4px; }
.sage-side-chat-drawer { position: fixed; top: 0; right: 0; bottom: 0; left: auto; width: min(400px, 100vw); z-index: 40; box-sizing: border-box; }
.expert-mineral-seal {
border-radius: 8px; object-fit: cover; flex-shrink: 0;
&[data-seal-domain="1"] { background: var(--sage-d1-soft); border: 1px solid color-mix(in oklab, var(--sage-d1) 28%, transparent); }
&[data-seal-domain="2"] { background: var(--sage-d2-soft); border: 1px solid color-mix(in oklab, var(--sage-d2) 28%, transparent); }
&[data-seal-domain="3"] { background: var(--sage-d3-soft); border: 1px solid color-mix(in oklab, var(--sage-d3) 28%, transparent); }
&[data-seal-domain="4"] { background: var(--sage-d4-soft); border: 1px solid color-mix(in oklab, var(--sage-d4) 28%, transparent); }
&[data-seal-domain="5"] { background: var(--sage-d5-soft); border: 1px solid color-mix(in oklab, var(--sage-d5) 28%, transparent); }
&[data-seal-domain="6"] { background: var(--sage-d6-soft); border: 1px solid color-mix(in oklab, var(--sage-d6) 28%, transparent); }
&:is(.is-fallback, .expert-avatar-initial) {
color: var(--sage-seal-ink); border-color: transparent; font-weight: 600;
&[data-seal-domain="1"] { background: var(--sage-d1); }
&[data-seal-domain="2"] { background: var(--sage-d2); }
&[data-seal-domain="3"] { background: var(--sage-d3); }
&[data-seal-domain="4"] { background: var(--sage-d4); }
&[data-seal-domain="5"] { background: var(--sage-d5); }
&[data-seal-domain="6"] { background: var(--sage-d6); }
}
}
.expert-avatar-mini.expert-mineral-seal { width: 24px; height: 24px; border-radius: 8px; }
.expert-card :is(.expert-directory-avatar, .expert-avatar, .expert-avatar-initial).expert-mineral-seal { width: 28px; height: 28px; border-radius: 8px; }
.sg-button-secondary { border: 0; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); }
.sg-button-secondary:hover:not(:disabled) { background: var(--sage-overlay); color: var(--sage-ink); }
.sg-button-secondary:active:not(:disabled) { background: var(--sage-action-pressed); color: var(--sage-action-text); }
.sg-button-secondary:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-button-outlined { border: 1px solid var(--sage-border); border-radius: 8px; background: transparent; color: var(--sage-ink); }
.sg-button-outlined:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.sg-button-outlined:active:not(:disabled) { background: var(--sage-overlay); color: var(--sage-ink); }
.sg-button-outlined:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: transparent; }
.sg-btn-sm { height: 28px; min-height: 28px; padding: 0 10px; font-size: var(--sage-fs-sm); }
.sg-btn-lg { height: 36px; min-height: 36px; padding: 0 18px; font-size: var(--sage-fs-body); }
.sg-atelier-skeleton { display: block; width: 100%; height: 12px; border-radius: 6px; background: var(--sage-raised); animation: sageAtelierSkeleton 1.8s ease-in-out infinite; }
.sg-thinking-dot { display: inline-block; width: 6px; height: 6px; border-radius: 999px; background: var(--sage-brand); flex: none; animation: sageThinkingDot 1.6s ease-in-out infinite; }
.home-page:has(.welcome-content.sg-home) > .home-composer { width: min(720px, calc(100% - 48px)); max-width: 720px; }
.home-page:has(.welcome-content.sg-home) .composer { background: var(--sage-s4); border: 1px solid var(--sage-s4-border); border-radius: 16px; box-shadow: var(--sage-shadow); padding: 12px 14px 10px; }
.home-page:has(.welcome-content.sg-home) .composer:focus-within { border-color: var(--sage-brand); box-shadow: 0 0 0 1px color-mix(in oklab, var(--sage-brand) 38%, transparent), var(--sage-shadow); }
.send-button { width: 32px; height: 32px; min-width: 32px; min-height: 32px; padding: 0; border-radius: 999px; border: 0; background: var(--sage-primary); color: var(--sage-primary-text); }
.send-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); opacity: 1; }
:is(.sg-dialog-backdrop, .settings-modal-backdrop, .ds1-modal-backdrop, .u3-modal-scrim) { background: var(--sage-scrim); backdrop-filter: blur(10px); }
:is(.sg-dialog-backdrop:has(> .inbox-channels-drawer), .sage-drawer-scrim) { background: var(--sage-scrim-drawer); backdrop-filter: blur(4px); }
:is(.sg-toolbar :is(input, select), .settings-appearance select, .models-cred-inline input, .routing-row :is(input, select), .settings-inline-field :is(input, select), .usage-limit-field input, .billing-period-field input, .knowledge-topbar-tools input, .extensions-install-tools input) { border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); }
:is(.sg-toolbar :is(input, select), .settings-appearance select, .models-cred-inline input, .routing-row :is(input, select), .settings-inline-field :is(input, select), .usage-limit-field input, .billing-period-field input, .knowledge-topbar-tools input, .extensions-install-tools input):focus { background: var(--sage-surface); border-color: var(--sage-focus); box-shadow: 0 0 0 2px var(--sage-focus); }
}
html[data-sage-style="fashion-editorial"] .sage-desktop .home-page:has(.welcome-content.sg-home) .composer { border-color: var(--sage-s4-border); border-radius: 16px; }
html[data-sage-style="fashion-editorial"] .sage-desktop .home-page:has(.welcome-content.sg-home) .composer:focus-within { border-color: var(--sage-brand); box-shadow: 0 0 0 1px color-mix(in oklab, var(--sage-brand) 38%, transparent), var(--sage-shadow); }
html[data-sage-style="fashion-editorial"] .sage-desktop .send-button { border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); }
:root[data-sage-style="sharp-electric"] .sage-desktop .sg-segmented-thumb { border-radius: calc(var(--sage-radius) - 13px); }
:root[data-sage-style="minimal-focus"] .sage-desktop .sg-segmented-thumb { border-radius: calc(var(--sage-radius) - 5px); }
:root .sage-desktop :is(.sg-dialog, .settings-modal, .knowledge-dialog, .automation-dialog, .ds1-modal-card):not(.inbox-channels-drawer) { border-radius: 16px; background: var(--sage-s4); border: 1px solid var(--sage-s4-border); }
:root .sage-desktop :is(.composer-slash-menu, .composer-advanced-popover) { background: var(--sage-s4); border: 1px solid var(--sage-s4-border); border-radius: 12px; box-shadow: var(--sage-shadow); backdrop-filter: none; }
:root .sage-desktop .sg-toast { border-radius: 12px; }
@keyframes sageAtelierSkeleton { 0%, 100% { background-color: var(--sage-raised); } 50% { background-color: var(--sage-skeleton-peak); } }
@keyframes sageThinkingDot { 0%, 100% { transform: scale(0.85); opacity: 0.72; } 50% { transform: scale(1.15); opacity: 1; } }
:root:not([data-sage-text-scale="compact"]):not([data-sage-text-scale="large"]):not([data-sage-text-scale="x-large"]) .sage-desktop .sg-page-header h1 { font-size: 22px; font-weight: 600; letter-spacing: -0.015em; }
html[data-sage-theme-effective="dark"] .sage-desktop :is(.sidebar-row.active, .settings-nav button[aria-current="page"]) { background: var(--sage-s4); box-shadow: none; }
.sage-desktop:not([data-macos-traffic-lights="true"]) .product-sidebar.collapsed .sidebar-top { height: 42px; min-height: 42px; padding: 0 8px; justify-content: center; }
.sage-desktop[data-macos-traffic-lights="true"] .product-sidebar.collapsed .sidebar-top { height: auto; min-height: 0; padding: 40px 8px 8px; justify-content: center; }
.sage-desktop[data-macos-traffic-lights="true"]:has(.product-sidebar.collapsed) .session-header { padding-left: 36px; }
.sage-desktop[data-content-width] .settings-shell, .sage-desktop .settings-shell { display: flex; gap: 0; width: 100%; max-width: none; height: 100%; min-height: 0; margin: 0; padding: 0; align-items: stretch; overflow: hidden; }
.sage-desktop [data-zone0-inline="false"] .sg-page-header-zone0, .sage-desktop:has([role="dialog"][aria-modal="true"]) .sg-page-header-zone0, .sage-desktop:has(.plugin-drawer, .wf-detail-drawer, .sage-side-chat-drawer, .ds1-modal-backdrop, .sage-excel-diff-backdrop, .sage-modal-frosted-backdrop, .deliverable-preview-panel) .sg-page-header-zone0, :root:has(.sage-excel-diff-backdrop) .sage-desktop .sg-page-header-zone0 { display: none; }
@media (max-width: 1100px) {
  .sage-desktop .session-page[data-rail="open"] .artifact-rail { position: fixed; top: 42px; right: 0; bottom: 0; z-index: 38; background: var(--sage-surface); border-left: 1px solid var(--sage-border); }
}
@media (max-width: 860px) {
  .sage-desktop {
    .product-sidebar:not(.mobile-expanded) { width: 52px; }
    .product-sidebar:not(.mobile-expanded) .sidebar-content { padding: 4px 4px 8px; }
    .product-sidebar:not(.mobile-expanded) :is(.sg-brand-row, .window-dots) { display: none; }
    .settings-shell { flex-direction: column; }
    .settings-nav-slot { width: 100%; flex: 0 0 auto; height: auto; border-right: 0; border-bottom: 1px solid var(--sage-divider-hairline); overflow-x: auto; overflow-y: hidden; scroll-snap-type: x proximity; }
    .settings-nav-trigger, .settings-nav-close, .settings-nav-scrim { display: none; }
    .settings-nav-panel { display: block; height: auto; }
    .settings-nav { flex-direction: row; align-items: center; gap: 6px; padding: 4px 12px; overflow-x: auto; }
    .settings-nav > .text-button, .settings-nav .settings-search { display: none; }
    .settings-nav ul { display: flex; flex-direction: row; gap: 6px; }
    .settings-nav ul button { white-space: nowrap; scroll-snap-align: start; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; min-height: 28px; padding: 4px 10px; font-size: var(--sage-fs-xs); }
    .settings-nav button[aria-current="page"]::before { display: none; }
    .settings-shell > .settings-pane { padding: 8px 16px 32px; }
    .settings-appearance .style-card { max-height: none; }
    .settings-appearance .style-card-description { white-space: normal; }
  }
  .sage-desktop:not([data-macos-traffic-lights="true"]) .product-sidebar:not(.mobile-expanded) .sidebar-top { height: 42px; min-height: 42px; padding: 0 8px; justify-content: center; }
  .sage-desktop[data-macos-traffic-lights="true"] .product-sidebar:not(.mobile-expanded) .window-dots { display: none; }
  .sage-desktop[data-macos-traffic-lights="true"] .product-sidebar:not(.mobile-expanded) .sidebar-top { height: auto; min-height: 0; padding: 40px 8px 8px; justify-content: center; }
  .sage-desktop[data-macos-traffic-lights="true"]:has(.product-sidebar:not(.mobile-expanded)) .settings-nav { padding-left: 36px; }
}
`
