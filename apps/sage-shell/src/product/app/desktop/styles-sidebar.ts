/** S2 (Figma 备注帧 24/25) + Loop 01 (Wave D9.6 / ADR-0733): sidebar grid constitution,
 *  workspace-tree / matter-row slot caps, 1-level sub-agent tree, and 52px rail geometry. */
export const SAGE_DESKTOP_SIDEBAR_CSS: string = `
.sage-desktop {
:is(.sidebar-ws-field,.sidebar-tree-move-list,.sidebar-attention,.sidebar-attention-list,.sidebar-attention-item,.sidebar-workspace-zone,.sidebar-subagent-list){display:flex;flex-direction:column}
:is(.sidebar-tree-matter-title,.sidebar-tree-ws-tag,.sidebar-attention-matter,.sidebar-attention-note,.sidebar-subagent-title){white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
:is(.sidebar-tree-workspace,.sidebar-tree-matter,.sidebar-tree-archive,.sidebar-tree-more,.sidebar-subagent-row){align-items:center;border-radius:8px}
:is(.sidebar-tree-time,.sidebar-tree-ws-tag){font-size:var(--sage-fs-xs);flex-shrink:0;color:var(--sage-faint)}
.sidebar-tree-workspace-row{display:flex;align-items:center;gap:4px;position:relative;margin-bottom:4px}
.sidebar-tree-workspace{min-height:32px;flex:1;min-width:0;padding:0 8px;display:flex;gap:8px;text-align:left;font-size:var(--sage-fs-body-sm);font-weight:500;color:var(--sage-ink)}
.sidebar-tree-workspace svg{color:var(--sage-muted);flex-shrink:0}
.sidebar-tree-ws-glyph{display:inline-flex;flex-shrink:0}
.sidebar-tree-ws-glyph[data-tone="success"] svg{color:var(--sage-success)}
.sidebar-tree-ws-glyph[data-tone="brand"] svg{color:var(--sage-brand)}
.sidebar-tree-workspace:hover:not(:disabled){background:var(--sage-bubble)}
.sidebar-tree-workspace > span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sidebar-tree-ws-menu{position:absolute;top:32px;right:0;bottom:auto;left:auto;z-index:30;min-width:148px}
.sidebar-ws-dialog{width:320px}
.sidebar-ws-dialog h2{margin:0 0 12px;font-size:var(--sage-fs-body);font-weight:600;color:var(--sage-ink)}
.sidebar-ws-field{gap:8px;font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.sidebar-ws-field input{min-height:32px;padding:0 12px;border:1px solid var(--sage-divider);border-radius:6px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-body-sm)}
.sidebar-ws-note{margin:12px 0 0;font-size:var(--sage-fs-sm);line-height:1.5;color:var(--sage-muted)}
.sidebar-ws-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.sidebar-ws-actions .primary-button[data-danger="true"]{background:var(--sage-danger);color:var(--sage-surface)}
.sidebar-ws-actions .primary-button[data-danger="true"]:hover:not(:disabled){filter:brightness(0.92)}
.sidebar-tree-matter-group{display:flex;flex-direction:column;min-width:0}
.sidebar-tree-matter-wrap{display:flex;align-items:center;gap:4px;min-width:0;border-radius:8px;margin-bottom:4px}
.sidebar-tree-matter-wrap:hover{background:var(--sage-bubble)}
.sidebar-tree-matter{min-height:30px;flex:1 1 auto;min-width:0;padding:0 8px 0 20px;display:flex;gap:8px;text-align:left;font-size:var(--sage-fs-body-sm);font-weight:400;color:var(--sage-muted)}
.sidebar-tree-matter:hover:not(:disabled){background:transparent;color:var(--sage-ink)}
}
.sage-desktop .sidebar-tree-matter:disabled { background: var(--sage-raised); border-color: var(--sage-border-tertiary); color: var(--sage-faint); cursor: not-allowed; }
.sage-desktop {
.sidebar-tree-matter[data-unread="true"]{box-shadow:inset 2px 0 0 var(--sage-brand)}
.sidebar-tree-dot{width:6px;height:6px;border-radius:50%;background:var(--sage-quaternary);flex-shrink:0}
.sidebar-tree-dot.live{background:var(--sage-brand)}
.sidebar-tree-dot.failed{background:var(--sage-danger)}
.sidebar-tree-matter-title{min-width:0;flex:1 1 auto}
.sidebar-subagent-list{min-width:0;margin-bottom:4px}
.sidebar-subagent-row{display:flex;gap:8px;width:100%;min-height:28px;padding:0 8px 0 36px;text-align:left;font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.sidebar-subagent-row:hover:not(:disabled){background:var(--sage-bubble);color:var(--sage-ink)}
.sidebar-subagent-row:disabled{color:var(--sage-faint);cursor:not-allowed}
.sidebar-subagent-title{min-width:0;flex:1 1 auto}
.sidebar-row-slot{display:inline-flex;align-items:center;justify-content:flex-end;gap:4px;flex-shrink:0;margin-left:auto}
.sidebar-row-count{font-size:var(--sage-fs-sm);line-height:16px;font-variant-numeric:tabular-nums;color:var(--sage-faint);padding:0 4px}
.sidebar-tree-workspace-menu-btn,.sidebar-tree-archive{display:none;flex:0 0 24px;width:24px;height:24px;min-width:24px;min-height:24px;padding:0;align-items:center;justify-content:center;border-radius:6px;color:var(--sage-muted)}
.sidebar-tree-workspace-menu-btn:hover,.sidebar-tree-archive:hover,.sidebar-tree-more:hover{background:var(--sage-overlay);color:var(--sage-ink)}
.sidebar-tree-ws-tag{max-width:88px}
.sidebar-tree-more{min-height:30px;width:100%;padding:0 12px 0 32px;display:flex;text-align:left;font-size:var(--sage-fs-sm);color:var(--sage-faint);margin-bottom:4px}
.sidebar-tree-matter-menu{position:fixed;top:auto;right:auto;bottom:auto;left:auto;z-index:50;min-width:188px;max-width:calc(100vw - 24px)}
.sidebar-tree-move{position:relative}
.sidebar-tree-move-list{margin:4px 0 4px 16px;padding-left:8px;border-left:1px solid var(--sage-divider)}
.sidebar-ws-ground{display:flex;gap:16px;margin-top:12px}
.sidebar-ws-ground label{display:flex;align-items:center;gap:8px;font-size:var(--sage-fs-body-sm);color:var(--sage-ink)}
.sidebar-attention{margin:8px 0 0;padding:8px;border-radius:10px;background:var(--sage-bubble);gap:4px;flex-shrink:0}
.sidebar-attention-header { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 30px; padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); white-space: nowrap; }
.sidebar-attention-title{display:inline-flex;align-items:center;gap:8px}
.sidebar-attention-list{gap:4px}
.sidebar-attention-item{align-items:flex-start;gap:4px;width:100%;padding:4px 8px;border-radius:6px;text-align:left}
.sidebar-attention-item:hover{background:var(--sage-surface)}
.sidebar-attention-matter{font-size:var(--sage-fs-sm);font-weight:500;color:var(--sage-ink);max-width:100%}
.sidebar-attention-note{font-size:var(--sage-fs-xs);color:var(--sage-muted);max-width:100%}
.sidebar-attention-badge{flex-shrink:0;font-size:var(--sage-fs-xs);line-height:16px;padding:4px 8px;border-radius:6px;font-weight:500;background:var(--sage-surface);color:var(--sage-muted);border:1px solid var(--sage-divider)}
.sidebar-tree-ws-glyph[data-tone="warning"] svg,.sidebar-attention-badge[data-attention-kind="approval"]{color:var(--sage-warning)}
.sidebar-attention-badge[data-attention-kind="clarification"]{color:var(--sage-brand)}
.sidebar-attention-badge[data-attention-kind="failed"]{color:var(--sage-danger)}
}
.sage-desktop.sage-desktop .sidebar-tree-workspace-row:has(.sidebar-tree-workspace-menu-btn):is(:hover,:focus-within,[data-menu-open="true"]) .sidebar-row-count{display:none}
.sage-desktop.sage-desktop .sidebar-tree-workspace-row:is(:hover,:focus-within,[data-menu-open="true"]) .sidebar-tree-workspace-menu-btn{display:inline-flex}
.sage-desktop.sage-desktop .sidebar-tree-matter-wrap:has(.sidebar-tree-archive):is(:hover,:focus-within,[data-menu-open="true"]) .sidebar-matter-rest{display:none}
.sage-desktop.sage-desktop .sidebar-tree-matter-wrap:is(:hover,:focus-within,[data-menu-open="true"]) .sidebar-tree-archive{display:inline-flex}
.sage-desktop.sage-desktop .sidebar-tree-matter:focus-within .sidebar-tree-dot{visibility:visible}
.sage-desktop.sage-desktop .sidebar-tree-matter-wrap:is(:hover,:focus-within,[data-menu-open="true"]) .sidebar-tree-matter{color:var(--sage-ink)}
.sage-desktop.sage-desktop .sidebar-divider{height:0;margin:0;padding:0;background:transparent;border:0;flex-shrink:0}
.sage-desktop.sage-desktop .sidebar-workspace-zone{margin-top:16px;flex:1 1 auto;min-height:0;overflow:hidden}
.sage-desktop.sage-desktop .sidebar-workspace-header{margin:0 0 4px;padding:0 4px 0 8px;flex-shrink:0}
.sage-desktop.sage-desktop .sidebar-workspace-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-bottom:8px}
.sage-desktop.sage-desktop .sidebar-nav-section{margin-top:16px}
.sage-desktop.sage-desktop .sidebar-group-label{margin:0 0 4px 8px}
.sage-desktop.sage-desktop .sidebar-content{padding:0 10px;display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
.sage-desktop.sage-desktop .sidebar-primary{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;padding-bottom:0}
.sage-desktop.sage-desktop .product-sidebar .sidebar-badge{margin-left:auto;background:transparent;border:0;padding:0;min-width:0;height:auto;font-size:var(--sage-fs-sm);font-variant-numeric:tabular-nums;color:var(--sage-faint)}
.sage-desktop.sage-desktop .sidebar-kbd{margin-left:auto;flex-shrink:0;white-space:nowrap;font-variant-numeric:tabular-nums}
.sage-desktop.sage-desktop .sidebar-bottom{height:56px;min-height:56px;flex:0 0 56px;border-top:1px solid var(--sage-divider-hairline);padding:0 10px;display:flex;align-items:center}
.sage-desktop.sage-desktop .account-root{width:100%;min-width:0}
.sage-desktop.sage-desktop .account-row{height:44px;min-height:44px;width:100%;min-width:0;padding:0 4px;gap:8px;border-radius:8px;display:flex;align-items:center}
.sage-desktop.sage-desktop .account-row > .sidebar-account-copy{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;overflow:hidden}
.sage-desktop.sage-desktop .account-row strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:18px}
.sage-desktop.sage-desktop .account-row small.sidebar-credits-num{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;line-height:16px;margin-top:0}
.sage-desktop.sage-desktop .account-row > svg{margin-left:auto;flex-shrink:0}
.sage-desktop.sage-desktop .product-sidebar .sidebar-collapse-btn{width:32px;height:32px;min-width:32px;min-height:32px;padding:0;border-radius:6px;flex:0 0 32px;-webkit-app-region:no-drag}
@media (min-width: 900px) {
.sage-desktop.sage-desktop .product-sidebar:is(:not(.collapsed):not(.is-stage-rail),.is-stage-sidebar-expanded) .sidebar-top{height:42px;min-height:42px;padding:0 10px;gap:0;display:flex;align-items:center;justify-content:space-between;-webkit-app-region:drag}
.sage-desktop.sage-desktop .product-sidebar:is(:not(.collapsed):not(.is-stage-rail),.is-stage-sidebar-expanded) .window-dots.sg-brand-row{width:76px;flex:0 0 76px;height:12px;margin-right:0}
.sage-desktop.sage-desktop .product-sidebar:is(:not(.collapsed):not(.is-stage-rail),.is-stage-sidebar-expanded) .sidebar-row{height:34px;min-height:34px;padding:0 8px;gap:8px;margin-bottom:4px;border-radius:8px;justify-content:flex-start}
.sage-desktop.sage-desktop .product-sidebar:is(:not(.collapsed):not(.is-stage-rail),.is-stage-sidebar-expanded) .sidebar-row.new-task{border:0;box-shadow:inset 0 0 0 1px var(--sage-border),var(--sage-shadow-card);height:34px;min-height:34px;padding:0 8px;gap:8px;margin-bottom:4px;border-radius:8px}
.sage-desktop.sage-desktop .product-sidebar:is(:not(.collapsed):not(.is-stage-rail),.is-stage-sidebar-expanded) .sidebar-row > span:not(.sidebar-badge){flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
}
@media (max-width: 899px) {
.sage-desktop.sage-desktop .product-sidebar.mobile-expanded .sidebar-top{height:42px;min-height:42px;padding:0 10px;gap:0;display:flex;align-items:center;justify-content:space-between;-webkit-app-region:drag}
.sage-desktop.sage-desktop .product-sidebar.mobile-expanded .window-dots.sg-brand-row{width:76px;flex:0 0 76px;height:12px;margin-right:0;display:flex}
.sage-desktop.sage-desktop .product-sidebar.mobile-expanded .sidebar-row{height:34px;min-height:34px;padding:0 8px;gap:8px;margin-bottom:4px;border-radius:8px;justify-content:flex-start;font-size:var(--sage-fs-body-sm)}
.sage-desktop.sage-desktop .product-sidebar.mobile-expanded .sidebar-row.new-task{border:0;box-shadow:inset 0 0 0 1px var(--sage-border),var(--sage-shadow-card)}
.sage-desktop.sage-desktop .product-sidebar.mobile-expanded .sidebar-row > span:not(.sidebar-badge){flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline}
.sage-desktop.sage-desktop .product-sidebar.mobile-expanded .account-row > .sidebar-account-copy{display:flex;flex-direction:column}
.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-workspace-zone,.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-subagent-list,.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .account-row > .sidebar-account-copy{display:none}
.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-nav-section{margin-top:8px;padding-top:8px;border-top:1px solid var(--sage-divider-hairline)}
.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-row{width:32px;height:32px;min-height:32px;padding:0;margin:0 auto 4px;gap:0;justify-content:center}
.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-bottom{padding:0 4px;justify-content:center}
.sage-desktop.sage-desktop .product-sidebar:not(.mobile-expanded) .account-row{width:32px;height:32px;min-height:32px;padding:0;margin:0 auto;gap:0;justify-content:center}
}
@media (max-width: 1199px) and (min-width: 900px) {
.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .sidebar-workspace-zone,.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .sidebar-subagent-list,.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .account-row > .sidebar-account-copy{display:none}
.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .sidebar-nav-section{margin-top:8px;padding-top:8px;border-top:1px solid var(--sage-divider-hairline)}
.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .sidebar-row{width:32px;height:32px;min-height:32px;padding:0;margin:0 auto 4px;gap:0;justify-content:center}
.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .sidebar-bottom{padding:0 4px;justify-content:center}
.sage-desktop.sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) .account-row{width:32px;height:32px;min-height:32px;padding:0;margin:0 auto;gap:0;justify-content:center}
}
.sage-desktop.sage-desktop .product-sidebar.is-stage-rail:not(.is-stage-sidebar-expanded) :is(.sidebar-workspace-zone,.sidebar-subagent-list,.account-row > .sidebar-account-copy){display:none}
.sage-desktop.sage-desktop .product-sidebar.is-stage-rail:not(.is-stage-sidebar-expanded) .sidebar-nav-section{margin-top:8px;padding-top:8px;border-top:1px solid var(--sage-divider-hairline)}
.sage-desktop.sage-desktop .product-sidebar.is-stage-rail:not(.is-stage-sidebar-expanded) .sidebar-row{width:32px;height:32px;min-height:32px;padding:0;margin:0 auto 4px;gap:0;justify-content:center}
.sage-desktop.sage-desktop .product-sidebar.is-stage-rail:not(.is-stage-sidebar-expanded) .sidebar-bottom{padding:0 4px;justify-content:center}
.sage-desktop.sage-desktop .product-sidebar.is-stage-rail:not(.is-stage-sidebar-expanded) .account-row{width:32px;height:32px;min-height:32px;padding:0;margin:0 auto;gap:0;justify-content:center}
@media (max-width: 520px) {
.sage-desktop.sage-desktop .sidebar-content{overflow:visible}
.sage-desktop.sage-desktop .sidebar-primary{overflow:visible}
.sage-desktop.sage-desktop .sidebar-workspace-zone{overflow:visible}
}
:root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"], [data-font-scale="x-large"]) .sage-desktop.sage-desktop .product-sidebar:is(:not(.collapsed):not(.is-stage-rail),.is-stage-sidebar-expanded) .sidebar-row{height:auto;min-height:36px}
:root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"], [data-font-scale="x-large"]) .sage-desktop :is(.sidebar-attention-header, .sidebar-tree-workspace, .sidebar-tree-matter, .sidebar-tree-more) { min-height: 36px; }
@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-attention { display: none; } }
`