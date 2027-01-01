// Wave D3/D4 (ADR-0723): Design System 3.0 Editorial Thread, Dual-Stage, Workbenches, Multimodal & Composer 10-State CSS.
export const SAGE_ATELIER_STAGE_CSS: string = `
:root .sage-desktop .msg-user-pillow{border:0;background:transparent}
html[data-sage-style] .sage-desktop .user-message.msg-user-pillow>span,:root .sage-desktop .msg-user-pillow>span{max-width:82%;padding:12px 16px;border:0;border-radius:12px;background:var(--sage-raised);color:var(--sage-ink);line-height:1.55;box-shadow:none}
.sage-desktop .msg-assistant-editorial{width:100%;max-width:680px;margin-inline:auto;padding:0;border:0;border-radius:0;background:transparent;line-height:1.72;box-shadow:none;& .reply-body{font-size:var(--sage-fs-body);font-weight:400;max-width:680px;line-height:1.72;& h2{margin-top:24px;margin-bottom:8px}& h3{margin-top:16px;margin-bottom:8px}& :is(p,ul,ol){margin-top:0;margin-bottom:12px}& :is(pre,table,.stream-table-frame,.mm-chart-card,.mm-table-card,.mm-code-s3)+*{margin-top:12px}& > :last-child{margin-bottom:0}}& :is(strong,b,h1,h2,h3,h4,h5,h6,th){font-weight:600}}
.sage-desktop{
.mm-chart-card{font-variant-numeric:tabular-nums}
.thinking-trace-rail,.thinking-trace-body,.intake-dropzone-s3{color:var(--sage-muted);font-size:var(--sage-fs-sm);flex-flow:column}
.assistant-role-meta{font-weight:400;line-height:1.35}
.assistant-time-meta,.subruns-lane-elapsed,.composer-newline-hint{font-size:var(--sage-fs-xs);color:var(--sage-faint);white-space:nowrap}
.thinking-trace-rail{display:flex;gap:4px;margin:8px 0;padding-left:12px;border:0;border-left:2px solid var(--sage-divider);background:transparent}
.thinking-trace-summary{display:inline-flex;align-items:center;gap:8px;margin:0;padding:4px 0;list-style:none;cursor:pointer;font-size:var(--sage-fs-sm);line-height:1.45;color:var(--sage-muted);&::-webkit-details-marker{display:none}&:hover{color:var(--sage-ink)}}
p.thinking-trace-summary.unified-turn-trace-pill{margin:8px 0}
.thinking-trace-body{display:flex;gap:4px;margin:0;padding-top:8px;transition:transform 200ms ease-out}
.reasoning-block{margin:4px 0 8px}
.session-scroll-bottom-row{margin:-36px 0 8px;padding:4px 12px}
.scroll-to-latest-btn{position:static;display:inline-flex;align-items:center;margin:0;gap:4px;min-height:32px;padding:4px 12px;border:1px solid var(--sage-s4-border);border-radius:999px;background:var(--sage-s4);color:var(--sage-ink);font-size:var(--sage-fs-sm);font-weight:500;box-shadow:var(--sage-shadow);transition:border-color var(--spring-pill),background var(--spring-pill),transform var(--tactile-press);&:hover:not(:disabled){border-color:var(--sage-brand-border);background:var(--sage-raised)}}
.stage-rail-expand-btn,.artifact-stage-close-btn,.mm-visual-slider-handle{width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;color:var(--sage-muted);flex-shrink:0}
.stage-rail-expand-btn,.artifact-stage-close-btn{border-radius:6px;&:hover:not(:disabled){background:var(--sage-overlay);color:var(--sage-ink)}}
.stage-rail-expand-btn{-webkit-app-region:no-drag}
.artifact-trigger-card{display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 16px;border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);color:var(--sage-ink);min-width:0;transition:border-color var(--spring-pill);&:hover{border-color:var(--sage-brand-border)}}
.artifact-trigger-main,.artifact-stage-title{flex:1;min-width:0;display:flex;flex-flow:column;gap:2px}
.artifact-stage-title :is(span,small){font-size:var(--sage-fs-xs);color:var(--sage-muted)}
.artifact-trigger-cta,.artifact-stage-back-btn,.plan-add-step-tonal,.intake-topbar-toggle{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:4px 10px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-sm);font-weight:500;white-space:nowrap;flex:none;&:hover:not(:disabled){background:var(--sage-overlay)}}
.artifact-trigger-cta,.mm-clarify-chip{transition:background var(--spring-pill),color var(--spring-pill),transform var(--tactile-press)}
.artifact-trigger-cta:hover:not(:disabled){color:var(--sage-brand)}
.plan-add-step-tonal{min-height:32px;padding:4px 12px;font-size:var(--sage-fs-body-sm)}
.intake-topbar-toggle{font-size:var(--sage-fs-xs);color:var(--sage-muted);&:hover:not(:disabled){color:var(--sage-ink)}}
.artifact-stage-topbar{height:48px;flex:0 0 48px;padding:0 16px;display:flex;gap:10px;background:var(--sage-surface)}
.artifact-stage-back-btn{display:none}
.artifact-stage-actions{display:inline-flex;align-items:center;gap:6px;flex:none}
.artifact-stage-body{flex:1;min-height:0;overflow-y:auto;padding:16px 20px;display:flex;flex-flow:column;gap:12px;overscroll-behavior:contain;& .companion-browser-panel{border:0;background:transparent;padding:0}& .commerce-metrics{gap:10px}& .commerce-metric{border:0;border-radius:8px;background:var(--sage-raised);padding:12px}& .market-insights-layout{grid-template-columns:minmax(0,480px) minmax(0,360px);gap:16px}& .market-ref-card{border:0;background:var(--sage-raised)}}
.companion-browser-stage-bar{display:flex;align-items:center;gap:10px;min-height:36px;padding:6px 12px;border:0;border-radius:10px;background:var(--sage-raised);min-width:0}
.companion-browser-url{flex:1;min-width:0}
.companion-browser-takeover-cta,.action-dock-approve-btn,.plan-approve-primary,.composer-stop-pill{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:6px 16px;border:0;border-radius:8px;background:var(--sage-primary);color:var(--sage-primary-text);font-size:var(--sage-fs-body-sm);font-weight:500;white-space:nowrap;flex:none;&:hover:not(:disabled){background:color-mix(in oklab,var(--sage-primary) 88%,var(--sage-primary-text));color:var(--sage-primary-text)}}
.companion-browser-takeover-cta{min-height:30px;padding:4px 12px;font-size:var(--sage-fs-sm)}
.composer-stop-pill{height:32px;min-height:32px;padding:0 12px;border-radius:999px;font-size:var(--sage-fs-sm);transition:background var(--spring-pill),transform var(--tactile-press)}
.companion-browser-takeover-cta:disabled,.action-dock-approve-btn:disabled,.plan-approve-primary:disabled,.plan-add-step-tonal:disabled,.composer-stop-pill:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}
.action-dock-impact-well,.intake-slot-s3,.side-chat-quote-s3,.det-calc-supplement-s3,.voucher-finance-well{display:flex;flex-flow:column;gap:4px;padding:10px 12px;border:0;border-radius:10px;background:var(--sage-raised)}
.det-calc-supplement-s3,.voucher-finance-well{gap:8px;border-radius:8px}
.intake-slot-s3{gap:8px;padding:12px}
.side-chat-quote-s3{margin:0;font-size:var(--sage-fs-sm)}
.action-dock-risk-confirm{display:flex;align-items:center;gap:8px;padding:8px 10px;border:0;border-radius:8px;background:var(--sage-raised);font-size:var(--sage-fs-sm);color:var(--sage-ink);cursor:pointer;& input[type="checkbox"]{accent-color:var(--sage-brand);flex:none}}
.plan-card-atelier{gap:12px;padding:16px 18px;border:1px solid var(--sage-border);border-radius:14px;background:var(--sage-surface);box-shadow:none}
.plan-step-atelier-row,.subruns-lane-row{display:flex;align-items:center;gap:10px;padding:8px 0;border:0;border-bottom:1px solid var(--sage-border);border-radius:0;background:transparent;min-width:0;&:last-child{border-bottom:0}}
.plan-step-atelier-row{justify-content:space-between;min-height:44px}
.subruns-lane-row{min-height:40px}
.intake-dropzone-s3{display:flex;align-items:center;justify-content:center;gap:6px;padding:16px;border:1px dashed var(--sage-border);border-radius:10px;background:var(--sage-raised);text-align:center}
.coverage-permission-bar,.first-connect-return-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-sm)}
.first-connect-return-bar{padding:8px 14px;border-radius:10px;color:var(--sage-ink)}
.subruns-atelier-lanes{border:0;background:transparent}
.subruns-lane-bar,.mm-bar-track{height:4px;border-radius:999px;background:var(--sage-raised);overflow:hidden}
.subruns-lane-bar{flex:1 1 80px;min-width:60px}
.subruns-lane-fill,.mm-bar-fill{display:block;height:100%;border-radius:999px;transition:width var(--spring-stage)}
.mm-bar-fill{background:var(--sage-d2)}
.subruns-lane-row[data-status="completed"] .subruns-lane-fill{background:var(--sage-success)}
.subruns-lane-row[data-status="failed"] .subruns-lane-fill{background:var(--sage-danger)}
.workbench-thread-entry,.det-calc-field,.mm-clarify-field,.mm-visual-list,.content-review-diff,.composer-paste-item{display:flex;flex-flow:column;gap:8px;min-width:0}
.det-calc-field,.content-review-diff,.composer-paste-item{gap:4px}
.composer-paste-item{max-width:100%}
.det-calc-hero{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px 12px}
.det-calc-hero-val{font-size:calc(var(--sage-fs-page) + 4px);font-weight:600;line-height:1.2;color:var(--sage-ink)}
.det-calc-supplement-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.sentiment-relay-seals,.mm-clarify-chips,.composer-paste-strip{display:flex;flex-wrap:wrap;align-items:center;gap:6px;border:0}
.composer-paste-strip{padding-bottom:6px}
.commerce-metric-value{font-size:calc(var(--sage-fs-display) - 2px)}
.market-ref-card[data-active="true"]{background:var(--sage-raised);border-left:2px solid var(--sage-warning)}
.content-review-diff-del,.content-review-diff-add{border:0;border-radius:6px;padding:4px 8px}
.voucher-card-s2,.mm-chart-card,.mm-table-card,.mm-visual-stage,.mm-clarify-card,.mm-draft-card{border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);padding:14px 16px;display:flex;flex-flow:column;gap:10px;min-width:0}
.voucher-finance-well.ds1-num{font-size:var(--sage-fs-page);font-weight:600;color:var(--sage-ink)}
.mm-chart-head,.mm-inline-row,.mm-relay-hairline,.mm-code-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
.mm-inline-row,.mm-relay-hairline{justify-content:flex-start}
.mm-chart-canvas,.mm-visual-canvas,.mm-visual-slider{position:relative;min-width:0}
.mm-chart-svg{display:block;width:100%;height:auto;overflow:visible}
.mm-chart-tooltip,.mm-footnote-popover{z-index:20;padding:8px 10px;border:1px solid var(--sage-s4-border);border-radius:8px;background:var(--sage-s4);color:var(--sage-ink);font-size:var(--sage-fs-xs);line-height:1.45;box-shadow:var(--sage-shadow)}
.mm-chart-tooltip{position:absolute;pointer-events:none;white-space:nowrap}
.mm-table-wrap{overflow:auto;border:0;border-radius:8px}
.mm-table{width:100%;border-collapse:collapse;font-size:var(--sage-fs-sm);& thead th{position:sticky;top:0;z-index:1;border:0;background:var(--sage-raised);color:var(--sage-muted);font-weight:500;text-align:left;padding:8px 10px;white-space:nowrap}& tbody td{padding:8px 10px;border-bottom:1px solid var(--sage-divider-hairline);color:var(--sage-ink)}& tbody tr:last-child td{border-bottom:0}}
.mm-table-sort-btn,.composer-paste-toggle,.composer-paste-remove,.md-link-button,.md-copy-btn{display:inline-flex;align-items:center;gap:4px;padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer}
.mm-table-sort-btn:hover,.composer-paste-remove:hover{color:var(--sage-ink)}
.mm-table-filter,.mm-code-s3,.mm-tool-detail,.mm-file-capsule,.mm-draft-textarea,.composer-paste-preview,.composer-paste-chip,.mm-tool-pill,.mm-visual-item{border:0;background:var(--sage-raised);border-radius:8px;color:var(--sage-ink)}
.mm-table-filter{height:28px;min-width:120px;padding:0 10px;font-size:var(--sage-fs-xs);&::placeholder{color:var(--sage-muted)}}
.mm-bar-track{display:inline-block;width:64px;vertical-align:middle;margin-left:6px}
.mm-code-s3,.mm-visual-slider{overflow:hidden;min-width:0}
.mm-code-s3{border-radius:10px;& :is(.hljs-keyword,.hljs-selector-tag,.hljs-type){color:var(--sage-tag-text)}}
.mm-code-header{padding:6px 12px;border-bottom:1px solid var(--sage-divider-hairline)}
.mm-code-lang,.mm-tool-label{font-weight:500}
.mm-code-lang{text-transform:none}
.mm-code-body{display:flex;overflow-x:auto;padding:10px 12px;font-size:var(--sage-fs-sm);line-height:1.55;& pre{margin:0}}
.mm-code-gutter{display:flex;flex-flow:column;padding-right:12px;border-right:1px solid var(--sage-divider-hairline);margin-right:12px;color:var(--sage-faint);text-align:right;user-select:none;flex:none}
.mm-footnote-wrap{position:relative;display:inline-block;vertical-align:baseline}
.mm-footnote-sup{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;margin-inline:2px;border:0;border-radius:999px;background:var(--sage-raised);color:var(--sage-tag-text);font-size:var(--sage-fs-xs);font-weight:500;line-height:1;vertical-align:super;cursor:pointer;&:hover{background:var(--sage-brand-soft)}}
.mm-footnote-popover{position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);width:min(280px,calc(100vw - 32px));display:flex;flex-flow:column;gap:4px;white-space:normal}
.mm-tool-wrap{display:inline-flex;flex-flow:column;align-items:flex-start;gap:4px;max-width:100%}
.mm-tool-pill,.mm-file-capsule,.mm-visual-item{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;font-size:var(--sage-fs-sm);min-width:0;max-width:100%}
.mm-tool-pill{min-height:28px;padding:4px 10px;border-radius:999px;cursor:pointer;transition:background var(--spring-pill);&:hover{background:var(--sage-overlay)}}
.mm-tool-detail,.composer-paste-preview{padding:8px 12px;color:var(--sage-muted);font-size:var(--sage-fs-xs);line-height:1.5;max-width:100%;overflow-wrap:anywhere}
.mm-visual-box{cursor:pointer;transition:stroke-width var(--spring-pill);&[data-active="true"] rect{stroke-width:2.5}}
.mm-visual-item{display:flex;padding:8px 10px;cursor:pointer;transition:background var(--spring-pill);&[data-active="true"]{background:var(--sage-overlay);box-shadow:inset 2px 0 0 var(--sage-brand)}}
.mm-visual-slider-handle{padding:0;border:1px solid var(--sage-s4-border);border-radius:999px;background:var(--sage-s4);color:var(--sage-ink);box-shadow:var(--sage-shadow);cursor:ew-resize}
.mm-clarify-chip.is-selected{background:var(--sage-primary);color:var(--sage-primary-text)}
.mm-draft-textarea{width:100%;min-height:120px;padding:10px 12px;font:inherit;font-size:var(--sage-fs-body-sm);line-height:1.65;resize:vertical}
.mm-relay-hairline{padding:8px 0;border-block:1px solid var(--sage-divider-hairline)}
.mm-relay-dot{width:8px;height:8px;border-radius:999px;background:var(--sage-brand);&[data-seal-domain="1"]{background:var(--sage-d1)}&[data-seal-domain="2"]{background:var(--sage-d2)}&[data-seal-domain="3"]{background:var(--sage-d3)}&[data-seal-domain="4"]{background:var(--sage-d4)}&[data-seal-domain="5"]{background:var(--sage-d5)}&[data-seal-domain="6"]{background:var(--sage-d6)}}
.composer-paste-chip{display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:2px 8px;border-radius:6px;font-size:var(--sage-fs-xs);transition:background var(--spring-pill)}
.composer-paste-toggle,.composer-paste-remove{transition:color var(--spring-pill)}
.composer-paste-remove{color:var(--sage-faint)}
.composer-paste-preview{margin:0;max-height:160px;overflow:auto;white-space:pre-wrap}
.composer-drop-overlay{position:absolute;inset:0;z-index:12;display:flex;align-items:center;justify-content:center;border:1px dashed var(--sage-brand);border-radius:12px;background:color-mix(in oklab,var(--sage-brand-soft) 88%,transparent);color:var(--sage-ink);font-size:var(--sage-fs-sm);font-weight:500;pointer-events:none;transition:background var(--spring-pill)}
.composer-plan-toggle--quiet{color:var(--sage-faint);background:transparent;border:0;transition:color var(--spring-pill),background var(--spring-pill);&:hover:not(:disabled){color:var(--sage-ink);background:var(--sage-raised)}}
[data-copy-state="copied"]{transition:color var(--spring-pill)}
}
.sage-desktop .md-table-wrap th{white-space:nowrap}
.sage-desktop .md-table-wrap td{min-width:96px;line-height:1.55}
.sage-desktop .md-table-wrap td:first-child{min-width:108px;font-weight:500}
html:root .sage-desktop.sage-desktop :is(.text-button,.md-copy-btn,.artifact-trigger-cta,.icon-button)[data-copy-state="copied"],html:root .sage-desktop.sage-desktop :is(.text-button,.md-copy-btn,.artifact-trigger-cta,.icon-button)[data-copy-state="copied"]:hover:not(:disabled),html:root .sage-desktop.sage-desktop :is(.text-button,.md-copy-btn,.artifact-trigger-cta,.icon-button)[data-copy-state="copied"]:focus-visible{color:var(--sage-success)}
:is(html[data-sage-style] .sage-desktop .home-page .home-composer,:root .sage-desktop) .composer-atelier-island{position:relative;background:var(--sage-s4);border:1px solid var(--sage-s4-border);border-radius:16px;box-shadow:var(--sage-shadow);padding:12px 14px 10px;transition:border-color var(--spring-pill),box-shadow var(--spring-pill);&:focus-within{border-color:var(--sage-brand);box-shadow:0 0 0 1px color-mix(in oklab,var(--sage-brand) 38%,transparent),var(--sage-shadow)}}
:is(html[data-sage-style],:root) .sage-desktop .composer-send-circle{width:32px;height:32px;padding:0;border:0;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;background:var(--sage-primary);color:var(--sage-primary-text);flex:none;transition:background var(--spring-pill),transform var(--tactile-press);&:hover:not(:disabled){background:color-mix(in oklab,var(--sage-primary) 88%,var(--sage-primary-text));color:var(--sage-primary-text)}&:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}}
:root .sage-desktop .action-dock-levitating{background:var(--sage-s4);border:1px solid var(--sage-s4-border);border-left-width:3px;border-left-style:solid;border-left-color:var(--sage-brand);border-radius:16px;margin:8px 0;padding:12px 16px;box-shadow:var(--sage-shadow);backdrop-filter:none;transition:transform 260ms cubic-bezier(0.22,1,0.36,1),border-color var(--spring-pill)}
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
.window-dots,.sg-brand-row,.sidebar-badge,.sidebar-kbd,.sidebar-label,.sidebar-group-label,.sidebar-attention,.sidebar-tree-matter,.sidebar-tree-group,.sidebar-tree-section,.account-row>span:not(.avatar),.account-row>svg{display:none}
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
.artifact-stage-pane{flex:0 0 840px;width:840px;min-width:0;min-height:0;display:flex;flex-flow:column;background:var(--sage-canvas);border:0;border-left:1px solid var(--sage-border);overflow:hidden;transition:width var(--spring-stage),flex-basis var(--spring-stage),transform var(--spring-stage)}
}
.sage-desktop:is(.product-window,[data-content-width]) .home-page:has(.session-page.is-stage-open) .home-composer.home-composer--session{width:min(500px,calc(100% - 888px));max-width:calc(100% - 864px);margin:0 auto 16px 24px;transition:width var(--spring-stage),margin var(--spring-stage);@media (max-width:1199px) and (min-width:900px){width:calc(100% - 592px);max-width:calc(100% - 584px);margin:0 auto 16px 16px}@media (max-width:899px){display:none}}
@starting-style{.sage-desktop .thinking-trace-rail[open] .thinking-trace-body{transform:translateY(-4px)}.sage-desktop .action-dock-levitating{transform:translateY(8px)}.sage-desktop .session-page.is-stage-open .artifact-stage-pane{transform:translateX(16px)}}
@media (max-width:1199px){.sage-desktop .artifact-stage-body .market-insights-layout{grid-template-columns:minmax(0,1fr)}}
@media (max-width:1199px) and (min-width:900px){
.sage-desktop .session-page.is-stage-open{.artifact-stage-pane{flex:0 0 560px;width:560px}.message-scroll{padding:16px 16px 12px}}
.sage-desktop.is-stage-open:has(.product-sidebar.is-stage-sidebar-expanded) .session-page.is-stage-open .artifact-stage-pane{flex:0 1 420px;width:min(420px,50%);min-width:320px}
}
@media (max-width:899px){
.sage-desktop.is-stage-open .product-sidebar.is-stage-rail.is-stage-sidebar-expanded{.sidebar-row{justify-content:flex-start;font-size:var(--sage-fs-body);gap:12px;padding:0 12px}.sg-brand-row,.sidebar-label,.sidebar-tree-matter,.sidebar-tree-section{display:flex}.sidebar-tree-group,.account-row>span:not(.avatar),.account-row>svg{display:block}.account-row{justify-content:flex-start;padding:0 8px}}
.sage-desktop .session-page.is-stage-open{.session-main{display:none}.artifact-stage-pane{flex:1;width:100%;min-width:0;border-left:0}.artifact-stage-back-btn{display:inline-flex}}
.sage-desktop[data-macos-traffic-lights="true"] .session-page.is-stage-open .session-header{padding-left:36px}
}
@media (prefers-reduced-motion:reduce){.sage-desktop :is(.thinking-trace-body,.scroll-to-latest-btn,.artifact-trigger-card,.artifact-trigger-cta,.artifact-stage-pane,.product-sidebar.is-stage-rail,.session-page.is-stage-open .session-main,.home-composer--session,.composer-atelier-island,.composer-send-circle,.action-dock-levitating,.subruns-lane-fill,.mm-bar-fill,.mm-tool-pill,.mm-visual-box,.mm-visual-item,.mm-clarify-chip,.composer-paste-chip,.composer-paste-toggle,.composer-paste-remove,.composer-drop-overlay,.composer-plan-toggle--quiet,.composer-stop-pill,.dsh-compaction-trigger,.dsh-permission-badge,.dsh-queued-btn,.dsh-multimodal-restore-btn,[data-copy-state]){transition:none;animation:none}}
/* Wave D5 (ADR-0725): DSH 5 native runtime closures — zero gradients, WCAG >= 4.5:1, disabled opacity 1 */
.sage-desktop{
.dsh-compaction-divider{display:flex;flex-flow:column;align-items:center;gap:8px;width:100%;max-width:680px;margin:8px auto 12px}
.dsh-compaction-trigger{padding:4px 10px;border:0;border-radius:6px;background:transparent;color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:500;line-height:1.4;cursor:pointer;transition:background var(--spring-pill),color var(--spring-pill);&:hover{background:var(--sage-raised);color:var(--sage-ink)}}
.dsh-compaction-panel{width:100%;padding:10px 14px;border:1px solid var(--sage-border);border-radius:10px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-xs);line-height:1.55;& ul{margin:0;padding-left:18px;display:flex;flex-flow:column;gap:4px}}
.dsh-flighty-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;padding:6px 10px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-xs);line-height:1.4}
.dsh-flighty-metrics{font-weight:600;font-variant-numeric:tabular-nums;color:var(--sage-ink)}
.dsh-flighty-reassure{margin-left:auto;color:var(--sage-muted);white-space:nowrap}
.dsh-runtime-bar{display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.dsh-runtime-summary{font-size:var(--sage-fs-xs);color:var(--sage-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.dsh-permission-wrap{position:relative;display:inline-flex;align-items:center}
.dsh-permission-badge{display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:2px 8px;border:1px solid var(--sage-border);border-radius:6px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;cursor:pointer;transition:border-color var(--spring-pill),background var(--spring-pill);&:hover:not(:disabled){border-color:var(--sage-brand-border);background:var(--sage-raised)}&:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}}
.dsh-perm-menu{position:fixed;z-index:var(--z-portal);min-width:196px;max-width:calc(100vw - 24px);padding:4px;border:1px solid var(--sage-s4-border);border-radius:10px;background:var(--sage-s4);box-shadow:var(--sage-shadow);display:flex;flex-flow:column;gap:2px}
.dsh-perm-option{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:7px 10px;border:0;border-radius:6px;background:transparent;color:var(--sage-ink);font-size:var(--sage-fs-xs);font-weight:500;text-align:left;cursor:pointer;&:hover{background:var(--sage-raised)}&[aria-selected="true"]{background:var(--sage-brand-soft);color:var(--sage-ink)}}
.dsh-multimodal-hint{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:6px;padding:5px 10px;border:0;border-radius:8px;background:var(--sage-warning-soft);color:var(--sage-ink);font-size:var(--sage-fs-xs);line-height:1.4}
.dsh-multimodal-restore-btn{padding:2px 8px;border:1px solid var(--sage-border);border-radius:6px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;cursor:pointer;transition:border-color var(--spring-pill),background var(--spring-pill);&:hover:not(:disabled){border-color:var(--sage-brand-border);background:var(--sage-raised)}&:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}}
.dsh-queued-slot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding:10px 12px;border:1px dashed var(--sage-faint);border-radius:10px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-sm)}
.dsh-queued-main{display:flex;flex-flow:column;gap:2px;flex:1 1 220px;min-width:0}
.dsh-queued-preview{color:var(--sage-ink);font-weight:500;overflow-wrap:anywhere}
.dsh-queued-meta{color:var(--sage-muted);font-size:var(--sage-fs-xs)}
.dsh-queued-actions{display:inline-flex;align-items:center;gap:6px;flex:none}
.dsh-queued-btn{min-height:26px;padding:2px 10px;border:1px solid var(--sage-border);border-radius:6px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;cursor:pointer;transition:border-color var(--spring-pill),background var(--spring-pill);&:hover:not(:disabled){border-color:var(--sage-brand-border);background:var(--sage-overlay)}&:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}}
.side-chat-head-actions{display:inline-flex;align-items:center;gap:6px;flex:none}
.side-chat-promote-btn{font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;padding:3px 8px;border-radius:6px;&:hover{background:var(--sage-raised);color:var(--sage-ink)}}
.composer-atelier-island .send-button.composer-stop-pill{width:auto;min-width:max-content;padding:0 12px}
.sage-batch-progress .sage-batch-chip[data-batch-state="running"]{color:var(--sage-tag-text)}
.assistant-heading{min-height:28px;display:inline-flex;align-items:center;gap:8px;margin-bottom:8px}
.unified-turn-trace{border-left:2px solid var(--sage-divider)}
.unified-turn-trace-pill{display:inline-flex;align-items:center;gap:8px;min-height:28px;padding:4px 0;font-variant-numeric:tabular-nums}
.unified-trace-meta{color:var(--sage-faint);font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums;white-space:nowrap}
.unified-thinking-scroll,.reasoning-body{max-height:220px;overflow-y:auto;overscroll-behavior:contain}
.stream-table-frame{overflow-x:auto;max-width:100%;border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);margin:12px 0;& thead th{position:sticky;top:0;z-index:1;white-space:nowrap;background:var(--sage-raised)}}
.reply-actions{min-height:28px;display:flex;align-items:center;gap:4px;margin-top:8px;padding:0;border:0;background:transparent}
.reply-tail-elapsed{margin-left:auto;font-size:var(--sage-fs-xs);color:var(--sage-faint);font-variant-numeric:tabular-nums;white-space:nowrap}
.artifact-stage-tabs{display:flex;align-items:center;gap:4px;flex:0 0 auto;min-height:36px;padding:4px 16px;overflow-x:auto;border-bottom:1px solid var(--sage-divider-hairline);background:var(--sage-surface);overscroll-behavior:contain}
.artifact-stage-tab{display:inline-flex;align-items:center;min-height:28px;padding:4px 12px;border:0;border-radius:8px;background:transparent;color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;cursor:pointer;flex:none;&:hover{background:var(--sage-raised);color:var(--sage-ink)}&[aria-selected="true"]{background:var(--sage-raised);color:var(--sage-ink);font-weight:600}}
.office-preview-adapter{display:flex;flex-flow:column;gap:8px;min-height:0;min-width:0;flex:1}
.office-sheet-scroll{flex:1;min-height:240px;max-height:560px;overflow:auto;border:1px solid var(--sage-border);border-radius:10px;background:var(--sage-surface);overscroll-behavior:contain}
.office-sheet-table{width:100%;border-collapse:collapse;font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums;& thead th{position:sticky;top:0;z-index:1;padding:8px 12px;border-bottom:1px solid var(--sage-border);background:var(--sage-raised);color:var(--sage-muted);font-weight:600;text-align:left;white-space:nowrap}& tbody td{padding:8px 12px;border-bottom:1px solid var(--sage-divider-hairline);color:var(--sage-ink);white-space:nowrap}& tbody tr:last-child td{border-bottom:0}}
.office-sheet-tablist{display:flex;align-items:center;gap:4px;padding:4px 8px;overflow-x:auto;border-radius:8px;background:var(--sage-raised);flex:none}
.office-sheet-tab{display:inline-flex;align-items:center;min-height:28px;padding:4px 12px;border:0;border-radius:6px;background:transparent;color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;cursor:pointer;&:hover{color:var(--sage-ink);background:var(--sage-overlay)}&[aria-selected="true"]{background:var(--sage-surface);color:var(--sage-ink);font-weight:600}}
.office-pdf-card{display:flex;flex-flow:column;align-items:flex-start;gap:12px;padding:20px;border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);color:var(--sage-ink)}
.office-pdf-title{font-size:var(--sage-fs-body);font-weight:600;color:var(--sage-ink);overflow-wrap:anywhere}
.office-pdf-open-btn:disabled{opacity:1;background:var(--sage-disabled);color:var(--sage-disabled-text);cursor:not-allowed}
.office-pdf-hint{margin:0;font-size:var(--sage-fs-xs);color:var(--sage-muted)}
.office-stage-file-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
.office-preview-note{margin:0;padding:12px;border-radius:8px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-sm)}
.automation-missed-banner{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:12px;border:0;border-left:2px solid var(--sage-warning);border-radius:8px;background:var(--sage-warning-soft);color:var(--sage-ink);font-size:var(--sage-fs-sm)}
.automation-missed-copy{font-weight:500;color:var(--sage-ink)}
.automation-missed-actions{display:inline-flex;align-items:center;gap:8px;flex:none}
}
`
