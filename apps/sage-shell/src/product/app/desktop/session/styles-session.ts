// CUX-01 (ADR-0585 / ADR-0575): standalone stylesheet for the Editorial Task Canvas,
// three-level chat card hierarchy, dark-mode safe semantic tints, streaming cursor/dot,
// markdown code header/table polish, Action Dock, and Side-Chat drawer.
// Comments stay outside template strings so shipped CSS bytes remain comment-free.
import { SAGE_PREVIEW_PANEL_WIDTH } from '../../../contracts.js'

export const SAGE_SESSION_CSS: string = [
  `.sage-desktop .sage-chat-user-bubble { max-width: 82%; align-self: flex-end; background: var(--sage-bubble); color: var(--sage-ink); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 12px 16px; font-size: var(--sage-fs-body); line-height: 1.45; box-shadow: none; }`,
  `.sage-desktop .sage-chat-card-l0 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-height: 28px; padding: 4px 0; border: 0; background: transparent; box-shadow: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 20px; }`,
  `.sage-desktop .sage-chat-turn-status { display: flex; flex-direction: column; gap: 8px; min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); box-shadow: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); }`,
  `.sage-desktop .sage-chat-card-l1 { display: flex; flex-direction: column; gap: 8px; border-radius: 10px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-raised); color: var(--sage-ink); padding: 12px 16px; box-shadow: none; min-width: 0; }`,
  `.sage-desktop .sage-chat-card-l2 { display: flex; flex-direction: column; gap: 12px; border-radius: 10px; border: 1px solid var(--sage-border); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); padding: 12px 16px; box-shadow: none; min-width: 0; }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="warning"] { border-left-color: var(--sage-warning); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="danger"] { border-left-color: var(--sage-danger); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="brand"] { border-left-color: var(--sage-brand); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="success"] { border-left-color: var(--sage-success); }`,
  `.sage-desktop .sage-chat-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-height: 28px; padding: 4px 8px; margin: -4px -8px 0; border-radius: 6px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="warning"] .sage-chat-card-head { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-warning) 10%, var(--sage-surface)); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="danger"] .sage-chat-card-head { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-danger) 10%, var(--sage-surface)); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="brand"] .sage-chat-card-head { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-brand) 10%, var(--sage-surface)); }`,
  `.sage-desktop .sage-chat-card-l2[data-tone="success"] .sage-chat-card-head { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-success) 10%, var(--sage-surface)); }`,
  `.sage-desktop {
.sage-tone-badge { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-ink); background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); }
.sage-tone-badge[data-tone="warning"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-warning) 18%, var(--sage-raised)); border-color: var(--sage-warning); }
.sage-tone-badge[data-tone="danger"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-danger) 18%, var(--sage-raised)); border-color: var(--sage-danger); }
.sage-tone-badge[data-tone="brand"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-brand) 18%, var(--sage-raised)); border-color: var(--sage-brand); }
.sage-tone-badge[data-tone="success"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-success) 18%, var(--sage-raised)); border-color: var(--sage-success); }
.sage-turn-status { display: flex; flex-direction: column; gap: 8px; }
.sage-receipt-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--sage-muted); font-size: var(--sage-fs-sm); min-height: 28px; padding: 4px 0; }
.sage-receipt-time { color: var(--sage-faint); font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; }
.sage-artifact-card { flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; }
.sage-artifact-main { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
.sage-artifact-icon { display: grid; place-items: center; width: 32px; height: 32px; flex-shrink: 0; border-radius: 10px; background: var(--sage-raised); color: var(--sage-ink); border: 1px solid var(--sage-border-tertiary); }
.sage-artifact-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.sage-artifact-title { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-artifact-sub { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-artifact-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.sage-artifact-group { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sage-parallel-subruns { gap: 8px; }
.sage-delivery-card { gap: 12px; }
.sage-review-card { gap: 12px; }
.sage-failure-card { gap: 8px; }
.sage-model-queue-card { gap: 8px; }
.sage-approval-card { gap: 12px; }
.sage-clarification-card { gap: 12px; }
.sage-suggestions-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 4px 0; }
.sage-suggestion-chip { display: inline-flex; align-items: center; justify-content: center; min-height: 28px; padding: 4px 12px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 20px; white-space: nowrap; flex-shrink: 0; transition: border-color var(--sage-motion), transform var(--sage-motion); }
.sage-suggestion-chip:hover { border-color: var(--sage-brand-border); }
.sage-suggestion-chip:active { transform: scale(0.96); }
}`,
  `.sage-desktop .sage-action-dock { display: flex; flex-direction: column; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-warning); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); color: var(--sage-ink); }`,
  `.sage-desktop {
.approval-summary-lines { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); }
.approval-summary-lines .control-note { margin: 0; display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 8px; align-items: baseline; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-ink); }
.approval-summary-lines .control-note strong { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.delivery-candidate { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 6px; background: var(--sage-raised); }
.delivery-candidate-name { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); flex: 1 1 auto; min-width: 0; }
.delivery-card-actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }
.review-finding { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 6px; background: var(--sage-raised); }
.review-finding-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-sm); }
.review-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; padding: 0 8px; height: 20px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; }
.review-severity-high { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-danger) 16%, var(--sage-surface)); color: var(--sage-ink); border: 1px solid var(--sage-danger); }
.review-severity-medium { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-warning) 16%, var(--sage-surface)); color: var(--sage-ink); border: 1px solid var(--sage-warning); }
.review-severity-low { background: var(--sage-surface); color: var(--sage-muted); border: 1px solid var(--sage-border); }
.review-quote { margin: 0; padding: 8px 12px; border-left: 2px solid var(--sage-border); background: var(--sage-surface); border-radius: 6px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.review-finding-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.artifact-rail { position: relative; overflow-y: hidden; }
.artifact-rail-scroll-body { display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow-y: auto; }
.sage-side-chat-drawer { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; min-height: 0; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); color: var(--sage-ink); }
.sage-side-chat-drawer > .side-chats-section { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; }
.sage-side-chat-drawer > .sage-chat-card-head { flex-shrink: 0; }
}`,
  `@media (max-width: 1100px) { .sage-desktop .artifact-rail { position: fixed; } }`,
  `.sage-desktop .reply-body { max-width: 780px; font-size: var(--sage-fs-body); line-height: 1.65; color: var(--sage-ink); }`,
  `.sage-desktop[data-content-width="wide"] .reply-body { max-width: 1080px; }`,
  `.sage-desktop {
.reply-body p { margin: 0 0 12px; }
.reply-body p:last-child { margin-bottom: 0; }
.reply-body code { padding: 0 4px; font-size: var(--sage-fs-sm); line-height: inherit; vertical-align: baseline; border-radius: 6px; background: var(--sage-raised); }
.reply-body pre code { padding: 0; background: transparent; border-radius: 0; }
.md-code-block { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); overflow: hidden; margin: 8px 0; }
.md-code-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); color: var(--sage-muted); background: var(--sage-raised); }
.md-code-lang { font-size: var(--sage-fs-xs); color: var(--sage-faint); text-transform: lowercase; margin-right: auto; }
}`,
  `.sage-desktop .md-table-wrap { overflow-x: auto; max-width: 100%; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; margin: 8px 0; }`,
  `.sage-desktop .md-table-wrap table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: var(--sage-fs-body-sm); }`,
  `.sage-desktop {
.md-cites { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.md-cite-chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 12px; border-radius: 999px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); }
}`,
  `.sage-desktop .sage-status-dot { display: inline-block; width: 8px; height: 8px; border-radius: 999px; background: var(--sage-brand); animation: none; flex-shrink: 0; }`,
  `.sage-desktop {
[data-executing="true"] .sage-status-dot { animation: sage-status-pulse 1.4s ease-in-out infinite; }
[data-executing="true"] .sage-streaming-cursor::after { content: ""; display: inline-block; width: 2px; height: 14px; margin-left: 4px; vertical-align: text-bottom; background: var(--sage-brand); animation: sage-cursor-blink 1s steps(2, start) infinite; }
}`,
  `@keyframes sage-status-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }`,
  `@keyframes sage-cursor-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }`,
  `@media (prefers-reduced-motion: reduce) { .sage-desktop [data-executing="true"] .sage-status-dot, .sage-desktop [data-executing="true"] .sage-streaming-cursor::after { animation: none; } }`,
  `.sage-desktop {
.sage-tech-detail { margin-top: 4px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-tech-detail summary { cursor: pointer; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-tech-inline { color: var(--sage-faint); font-size: var(--sage-fs-sm); }
}`,
  `.sage-desktop .sage-chat-card-l1 :is(button, summary):focus-visible, .sage-desktop .sage-chat-card-l2 :is(button, summary):focus-visible, .sage-desktop .sage-action-dock :is(button, summary, input, textarea, select):focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }`,
  `.sage-desktop .sage-node-slot .assistant-message.sage-chat-answer { background: transparent; border: 0; border-radius: 0; padding: 0; margin-bottom: 0; box-shadow: none; }`,
  `.sage-desktop {
.sage-node-slot { display: flex; flex-direction: column; gap: 12px; margin-bottom: 16px; }
.sage-collapsed-turns { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
.sage-collapsed-turn { padding: 8px 12px; }
.sage-collapsed-turn-btn { width: 100%; justify-content: flex-start; gap: 8px; padding: 4px 8px; text-align: left; }
.sage-collapsed-turn-btn .control-note { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-expanded-older-turn { display: flex; flex-direction: column; gap: 12px; padding: 12px 0; border-top: 1px solid var(--sage-divider-hairline); border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-turn-trajectory { gap: 4px; margin: 4px 0; }
.sage-rail-sidechat-btn { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); border: 1px solid var(--sage-border-tertiary); border-radius: 6px; }
.scroll-bottom-pill { display: inline-flex; align-items: center; gap: 4px; }
.sage-action-dock[data-tone="danger"] { border-left-color: var(--sage-danger); }
.sage-action-dock[data-dock-kind="quota"] .sage-quota-card { border: 0; border-radius: 0; padding: 0; background: transparent; box-shadow: none; gap: 8px; }
.sage-action-dock[data-dock-kind="quota"] .sage-quota-card .sage-chat-card-head { margin: 0; }
.approval-scope-panel > summary, .sage-tech-detail.rail-thread-tool > summary { list-style: none; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.approval-scope-panel > summary::-webkit-details-marker, .sage-tech-detail.rail-thread-tool > summary::-webkit-details-marker { display: none; }
.user-message-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
.artifact-rail-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; width: 100%; }
.artifact-rail-tabs [role="tab"] { min-height: 32px; padding: 4px 8px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; }
.artifact-rail-tabs [role="tab"][data-count]::after { margin-left: 4px; padding: 0 4px; }
.sage-side-chat-drawer { padding: 12px; }
.sage-side-chat-drawer .side-chats-section li { flex-direction: column; align-items: stretch; gap: 8px; }
.sage-side-chat-drawer .side-chats-section input[type="text"] { width: 100%; min-width: 0; }
.composer-bindings { flex-wrap: wrap; }
.composer-send-group { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }
.composer-steer-button { min-height: 28px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); font-weight: 500; transition: border-color var(--sage-motion), transform var(--sage-motion); }
.composer-steer-button:hover:not(:disabled) { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.composer-steer-button:active:not(:disabled) { transform: scale(0.96); }
.composer-steer-button:disabled { background: var(--sage-raised); color: var(--sage-faint); border-color: var(--sage-border-tertiary); cursor: not-allowed; }
.home-page:has(.session-layout) .home-composer.home-composer--session { width: min(780px, calc(100% - 48px)); max-width: none; margin: 0 auto 24px; }
}`,
  `.sage-desktop[data-content-width="wide"] .home-page:has(.session-layout) .home-composer.home-composer--session { width: min(1080px, calc(100% - 48px)); }`,
  `@media (min-width: 1101px) { .sage-desktop .home-page .session-page[data-rail="open"] ~ .home-composer.home-composer--session { width: min(780px, calc(100% - 348px)); margin-left: max(24px, calc((100% - 300px - min(780px, calc(100% - 348px))) / 2)); margin-right: auto; } .sage-desktop[data-content-width="wide"] .home-page .session-page[data-rail="open"] ~ .home-composer.home-composer--session { width: min(1080px, calc(100% - 348px)); margin-left: max(24px, calc((100% - 300px - min(1080px, calc(100% - 348px))) / 2)); margin-right: auto; } .sage-desktop .home-page:has(.session-layout.preview-open) .home-composer.home-composer--session { width: min(780px, calc(100% - 560px)); margin-left: max(24px, calc((100% - 512px - min(780px, calc(100% - 560px))) / 2)); margin-right: auto; } .sage-desktop[data-content-width="wide"] .home-page:has(.session-layout.preview-open) .home-composer.home-composer--session { width: min(1080px, calc(100% - 560px)); margin-left: max(24px, calc((100% - 512px - min(1080px, calc(100% - 560px))) / 2)); margin-right: auto; } .sage-desktop .home-page:has(.session-page[data-rail="open"] .session-layout.preview-open) .home-composer.home-composer--session { width: min(780px, calc(100% - 860px)); margin-left: max(24px, calc((100% - 812px - min(780px, calc(100% - 860px))) / 2)); margin-right: auto; } .sage-desktop[data-content-width="wide"] .home-page:has(.session-page[data-rail="open"] .session-layout.preview-open) .home-composer.home-composer--session { width: min(1080px, calc(100% - 860px)); margin-left: max(24px, calc((100% - 812px - min(1080px, calc(100% - 860px))) / 2)); margin-right: auto; } }`,
  `@media (max-width: 720px) { .sage-desktop .sage-artifact-card { flex-direction: column; align-items: stretch; } .sage-desktop .sage-chat-user-bubble { max-width: 100%; } }`,
  `.sage-desktop {
.session-preview-toolbar { flex: 0 0 auto; padding: 8px 12px; border-bottom: 1px solid var(--sage-border); }
.session-preview-toolbar .artifact-card-actions { flex-wrap: wrap; }
.session-page[data-preview-mode] .session-layout.preview-open { padding-right: 0; position: relative; }
}`,
  `.sage-desktop .session-preview-slot { flex: 0 0 ${SAGE_PREVIEW_PANEL_WIDTH}px; min-height: 0; align-self: stretch; }`,
  `.sage-desktop {
.session-page[data-preview-mode="parallel"] .artifact-rail { position: relative; inset: auto; width: 300px; flex: 0 0 300px; }
.session-page[data-preview-mode="single"] .session-main, .session-page[data-preview-mode="single"] .artifact-rail { display: none; }
.session-page[data-preview-mode="single"] .session-preview-slot { flex: 1; }
.home-page:has(.session-page[data-preview-mode="single"]) .home-composer--session { display: none; }
}`,
  `.sage-desktop .home-page:has(.session-page[data-preview-mode="parallel"]) .home-composer.home-composer--session { width: min(780px, calc(100% - ${SAGE_PREVIEW_PANEL_WIDTH + 48}px)); margin-left: 24px; margin-right: auto; }`,
  `.sage-desktop .home-page:has(.session-page[data-preview-mode="parallel"][data-rail="open"]) .home-composer.home-composer--session { width: min(780px, calc(100% - ${SAGE_PREVIEW_PANEL_WIDTH + 348}px)); }`,
  `.sage-desktop[data-content-width="wide"] .home-page:has(.session-page[data-preview-mode="parallel"]) .home-composer.home-composer--session { width: min(1080px, calc(100% - ${SAGE_PREVIEW_PANEL_WIDTH + 48}px)); }`,
  `.sage-desktop[data-content-width="wide"] .home-page:has(.session-page[data-preview-mode="parallel"][data-rail="open"]) .home-composer.home-composer--session { width: min(1080px, calc(100% - ${SAGE_PREVIEW_PANEL_WIDTH + 348}px)); }`,
  `.sage-desktop {
.session-header { position: sticky; top: 0; z-index: 8; display: flex; align-items: center; justify-content: flex-start; gap: 12px; padding: 12px 24px; background: var(--sage-canvas); background: color-mix(in oklab, var(--sage-canvas) 92%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-bottom: 1px solid var(--sage-divider-hairline); }
.session-header strong { font-size: var(--sage-fs-body); font-weight: 600; letter-spacing: -0.015em; color: var(--sage-ink); }
.session-header .session-state { padding: 4px 8px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-border); font-size: var(--sage-fs-xs); line-height: 16px; color: var(--sage-muted); white-space: nowrap; }
.session-header .side-panel-toggle { margin-left: auto; min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); font-weight: 500; }
.artifact-rail-tabs { border-bottom: 1px solid var(--sage-divider-hairline); padding-bottom: 4px; }
.artifact-rail-tabs [role="tab"] { border-radius: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 500; }
.artifact-rail-tabs [role="tab"][aria-selected="true"] { color: var(--sage-ink); font-weight: 600; border-bottom-color: var(--sage-ink); background: transparent; }
.conversation { scroll-behavior: auto; overscroll-behavior-y: contain; }
.message-scroll { padding: 32px 32px 24px; }
.sage-node-slot { content-visibility: auto; contain-intrinsic-size: auto 112px; margin-bottom: 20px; }
.sage-node-slot:has(.streaming-message, .sg-dialog-backdrop, [role="dialog"]) { content-visibility: visible; }
.sage-collapsed-turn { content-visibility: auto; contain-intrinsic-size: auto 44px; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.sage-collapsed-turn:hover { border-color: var(--sage-border); background: var(--sage-surface); }
.user-message { margin-bottom: 20px; }
.user-message > span { max-width: 80%; padding: 12px 16px; border-radius: 14px; line-height: 1.65; letter-spacing: 0; box-shadow: none; }
.user-message-actions { color: var(--sage-muted); margin-top: 4px; transition: color var(--sage-motion); }
.user-message:hover .user-message-actions, .user-message:focus-within .user-message-actions { color: var(--sage-ink); }
.assistant-heading { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 8px; letter-spacing: -0.01em; }
.assistant-heading strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-highlight); }
.reply-body { font-size: var(--sage-fs-body); line-height: 1.74; letter-spacing: 0; max-width: 72ch; }
}`,
  `.sage-desktop[data-content-width="wide"] .reply-body { max-width: 96ch; }`,
  `.sage-desktop {
.reply-body p { margin: 0 0 12px; }
.reply-body h1 { font-size: var(--sage-fs-page); line-height: 1.35; letter-spacing: -0.025em; margin: 20px 0 12px; color: var(--sage-highlight); }
.reply-body h2 { font-size: var(--sage-fs-section); line-height: 1.4; letter-spacing: -0.02em; margin: 20px 0 8px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); color: var(--sage-highlight); }
.reply-body h3 { font-size: var(--sage-fs-body); font-weight: 600; line-height: 1.45; letter-spacing: -0.01em; margin: 16px 0 8px; color: var(--sage-highlight); }
.reply-body ul, .reply-body ol { margin: 8px 0 12px; padding-left: 20px; }
.reply-body li { margin: 4px 0; }
.reply-body li::marker { color: var(--sage-muted); }
.reply-body blockquote { margin: 12px 0; padding: 8px 0 8px 16px; border-left: 2px solid var(--sage-brand); color: var(--sage-muted); background: var(--sage-raised); background: color-mix(in oklab, var(--sage-raised) 55%, transparent); }
.reply-body hr { border: 0; border-top: 1px solid var(--sage-divider); margin: 16px 0; }
.reply-body code { padding: 0 4px; font-size: var(--sage-fs-sm); border: 1px solid var(--sage-divider-hairline); border-radius: min(6px, var(--sage-radius)); }
.reply-body pre code { border: 0; font-size: var(--sage-fs-sm); line-height: 1.6; }
.md-code-block { border-radius: 10px; margin: 12px 0; }
.md-code-block pre { margin: 0; padding: 12px 16px; overflow-x: auto; }
}`,
  `.sage-desktop .md-table-wrap { border-radius: 10px; border: 1px solid var(--sage-divider); background: var(--sage-surface); margin: 12px 0; }`,
  `.sage-desktop .md-table-wrap th { background: var(--sage-raised); font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); text-align: left; padding: 8px 16px; border: 0; border-bottom: 1px solid var(--sage-divider); }`,
  `.sage-desktop .md-table-wrap td { padding: 8px 16px; border: 0; border-bottom: 1px solid var(--sage-divider-hairline); vertical-align: top; }`,
  `.sage-desktop .md-table-wrap tr:last-child td { border-bottom: 0; }`,
  `.sage-desktop .md-table-wrap tbody tr:hover td { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-raised) 60%, transparent); }`,
  `.sage-desktop {
.reply-actions { color: var(--sage-muted); transition: color var(--sage-motion); }
.assistant-message:hover .reply-actions, .assistant-message:focus-within .reply-actions { color: var(--sage-ink); }
.reasoning-block { border-radius: 10px; border-left: 2px solid var(--sage-border-tertiary); transition: border-color var(--sage-motion); }
.reasoning-block[data-running] { border-left-color: var(--sage-brand); }
.reasoning-body { max-height: 260px; overflow-y: auto; line-height: 1.65; }
.session-empty { max-width: 720px; margin: 36px auto 12px; display: flex; flex-direction: column; gap: 24px; }
.session-empty-greeting p:first-child { margin: 0 0 8px; font-size: var(--sage-fs-page); line-height: 1.3; font-weight: 600; letter-spacing: -0.025em; color: var(--sage-highlight); }
.session-empty .suggestion-card { border-radius: var(--sage-radius); transition: border-color var(--sage-motion), background-color var(--sage-motion), transform var(--sage-motion); }
.session-empty .suggestion-card:hover { border-color: var(--sage-brand-border); background: var(--sage-raised); transform: translateY(-1px); }
.session-scroll-bottom-row { position: relative; z-index: 6; margin-top: -36px; pointer-events: none; }
.scroll-bottom-pill { pointer-events: auto; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transition: border-color var(--sage-motion), transform var(--sage-motion); }
.scroll-bottom-pill:hover { border-color: var(--sage-brand-border); transform: translateY(-1px); }
.home-page:has(.session-layout) .home-composer { position: relative; }
}`,
  `.sage-desktop .composer { border-radius: 14px; transition: border-color var(--sage-motion), box-shadow var(--sage-motion); }`,
  `.sage-desktop {
.composer:focus-within { box-shadow: var(--sage-shadow), 0 0 0 1px var(--sage-focus); }
.send-button { border-radius: 10px; transition: background-color var(--sage-motion), transform var(--sage-motion); }
.send-button:not(:disabled):active { transform: scale(0.95); }
.session-turn-status.sage-chat-turn-status { align-items: flex-start; padding: 8px 12px; gap: 8px; }
.session-turn-headline { display: inline-flex; align-items: center; gap: 8px; }
.sage-keyboard-approval-dock { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 12px 16px; }
}`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .user-message > span, html[data-sage-style="fashion-editorial"] .sage-desktop .sage-chat-user-bubble { background: var(--sage-bubble); color: var(--sage-ink); border: 1px solid var(--sage-border); border-radius: 14px; }`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .home-page .home-composer .composer { border-color: var(--sage-border); border-radius: 14px; }`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .home-page .home-composer .composer:focus-within { border-color: var(--sage-highlight); box-shadow: 0 8px 24px -8px color-mix(in oklab, var(--sage-highlight) 14%, transparent); }`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .send-button { border-radius: 10px; background: var(--sage-brand-action); color: var(--sage-primary-text); }`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .send-button:not(:disabled):hover { background: var(--sage-brand); color: var(--sage-primary-text); box-shadow: none; }`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .send-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }`,
  `html[data-sage-style="fashion-editorial"] .sage-desktop .assistant-heading::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 999px; background: var(--sage-brand); flex-shrink: 0; }`,
  `.sage-desktop {
.det-calc-card .det-calc-abstain-rows { margin-top: 4px; padding: 4px 8px; border-radius: 6px; background: var(--sage-raised); }
.det-calc-card .det-calc-value-missing { color: var(--sage-muted); font-weight: 500; }
.det-calc-card .det-calc-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--sage-divider-hairline); padding-top: 12px; margin-top: 0; }
.det-calc-card .det-calc-action-note { margin: 0; }
}`,
  `@media (prefers-reduced-motion: reduce) { .sage-desktop .conversation { scroll-behavior: auto; } .sage-desktop .user-message-actions, .sage-desktop .reply-actions, .sage-desktop .sage-collapsed-turn, .sage-desktop .session-empty .suggestion-card, .sage-desktop .scroll-bottom-pill, .sage-desktop .composer, .sage-desktop .send-button { transition: none; } }`,
].join('\n')
