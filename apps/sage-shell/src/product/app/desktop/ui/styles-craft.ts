// ADR-0635 Wave 1 + ADR-0636 Wave 2 + ADR-0637 Wave 2.5 craft stylesheet:
// perceptual oklab mixing, optical typography, Dynamic Type 7-tier scale,
// D5 native CSS linear() springs & @starting-style interruptible transitions,
// touch hit-slop/coarse-pointer tolerance, narrow scroll-snap, and progressive rendering.
// Keep comments outside the template string so shipped CSS bytes stay comment-free.
const SPRING_SNAPPY = '240ms linear(0, 0.012, 0.048 2.6%, 0.191 5.8%, 0.567 12.1%, 0.818 18.2%, 0.946 25%, 0.998 31.9%, 1.014 39.2%, 1.011 49.4%, 1.002 68.5%, 1)'
const SPRING_PRESS = '180ms linear(0, 0.018, 0.072 3.1%, 0.274 7.4%, 0.684 15.6%, 0.916 24.4%, 1.005 34.8%, 1.011 45.6%, 1.002 67.2%, 1)'

export const SAGE_DESKTOP_CRAFT_CSS: string = [
  `html, body { height: 100%; overflow: hidden; overscroll-behavior: none; }`,
  `.sage-desktop {
font-kerning: normal; font-optical-sizing: auto;
:is(.reply-body, .review-quote, .sg-page-header h1, .home-hero-title) { hanging-punctuation: first allow-end last; }
.reply-body, .user-message > span { letter-spacing: 0; }
:is(.home-hero-title, .first-run-panel h1, .onboarding-title, .sg-page-header h1, .partition-header h1, .settings-pane h1) { letter-spacing: -0.02em; margin-inline-start: -0.02em; }
:is(.sidebar-badge, .sg-count-badge, .sage-tone-badge, .market-badge, .review-badge, .sidebar-attention-badge, .sg-feature-gate-badge, .clarification-badge) { letter-spacing: 0.02em; }
:is(.composer-queue-badge, .review-badge, .sg-kbd, .sg-feature-gate-badge, .sidebar-attention-badge, .all-tasks-filter-count, .avatar, .settings-profile-avatar, .expert-avatar-initial) { text-box: trim-both cap alphabetic; }
:is(.avatar, .settings-profile-avatar, .expert-avatar-initial) { line-height: 1; }
:is(.sage-tech-inline, .sage-tone-badge, .sg-count-badge, .composer-entry-badge, .composer-queue-badge, .composer-advanced-readout, .composer-compaction-note, .all-tasks-filter-count, .partition-group-count, .extensions-count, .knowledge-graph-count, .sidebar-tree-time, .review-category-count, .review-report-state, .review-report-meta, .control-item-badge, .md-cite-chip, .sage-plan-steps, .usage-sparkline-label, .parameter-field-value, .session-title-edit-meta, .settings-shortcuts-keys) { font-variant-numeric: tabular-nums; }
.sage-chat-card-head :is(strong, h3), .session-failure-title { display: inline-flex; align-items: center; gap: 8px; }
:is(.sg-page-header-title-row, .inbox-message-head, .sg-task-row-meta, .sage-artifact-sub) { align-items: baseline; }
.sg-dialog-backdrop { padding-bottom: 6vh; }
:is(.sg-dialog, .settings-modal, .knowledge-dialog, .automation-dialog, .search-dialog, .mcp-form, .mcp-discard, .sg-kickoff-card, .usage-card[role="dialog"], .sage-side-chat-drawer, .sage-action-dock, .small-menu.account-menu, .sg-account-menu) { border-radius: 14px; }
:is(.small-menu:not(.account-menu):not(.sg-account-menu), .usage-menu, .composer-slash-menu, .model-selector-menu, .composer-advanced-popover, .ws-card-menu, .sg-popover) { border-radius: 10px; }
.knowledge-dialog-header { padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider); }
:is(.sg-dialog, .knowledge-dialog, .automation-dialog, .settings-modal, .mcp-form) { padding-bottom: 16px; }
:is(.sg-dialog-actions, .sg-kickoff-actions) { padding-top: 16px; border-top: 1px solid var(--sage-divider); }
:is(.mcp-field textarea, .sg-dialog textarea) { min-height: 84px; line-height: 1.5; resize: vertical; }
:is(.primary-button, .sg-button, .sg-button-secondary, .text-button):has(> svg:first-child) { padding-inline-start: 12px; }
.composer-bindings { margin-inline-start: -4px; }
.sg-avatar, .expert-avatar { border-radius: min(14px, max(var(--sage-radius), 6px)); }
:is(.primary-button, .sg-button:not(.sg-button-secondary):not(.sg-button-outlined), .login-primary, .send-button):hover:not(:disabled) { background: color-mix(in oklab, var(--sage-primary) 88%, var(--sage-primary-text)); color: var(--sage-primary-text); }
:is(.primary-button, .sg-button:not(.sg-button-secondary):not(.sg-button-outlined), .login-primary, .send-button):active:not(:disabled) { background: color-mix(in oklab, var(--sage-primary) 80%, var(--sage-primary-text)); color: var(--sage-primary-text); }
.settings-appearance button[type="submit"] { background: var(--sage-primary); color: var(--sage-primary-text); }
.user-message > span { background: var(--sage-bubble); color: var(--sage-ink); border: 1px solid var(--sage-border-tertiary); }
:is(.search-hit, .search-session) { cursor: pointer; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
:is(.search-hit, .search-session):hover { border-color: var(--sage-brand-border); background: var(--sage-bubble); }
article.suggestion-card:is(:hover, :active) { border-color: var(--sage-border-tertiary); background: var(--sage-surface); transform: none; }
.sg-switch { transition: background-color var(--sage-motion), border-color var(--sage-motion); }
:is(.sg-switch-knob, .switch-pill::after, input.sg-toggle-input[type="checkbox"]::after) { transition: transform ${SPRING_PRESS}; }
:is(.primary-button, .sg-button, .sg-button-secondary, .text-button, .icon-button, .send-button, .sidebar-row, .sg-segmented-item, .sg-choice-chip, .sg-menu-item, .page-tabs [role="tab"], .experts-filters button) { touch-action: manipulation; }
:is(.composer-entry, .sg-choice-chip, .sg-segmented-item, .sg-menu-item, .sidebar-row) { transition: transform var(--tactile-press), background-color var(--spring-pill), border-color var(--spring-pill), color var(--spring-pill); }
:is(.composer-entry, .sg-choice-chip, .sg-segmented-item, .sg-menu-item, .sidebar-row):active:not(:disabled) { transform: scale(0.985); }
:is(.icon-button, .composer-mode-chip button, .user-message-version-nav .text-button) { position: relative; }
:is(.icon-button, .sg-dialog-close, .composer-mode-chip button, .user-message-version-nav .text-button)::before { content: ""; position: absolute; inset: -6px; }
.product-sidebar { transition: width var(--sage-motion); }
:is(.sg-dialog, .automation-dialog, .knowledge-dialog, .settings-modal) { animation: none; transition: opacity var(--sage-motion), transform ${SPRING_SNAPPY}, display var(--sage-motion) allow-discrete, overlay var(--sage-motion) allow-discrete; }
:is(.small-menu, .composer-slash-menu, .model-selector-menu, .sage-action-dock, .composer-advanced-popover, .ws-card-menu, .sage-side-chat-drawer, .artifact-rail) { transition: opacity var(--sage-motion), transform ${SPRING_SNAPPY}, display var(--sage-motion) allow-discrete, overlay var(--sage-motion) allow-discrete; }
:is(.sg-task-row, .partition-list .partition-row, .matter-roster .matter-row) { content-visibility: auto; contain-intrinsic-size: auto 76px; }
.sidebar-tree-matter:focus-within .sidebar-tree-dot { visibility: hidden; }
.sidebar-tree-matter:focus-within :is(.sidebar-tree-time, .sidebar-tree-archive) { display: inline-flex; }
.home-composer--session { transition: width var(--sage-motion), margin-left var(--sage-motion); }
.composer-knowledge-submenu .sg-checkbox { min-height: 34px; padding: 4px 8px; border-radius: 6px; }
.composer-knowledge-submenu .sg-checkbox:hover { background: var(--sage-raised); }
.sg-menu-divider { height: 1px; background: var(--sage-divider-hairline); margin: 4px 0; }
.sg-global-notice { width: min(1040px, calc(100% - 48px)); margin: 12px auto 0; padding: 8px 16px; border: 0; box-shadow: inset 0 0 0 1px var(--sage-border); border-radius: 10px; background: var(--sage-raised); color: var(--sage-ink); display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: var(--sage-fs-body-sm); }
.sg-error-boundary { max-width: 560px; margin: 48px auto; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); color: var(--sage-ink); display: flex; flex-direction: column; gap: 12px; }
.sg-error-boundary-actions, .sg-approval-risk-group { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sg-grant-expiry-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sg-grant-expiry-row select { min-height: 32px; padding: 4px 8px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.composer-hint-strip[data-token-limit-alert="true"], [data-approval-warning] { border-left: 3px solid var(--sage-warning); padding: 8px 12px; border-radius: 6px; background: var(--sage-warning-soft); color: var(--sage-ink); }
.product-surface { overscroll-behavior: contain; scrollbar-width: auto; }
:is(.sidebar-primary, .sidebar-content, .artifact-rail-scroll-body, .settings-nav, .small-menu, .context-files-menu, .composer-slash-menu, .model-selector-menu, .reasoning-body, .terminal-output, .sg-dialog, .inbox-channels-drawer) { overscroll-behavior: contain; }
.message-scroll { overflow-anchor: none; }
:is(.sage-side-chat-drawer, .composer-advanced-popover, .ws-card-menu) { background: var(--sage-surface); }
}`,
  `@starting-style { .sage-desktop :is(.sg-dialog, .automation-dialog, .knowledge-dialog, .settings-modal, .small-menu, .composer-slash-menu, .model-selector-menu, .sage-action-dock, .composer-advanced-popover, .ws-card-menu) { transform: translateY(4px) scale(0.98); } .sage-desktop :is(.sage-side-chat-drawer, .artifact-rail) { transform: translateX(12px); } }`,
  `@media (pointer: coarse) { .sage-desktop :is(.icon-button, .sg-dialog-close, .send-button) { min-width: 44px; min-height: 44px; } .sage-desktop :is(.primary-button, .sg-button, .sg-button-secondary, .text-button, .sidebar-row, .sg-segmented-item, .sg-choice-chip, .sg-menu-item, .page-tabs [role="tab"], .experts-filters button) { min-height: 44px; } }`,
  `@media (max-width: 900px) { .sage-desktop .context-files-menu, .sage-desktop .context-submenu { left: 0; right: auto; bottom: calc(100% + 4px); max-width: calc(100vw - 32px); } }`,
  `@media (max-width: 760px) { .sage-desktop :is(.page-tabs, .extensions-tabs, .experts-filters) { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; scroll-snap-type: x proximity; scroll-padding-inline: 12px; scrollbar-width: none; } .sage-desktop :is(.page-tabs [role="tab"], .extensions-tabs [role="tab"], .experts-filters button) { flex-shrink: 0; scroll-snap-align: start; } }`,
  `.sage-desktop .conversation { scroll-behavior: auto; overscroll-behavior-y: contain; scrollbar-width: auto; }`,
  `@supports (backdrop-filter: blur(1px)) and (background: color-mix(in oklab, Canvas, transparent)) { .sage-desktop :is(.sage-side-chat-drawer, .composer-advanced-popover, .ws-card-menu) { background: color-mix(in oklab, var(--sage-surface) 88%, transparent); backdrop-filter: blur(14px) saturate(1.12); } }`,
  `@media (min-width: 521px) { .sage-desktop .home-page > :is(.experts-page, .partition-page) { flex: 1 1 auto; min-height: 0; } }`,
  `:root .sage-desktop .welcome-content.sg-home .welcome-heading .home-hero-title, :root .sage-desktop :is(.home-hero-title, .welcome-heading h1, .first-run-panel h1, .onboarding-title, .usage-kpi-value strong) { font-size: var(--sage-fs-display); }`,
  `:root .sage-desktop .settings-pane .settings-pane h1, :root .sage-desktop :is(.sg-page-header h1, .partition-header h1, .search-page h1, .experts-header h1, .sg-profile-hero h1, .extensions-page h1, .knowledge-page h1, .automation-page h1, .collaboration-page h1, .settings-pane h1, .settings-appearance h2, .settings-observed h2, .first-run-tagline, .reply-body h1, .reply-body h2) { font-size: var(--sage-fs-page); }`,
  `:root .sage-desktop .expert-card .expert-role-heading, :root .sage-desktop :is(.sg-kickoff-card h2, .sg-credential-guide h2, .inbox-channels-drawer-head h2, .experts-group-title, .workspace-page h2, .state-panel h3, .session-header strong, .reply-body h3, .reply-body h4) { font-size: var(--sage-fs-section); }`,
  `:root .sage-desktop .home-page:has(.welcome-content.sg-home) .composer textarea, :root .sage-desktop .expert-card .expert-mission, :root .sage-desktop :is(.sidebar-row, .reply-body, .user-message, .user-message > span, .composer textarea, .sg-task-row-title, .account-row strong, .usage-section-head h2, .home-attention-title h2, .first-run-lede, .onboarding-lede, .sg-mission) { font-size: var(--sage-fs-body); }`,
  `:root .sage-desktop :is(.workspace-row, .text-button, .primary-button, .sg-button, .sg-button-secondary, .sg-page-header-subtitle, .page-tabs [role="tab"], .experts-filters button, .settings-nav ul button, .settings-appearance .appearance-inline-row, .settings-appearance label, .settings-appearance select, .settings-appearance header p, .settings-observed header p, .usage-table, .sg-toolbar input, .sg-toolbar select, .experts-search input, .experts-domain-filter, .assistant-heading, .sg-global-notice, .state-panel p) { font-size: var(--sage-fs-body-sm); }`,
  `:root .sage-desktop .expert-card .expert-runtime-tag, :root .sage-desktop :is(.page-note, .control-note, .workspace-note, .sg-task-row-meta, .sg-field-label, .sg-segmented-item, .composer-mode-chip, .account-row small, .usage-kpi-card h2, .usage-kpi-sub, .usage-table th, .settings-saved-pill, .sidebar-ws-hovercard strong, .reply-body code, .reasoning-toggle, .reasoning-body, .scroll-bottom-pill, .settings-language-note) { font-size: var(--sage-fs-sm); }`,
  `:root .sage-desktop :is(.sidebar-badge, .sg-count-badge, .sage-tone-badge, .control-item-badge, .market-badge, .shell-status, .search-page-kbd, .partition-filter-count, .sidebar-ws-hovercard small, .sidebar-group-label, .md-cite-chip, .composer-queue-badge) { font-size: var(--sage-fs-xs); }`,
  `@media (max-width: 860px) { :root .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-row { font-size: 0; } }`,
  `@media (max-width: 700px) { :root .sage-desktop .welcome-heading h1 { font-size: var(--sage-fs-page); } }`,
  `:root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"]) .sage-desktop :is(.reply-body, .user-message, .composer textarea, .sg-page-header-subtitle, .page-note, .state-panel p, .expert-card .expert-mission) { line-height: 1.5; }`,
  `:root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"]) .sage-desktop :is(.home-hero-title, .sg-page-header h1, .partition-header h1, .settings-pane h1, .settings-appearance h2, .settings-observed h2, .experts-group-title, .expert-card .expert-role-heading, .page-tabs [role="tab"], .settings-nav ul button) { line-height: 1.3; }`,
  `:root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"], [data-font-scale="x-large"]) .sage-desktop :is(.sidebar-row, .sidebar-label-link, .settings-nav ul button, .sg-toolbar input, .sg-toolbar select, .experts-search input, .experts-domain-filter, .settings-appearance select, .settings-inline-field input, .settings-inline-field select, .usage-limit-field input, .billing-period-field input, .models-cred-inline input, .knowledge-topbar-tools input, .extensions-install-tools input, .sg-segmented-item, .sg-choice-chip, .primary-button, .sg-button, .sg-button-secondary, .text-button, .danger-button, [role="tab"], [id^="market-view-tab-"], .sage-suggestion-chip, .session-title-edit, .login-legal-link, .composer-entry, .composer-steer-button, .routing-row select, .routing-row input, .sg-toolbar .experts-search input, .sg-input-wrap input) { height: auto; min-height: 36px; }`,
  `@media (prefers-reduced-transparency: reduce) { .sage-desktop :is(.small-menu, .composer-slash-menu, .model-selector-menu, .search-dialog, .settings-modal, .inbox-channels-drawer, .sg-dialog, .sage-action-dock, .knowledge-dialog, .automation-dialog, .scroll-bottom-pill, .session-header, .sage-side-chat-drawer, .composer-advanced-popover, .ws-card-menu) { background: var(--sage-surface); backdrop-filter: none; } }`,
  `.sage-desktop :is(button, a, input, textarea, select, summary, [tabindex="0"], [role="tab"], [role="menuitem"], [role="option"]):focus-visible { outline: 2px solid transparent; outline-offset: 2px; box-shadow: 0 0 0 2px var(--sage-focus); }`,
  `.sage-desktop .composer textarea:focus-visible { outline: none; box-shadow: none; }`,
  `@media (prefers-contrast: more) { .sage-desktop :is(.sg-button-secondary, .text-button, .sidebar-row.active, .sg-task-row, .sage-chat-card-l1, .sage-chat-card-l2, .composer, .usage-kpi-card, .usage-section-card) { border-color: var(--sage-ink); } .sage-desktop :is(.small-menu, .sg-dialog, .sage-action-dock, .session-header, .sage-side-chat-drawer) { background: var(--sage-surface); backdrop-filter: none; } }`,
  `@media (forced-colors: active) { .sage-desktop :is(button, a, input, textarea, select, summary, [role="tab"], [role="menuitem"]):focus-visible { outline: 2px solid Highlight; outline-offset: 2px; box-shadow: none; } .sage-desktop :is(.switch-pill, .sg-switch, input.sg-toggle-input[type="checkbox"]) { forced-color-adjust: none; border: 1px solid ButtonText; background: Canvas; } .sage-desktop :is(.switch-pill::after, input.sg-toggle-input[type="checkbox"]::after, .sg-switch-knob) { background: ButtonText; } .sage-desktop :is(.switch-pill[aria-checked="true"], .sg-switch.is-on, input.sg-toggle-input[type="checkbox"]:checked) { background: Highlight; border-color: Highlight; } .sage-desktop :is(.sage-status-dot, .shell-status-dot) { forced-color-adjust: none; border: 1px solid CanvasText; } }`,
  `.sage-desktop {
.pending-send-echo { color: var(--sage-muted); background: var(--sage-raised); border: 1px dashed var(--sage-border); display: flex; flex-direction: column; align-items: flex-end; gap: 4px; margin-bottom: 10px; }
.pending-send-badge { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.settling-stale-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px; padding: 8px 12px; border-radius: 10px; border: 1px solid var(--sage-border); background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.shell-status[data-stale-offline="true"] { border-color: var(--sage-warning); color: var(--sage-warning); }
[data-pending="true"] { color: var(--sage-muted); cursor: progress; }
.md-cite-trust { display: inline-flex; align-items: center; padding: 4px 6px; margin-left: 4px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; }
.md-cite-trust[data-cite-trust="verified"] { background: var(--sage-success-soft); color: var(--sage-success); border: 1px solid var(--sage-success); }
.md-cite-trust[data-cite-trust="unverified"] { background: var(--sage-raised); color: var(--sage-muted); border: 1px solid var(--sage-border); }
.control-actions--high-risk { justify-content: space-between; gap: 16px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sg-high-risk-confirm-note { color: var(--sage-danger); font-weight: 500; }
.composer-autonomy-badge { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); background: var(--sage-raised); color: var(--sage-muted); border: 1px solid var(--sage-border-tertiary); }
.composer-plan-toggle[aria-pressed="true"] { border-color: var(--sage-brand); color: var(--sage-brand); background: var(--sage-raised); }
.user-message-edit textarea { width: 100%; min-height: 76px; resize: vertical; padding: 8px 10px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; line-height: 1.5; }
.sg-facet-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
.sg-facet-row select { min-height: 28px; padding: 4px 32px 4px 12px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); cursor: pointer; }
.sg-facet-chip { min-height: 28px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-sm); cursor: pointer; }
.sg-facet-chip[aria-pressed="true"] { border-color: var(--sage-ink); background: var(--sage-raised); color: var(--sage-ink); font-weight: 600; }
.sidebar-tree-chevron { width: 22px; height: 22px; min-width: 22px; padding: 0; flex-shrink: 0; border-radius: 6px; }
}`,
  `:root[data-sage-style="sharp-electric"] .sage-desktop :is(.sg-field, .sg-select, .sg-segmented, .sg-segmented-item, .sg-checkbox-box, .sg-kbd, .primary-button, .sg-button, .sg-button-secondary, .text-button) { border-radius: calc(var(--sage-radius) - 10px); }`,
  `:root[data-sage-style="sharp-electric"] .sage-desktop :is(.small-menu:not(.account-menu):not(.sg-account-menu), .usage-menu, .composer-slash-menu, .model-selector-menu, .composer-advanced-popover, .ws-card-menu, .sg-popover) { border-radius: calc(var(--sage-radius) - 6px); }`,
  `:root[data-sage-style="sharp-electric"] .sage-desktop :is(.sg-dialog, .settings-modal, .knowledge-dialog, .automation-dialog, .search-dialog, .mcp-form, .sg-kickoff-card, .usage-card[role="dialog"], .sage-side-chat-drawer, .sage-action-dock, .small-menu.account-menu, .sg-account-menu) { border-radius: var(--sage-radius); }`,
  `:root[data-sage-style="comfortable-legible"] .sage-desktop :is(.sg-dialog, .settings-modal, .knowledge-dialog, .automation-dialog, .search-dialog, .mcp-form, .sg-kickoff-card, .usage-card[role="dialog"], .sage-side-chat-drawer, .sage-action-dock, .small-menu.account-menu, .sg-account-menu) { border-radius: var(--sage-radius); }`,
  `:root[data-sage-style="minimal-focus"] .sage-desktop :is(.sg-field, .sg-select, .sg-segmented, .sg-segmented-item, .sg-checkbox-box, .sg-kbd, .primary-button, .sg-button, .sg-button-secondary, .text-button) { border-radius: calc(var(--sage-radius) - 2px); }`,
  `:root[data-sage-style="minimal-focus"] .sage-desktop :is(.sg-dialog, .settings-modal, .knowledge-dialog, .automation-dialog, .search-dialog, .mcp-form, .sg-kickoff-card, .usage-card[role="dialog"], .sage-side-chat-drawer, .sage-action-dock, .small-menu, .usage-menu, .composer-slash-menu, .model-selector-menu, .composer-advanced-popover, .ws-card-menu, .sg-popover) { border-radius: var(--sage-radius); }`,
  `.sage-desktop :is(.sg-avatar, .expert-avatar, .expert-avatar-mini):not(.expert-mineral-seal) { border-radius: 999px; }`,
  `:root[data-sage-style="sharp-electric"] .sage-desktop :is(.sg-avatar, .expert-avatar, .expert-avatar-mini):not(.expert-mineral-seal) { border-radius: calc(var(--sage-radius) - 6px); border: 1px solid var(--sage-brand-border); }`,
  `:root[data-sage-style="minimal-focus"] .sage-desktop :is(.sg-avatar, .expert-avatar, .expert-avatar-mini):not(.expert-mineral-seal) { border-radius: calc(var(--sage-radius) - 2px); border: 1px solid var(--sage-border); }`,
  `@media (prefers-reduced-motion: reduce) { .sage-desktop, .sage-desktop .conversation { scroll-behavior: auto; } .sage-desktop *, .sage-desktop *::before, .sage-desktop *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; } }`,
  `.sage-desktop :is(.sg-page-header-actions .primary-button, .sg-page-header-actions .sg-button:not(.sg-button-secondary):not(.sg-button-outlined)) { height: 36px; min-height: 36px; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; flex-shrink: 0; }`,
  `.sage-desktop :is(.primary-button, .sg-button, .sg-button-secondary, .sg-button-outlined, .text-button, .danger-button, [role="tab"], [id^="market-view-tab-"], .settings-chip, .enterprise-tab) { min-height: 32px; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; flex-shrink: 0; }`,
  `.sage-desktop :is(.sage-suggestion-chip, .login-legal-link, .composer-entry, .composer-steer-button, .sg-choice-chip, .sage-rail-progress-pill) { min-height: 28px; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; flex-shrink: 0; }`,
  `.sage-desktop :is(.product-surface, .first-run, .sg-dialog, .settings-modal, .sage-wh-overlay-host) button:where(:not(.sg-switch, .switch-pill, .icon-button, .sg-dialog-close, .usage-close-btn, .task-templates-close, .sg-toast-close, .sidebar-tree-chevron, .sg-task-row-main, .collaboration-row-main, .composer-slash-option, .reasoning-toggle, .clarification-option, .sg-menu-item, .settings-strategy-card, .sg-mcp-preset-card, .style-card, .onboarding-theme, .suggestion-card, .task-template-card, .session-title-edit, .experts-filter-tab, .sg-info-popover-trigger)) { min-height: 28px; }`,
  `.sage-desktop :is(button.settings-strategy-card, button.sg-mcp-preset-card, button.style-card, button.onboarding-theme, button.suggestion-card, button.task-template-card) { height: auto; min-height: 0; white-space: normal; align-items: flex-start; text-align: left; }`,
  `.sage-desktop :is(select:disabled, .sg-select:disabled) { opacity: 1; color: var(--sage-disabled-text); background: var(--sage-disabled); border-color: var(--sage-disabled); }`,
  `.sage-desktop :is(.sage-store-section .sage-store-quote, .usage-section-card .parameter-field, .task-templates-modal .task-template-card, .commerce-diagnostics-card .business-action-group, .delivery-card :is(.delivery-candidate, .delivery-contract-check), .sage-delivery-card :is(.delivery-candidate, .delivery-contract-check), .sage-plan-card .sage-plan-item, .deliverable-preview-panel .deliverable-relay-card, .sage-quote-card .ds1-quote-meta, .settings-observed-card .settings-memory-item, .usage-card .usage-kpi-card, .ds1-state-wrap .ds1-skeleton-card, .sage-wizard-modal .sg-card, .sage-action-dock .approval-summary-lines) { border: 0; background: var(--sage-raised); }`,
  `.sage-desktop :is(.home-attention-card .sg-task-row, .automation-runs-panel .automation-run-row, .ws-undo-stack .ws-undo-row, .edit-drafts-section .edit-draft-row, .inbox-channels .inbox-channel-card) { border: 0; border-bottom: 1px solid var(--sage-divider-hairline); border-radius: 0; background: transparent; }`,
  `.sage-desktop :is(.home-attention-card .sg-task-row:last-child, .automation-runs-panel .automation-run-row:last-child, .ws-undo-stack .ws-undo-row:last-child, .edit-drafts-section .edit-draft-row:last-child, .inbox-channels .inbox-channel-card:last-child) { border-bottom: 0; }`,
  `.sage-desktop .tool-results-section:has(details.process-turn) { border: 0; background: transparent; padding-inline: 0; }`,
  `.sage-desktop .ds1-state-wrap[data-m5-screen="a14b"] .state-panel-actions :is(.sg-button, .sg-button-secondary) { height: 32px; min-height: 32px; white-space: nowrap; flex-shrink: 0; }`,
  `.sage-desktop {
.s82-pattern-sheet, .s83-matrix-footer { display: flex; flex-direction: column; gap: 10px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.s82-pattern-sheet { position: fixed; left: 24px; bottom: 24px; z-index: 55; width: min(560px, calc(100vw - 48px)); max-height: 46vh; overflow-y: auto; }
.s82-pattern-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.s82-pattern-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.s83-matrix-footer { flex-direction: row; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-top: 16px; }
.a22-workflow-row-progress { font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-brand); font-variant-numeric: tabular-nums; white-space: nowrap; }
}`,
  `:root .sage-desktop.sage-desktop :is(.sage-action-dock .sage-estimate-panel, .sage-action-dock .sage-keyboard-approval-dock, .sage-plan-card .sage-quote-card, .usage-card .usage-card, .usage-card .orch-step-inspector, .usage-card .deliverable-preview-panel, .inbox-channels .inbox-wake-funnel, .inbox-channels .inbox-triage-bar, .inbox-channels .inbox-platform-credential, .deliverable-auto-modal .deliverable-auto-steps, .deliverable-auto-modal .deliverable-auto-advanced, .delivery-card .delivery-appeal-status, #artifact-rail-panel-browser .companion-browser-panel) { border: 0; background: var(--sage-raised); }`,
  `:root .sage-desktop.sage-desktop :is(.sage-estimate-panel .sage-chat-card-l1, .sg-assignment-card .sg-assignment-prompt, .deliverable-preview-panel .deliverable-relay-card, .companion-browser-panel .companion-browser-slot, .companion-browser-panel .companion-excerpt-box) { border: 0; background: var(--sage-surface); }`,
  `:root .sage-desktop.sage-desktop :is(ul.ws-files-list .sg-task-row, .inbox-channels .inbox-message-card, .automation-runs-panel .automation-definition-row) { border: 0; border-bottom: 1px solid var(--sage-divider-hairline); border-radius: 0; background: transparent; }`,
  `:root .sage-desktop.sage-desktop :is(ul.ws-files-list > li:last-child .sg-task-row, ul.ws-files-list .sg-task-row:last-child, .inbox-channels .inbox-message-card:last-child, .automation-runs-panel .automation-definition-row:last-child) { border-bottom: 0; }`,
  `:root .sage-desktop.sage-desktop .inbox-channels .inbox-message-card[data-unread="true"] { border-left: 2px solid var(--sage-brand-border); padding-left: 10px; }`,
  `:root .sage-desktop.sage-desktop :is(.composer .composer-slash-menu, .composer .composer-advanced-popover, .sg-dialog-backdrop > .sg-dialog, .ds1-modal-backdrop > .ds1-modal-card) { border: 0; box-shadow: 0 0 0 1px var(--sage-border), var(--sage-shadow); }`,
  `:root .sage-desktop.sage-desktop .sg-dialog.startup-gate-dialog:has(.startup-gate-body:not([data-gate-code="non-empty-unbound-dir"])) { border-left: 3px solid var(--sage-danger); }`,
  `:root .sage-desktop.sage-desktop .ws-undo-stack .ws-undo-panel { padding-top: 12px; }`,
  `:root .sage-desktop.sage-desktop .knowledge-dialog > div > footer.mcp-form-footer { padding-top: 20px; }`,
  `:root .sage-desktop.sage-desktop .deliverable-preview-panel .deliverable-relay-section { padding-top: 14px; }`,
  `:root .sage-desktop.sage-desktop :is(.sg-segmented, .m4-memory-bar) { border: 0; }`,
  `:root .sage-desktop.sage-desktop .session-offline-banner { border: 0; border-left: 3px solid var(--sage-danger); }`,
  `:root .sage-desktop.sage-desktop .sage-idempotency-lock { border: 0; border-left: 3px solid var(--sage-warning); box-shadow: inset 0 0 0 1px var(--sage-border); }`,
  `:root .sage-desktop.sage-desktop .first-connect-guide { border: 0; border-left: 3px solid var(--sage-warning); box-shadow: inset 0 0 0 1px var(--sage-warning); }`,
  `:root .sage-desktop.sage-desktop .ds1-state-wrap { padding-bottom: 24px; }`,
].join('\n')
