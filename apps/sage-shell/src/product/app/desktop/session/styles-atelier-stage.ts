// Wave D3 (ADR-0723): Design System 3.0 Editorial Thread, 3-Breakpoint Dual-Stage & Execution Cards.
export const SAGE_ATELIER_STAGE_CSS: string = `
:root .sage-desktop .msg-user-pillow{border:0;background:transparent}
html[data-sage-style] .sage-desktop .user-message.msg-user-pillow>span,:root .sage-desktop .msg-user-pillow>span{max-width:82%;padding:12px 16px;border:0;border-radius:12px;background:var(--sage-raised);color:var(--sage-ink);line-height:1.55;box-shadow:none}
.sage-desktop .msg-assistant-editorial{width:100%;max-width:720px;margin-inline:auto;padding:0;border:0;border-radius:0;background:transparent;line-height:1.65;box-shadow:none;& .reply-body{max-width:720px;line-height:1.65}}
.sage-desktop{
:is(.thinking-trace-rail,.thinking-trace-body,.intake-dropzone-s3){color:var(--sage-muted);font-size:var(--sage-fs-sm);flex-direction:column}
.assistant-role-meta{font-size:var(--sage-fs-xs);font-weight:400;color:var(--sage-muted);line-height:1.35}
.assistant-time-meta,.subruns-lane-elapsed{font-size:var(--sage-fs-xs);color:var(--sage-faint);font-variant-numeric:tabular-nums;white-space:nowrap}
.assistant-time-meta{margin-left:auto}
.subruns-lane-elapsed{flex:none}
.thinking-trace-rail{display:flex;gap:4px;margin:4px 0 8px;padding-left:12px;border:0;border-left:2px solid var(--sage-divider);background:transparent}
.thinking-trace-summary{display:inline-flex;align-items:center;gap:8px;padding:2px 0;list-style:none;cursor:pointer;font-size:var(--sage-fs-sm);line-height:1.45;color:var(--sage-muted);&::-webkit-details-marker{display:none}&:hover{color:var(--sage-ink)}}
.thinking-trace-body{display:flex;gap:4px;padding-top:6px;transition:transform 200ms ease-out}
.scroll-to-latest-btn{position:static;display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:4px 14px;border:1px solid var(--sage-s4-border);border-radius:999px;background:var(--sage-s4);color:var(--sage-ink);font-size:var(--sage-fs-sm);font-weight:500;box-shadow:var(--sage-shadow);transition:border-color var(--spring-pill),background-color var(--spring-pill),transform var(--tactile-press);&:hover:not(:disabled){border-color:var(--sage-brand-border);background:var(--sage-raised)}}
.stage-rail-expand-btn,.artifact-stage-close-btn{width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;color:var(--sage-muted);flex-shrink:0;&:hover:not(:disabled){background:var(--sage-overlay);color:var(--sage-ink)}}
.stage-rail-expand-btn{-webkit-app-region:no-drag}
.artifact-trigger-card{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);color:var(--sage-ink);min-width:0;transition:border-color var(--spring-pill);&:hover{border-color:var(--sage-brand-border)}}
.artifact-trigger-main,.artifact-stage-title{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.artifact-trigger-title,.artifact-stage-title strong{font-size:var(--sage-fs-body-sm);font-weight:600;color:var(--sage-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.artifact-trigger-summary,.companion-browser-url{font-size:var(--sage-fs-sm);color:var(--sage-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.artifact-stage-title :is(span,small){font-size:var(--sage-fs-xs);color:var(--sage-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.artifact-trigger-cta,.artifact-stage-back-btn,.plan-add-step-tonal,.intake-topbar-toggle{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:4px 10px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-sm);font-weight:500;white-space:nowrap;flex:none;&:hover:not(:disabled){background:var(--sage-overlay)}}
.artifact-trigger-cta{transition:background-color var(--spring-pill),color var(--spring-pill),transform var(--tactile-press);&:hover:not(:disabled){color:var(--sage-brand)}}
.plan-add-step-tonal{min-height:32px;padding:4px 12px;font-size:var(--sage-fs-body-sm)}
.intake-topbar-toggle{font-size:var(--sage-fs-xs);color:var(--sage-muted);&:hover:not(:disabled){color:var(--sage-ink)}}
.artifact-stage-topbar{height:48px;flex:0 0 48px;padding:0 16px;display:flex;gap:10px;background:var(--sage-surface)}
.artifact-stage-back-btn{display:none}
.artifact-stage-actions{display:inline-flex;align-items:center;gap:6px;flex:none}
.artifact-stage-body{flex:1;min-height:0;overflow-y:auto;padding:16px 20px;display:flex;flex-direction:column;gap:12px;overscroll-behavior:contain;& .companion-browser-panel{border:0;background:transparent;padding:0}}
.companion-browser-stage-bar{display:flex;align-items:center;gap:10px;min-height:36px;padding:6px 12px;border:0;border-radius:10px;background:var(--sage-raised);min-width:0}
.companion-browser-url{flex:1;min-width:0;font-variant-numeric:tabular-nums}
.companion-browser-takeover-cta,.action-dock-approve-btn,.plan-approve-primary{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:6px 16px;border:0;border-radius:8px;background:var(--sage-primary);color:var(--sage-primary-text);font-size:var(--sage-fs-body-sm);font-weight:500;white-space:nowrap;flex:none;&:hover:not(:disabled){background:color-mix(in oklab,var(--sage-primary) 88%,var(--sage-primary-text));color:var(--sage-primary-text)}}
.companion-browser-takeover-cta{min-height:30px;padding:4px 12px;font-size:var(--sage-fs-sm)}
:is(.companion-browser-takeover-cta,.action-dock-approve-btn,.plan-approve-primary,.plan-add-step-tonal):disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}
.action-dock-impact-well,.intake-slot-s3,.side-chat-quote-s3{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:0;border-radius:10px;background:var(--sage-raised)}
.intake-slot-s3{gap:8px;padding:12px}
.side-chat-quote-s3{margin:0;font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.action-dock-risk-confirm{display:flex;align-items:center;gap:8px;padding:8px 10px;border:0;border-radius:8px;background:var(--sage-raised);font-size:var(--sage-fs-sm);color:var(--sage-ink);cursor:pointer;& input[type="checkbox"]{accent-color:var(--sage-brand);flex:none}}
.plan-card-atelier{gap:12px;padding:16px 18px;border:1px solid var(--sage-border);border-radius:14px;background:var(--sage-surface);box-shadow:none}
.plan-step-atelier-row,.subruns-lane-row{display:flex;align-items:center;gap:10px;padding:8px 0;border:0;border-bottom:1px solid var(--sage-border);border-radius:0;background:transparent;min-width:0;&:last-child{border-bottom:0}}
.plan-step-atelier-row{justify-content:space-between;min-height:44px}
.subruns-lane-row{min-height:40px}
.intake-dropzone-s3{display:flex;align-items:center;justify-content:center;gap:6px;padding:16px;border:1px dashed var(--sage-border);border-radius:10px;background:var(--sage-raised);text-align:center}
.coverage-permission-bar,.first-connect-return-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-sm)}
.first-connect-return-bar{padding:8px 14px;border-radius:10px;color:var(--sage-ink)}
.subruns-atelier-lanes{border:0;background:transparent}
.subruns-lane-bar{flex:1 1 80px;min-width:60px;height:4px;border-radius:999px;background:var(--sage-raised);overflow:hidden}
.subruns-lane-fill{display:block;height:100%;border-radius:999px;background:var(--sage-brand);transition:width var(--spring-stage)}
.subruns-lane-row[data-status="completed"] .subruns-lane-fill{background:var(--sage-success)}
.subruns-lane-row[data-status="failed"] .subruns-lane-fill{background:var(--sage-danger)}
}
:is(html[data-sage-style] .sage-desktop .home-page .home-composer,:root .sage-desktop) .composer-atelier-island{background:var(--sage-s4);border:1px solid var(--sage-s4-border);border-radius:16px;box-shadow:var(--sage-shadow);padding:12px 14px 10px;transition:border-color var(--spring-pill),box-shadow var(--spring-pill);&:focus-within{border-color:var(--sage-brand);box-shadow:0 0 0 1px color-mix(in oklab,var(--sage-brand) 38%,transparent),var(--sage-shadow)}}
:is(html[data-sage-style],:root) .sage-desktop .composer-send-circle{width:32px;height:32px;padding:0;border:0;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;background:var(--sage-primary);color:var(--sage-primary-text);flex:none;transition:background-color var(--spring-pill),transform var(--tactile-press);&:hover:not(:disabled){background:color-mix(in oklab,var(--sage-primary) 88%,var(--sage-primary-text));color:var(--sage-primary-text)}&:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}}
:root .sage-desktop .action-dock-levitating{background:var(--sage-s4);border:1px solid var(--sage-s4-border);border-left-width:3px;border-left-style:solid;border-left-color:var(--sage-brand);border-radius:16px;padding:14px 16px;box-shadow:var(--sage-shadow);backdrop-filter:none;transition:transform 260ms cubic-bezier(0.22,1,0.36,1),border-color var(--spring-pill)}
:root .sage-desktop .action-dock-levitating[data-tone="warning"]{border-left-color:var(--sage-warning)}
:root .sage-desktop .action-dock-levitating[data-tone="danger"]{border-left-color:var(--sage-danger)}
:root .sage-desktop.sage-desktop .first-connect-atelier-card{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:14px 16px;border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);box-shadow:none}
:root .sage-desktop .side-chat-atelier-drawer{width:min(400px,100vw);border:0;border-left:1px solid var(--sage-border);border-radius:0;background:var(--sage-canvas);box-shadow:var(--sage-shadow);backdrop-filter:none}
:root .sage-desktop.sage-desktop .offline-atelier-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;background:var(--sage-warning-soft);color:var(--sage-ink);font-size:var(--sage-fs-sm)}
.sage-desktop.is-stage-open{
.product-sidebar.is-stage-rail{
transition:width var(--spring-stage),flex-basis var(--spring-stage);
&:not(.is-stage-sidebar-expanded){
width:52px;flex:0 0 52px;background:var(--sage-sidebar);border-right:1px solid var(--sage-divider-hairline);
.sidebar-top{padding:0 8px;justify-content:center}
.sidebar-content{padding:4px 4px 8px}
.sidebar-row{justify-content:center;font-size:0;gap:0;padding:0;& svg{margin:0 auto}}
:is(.window-dots,.sg-brand-row,.sidebar-badge,.sidebar-kbd,.sidebar-label,.sidebar-group-label,.sidebar-attention,.sidebar-tree-matter,.sidebar-tree-group,.sidebar-tree-section,.account-row>span:not(.avatar),.account-row>svg){display:none}
.account-row{justify-content:center;padding:0 4px}
}
&.is-stage-sidebar-expanded{width:256px;flex:0 0 256px}
}
&[data-macos-traffic-lights="true"] .product-sidebar.is-stage-rail:not(.is-stage-sidebar-expanded) .sidebar-top{height:auto;min-height:0;padding:40px 8px 8px;justify-content:center}
&:has(.product-sidebar.is-stage-sidebar-expanded) .session-page.is-stage-open .artifact-stage-pane{flex:0 1 636px;width:min(636px,56%);min-width:360px}
&:has(.product-sidebar.is-stage-sidebar-expanded) .home-page:has(.session-page.is-stage-open) .home-composer.home-composer--session{width:min(500px,calc(100% - 684px));max-width:calc(100% - 660px);margin:0 auto 16px 24px}
}
.sage-desktop .session-page.is-stage-open{
.session-layout{display:flex;flex:1;min-width:0;min-height:0;overflow:hidden}
.session-main{flex:1;min-width:0;overflow:hidden;transition:flex-basis var(--spring-stage),width var(--spring-stage)}
.artifact-rail{display:none}
.message-scroll{width:100%;padding:20px 20px 16px}
.conversation-tail{width:100%;padding-inline:20px}
.artifact-stage-pane{flex:0 0 840px;width:840px;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--sage-canvas);border:0;border-left:1px solid var(--sage-border);overflow:hidden;transition:width var(--spring-stage),flex-basis var(--spring-stage),transform var(--spring-stage)}
}
.sage-desktop:is(.product-window,[data-content-width]) .home-page:has(.session-page.is-stage-open) .home-composer.home-composer--session{width:min(500px,calc(100% - 888px));max-width:calc(100% - 864px);margin:0 auto 16px 24px;transition:width var(--spring-stage),margin var(--spring-stage)}
@starting-style{.sage-desktop .thinking-trace-rail[open] .thinking-trace-body{transform:translateY(-4px)}.sage-desktop .action-dock-levitating{transform:translateY(10px)}.sage-desktop .session-page.is-stage-open .artifact-stage-pane{transform:translateX(16px)}}
@media (max-width:1199px) and (min-width:900px){
.sage-desktop .session-page.is-stage-open{.artifact-stage-pane{flex:0 0 560px;width:560px}.message-scroll{padding:16px 16px 12px}}
.sage-desktop.is-stage-open:has(.product-sidebar.is-stage-sidebar-expanded) .session-page.is-stage-open .artifact-stage-pane{flex:0 1 420px;width:min(420px,50%);min-width:320px}
.sage-desktop:is(.product-window,[data-content-width]) .home-page:has(.session-page.is-stage-open) .home-composer.home-composer--session{width:calc(100% - 592px);max-width:calc(100% - 584px);margin:0 auto 16px 16px}
}
@media (max-width:899px){
.sage-desktop.is-stage-open .product-sidebar.is-stage-rail.is-stage-sidebar-expanded{.sidebar-row{justify-content:flex-start;font-size:var(--sage-fs-body);gap:12px;padding:0 12px}:is(.sg-brand-row,.sidebar-label,.sidebar-tree-matter,.sidebar-tree-section){display:flex}:is(.sidebar-tree-group,.account-row>span:not(.avatar),.account-row>svg){display:block}.account-row{justify-content:flex-start;padding:0 8px}}
.sage-desktop .session-page.is-stage-open{.session-main{display:none}.artifact-stage-pane{flex:1;width:100%;min-width:0;border-left:0}.artifact-stage-back-btn{display:inline-flex}}
.sage-desktop:is(.product-window,[data-content-width]) .home-page:has(.session-page.is-stage-open) .home-composer.home-composer--session{display:none}
.sage-desktop[data-macos-traffic-lights="true"] .session-page.is-stage-open .session-header{padding-left:36px}
}
@media (prefers-reduced-motion:reduce){.sage-desktop :is(.thinking-trace-body,.scroll-to-latest-btn,.artifact-trigger-card,.artifact-trigger-cta,.artifact-stage-pane,.product-sidebar.is-stage-rail,.session-page.is-stage-open .session-main,.home-composer--session,.composer-atelier-island,.composer-send-circle,.action-dock-levitating,.subruns-lane-fill){transition:none;animation:none}}
`
